'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const STATIC_DIR = path.join(__dirname, 'static');
const UPSTREAM_URL = 'wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue';
const MODEL = '1.2.6.1';
const DEFAULT_VOICE = 'zh_female_vv_jupiter_bigtts';
const sessions = new Map();
const allowedOrigin = process.env.FRONTEND_ORIGIN || '*';

function cors(req, res) {
  const origin = req.headers.origin || '';
  const allow = allowedOrigin === '*' ? '*' : (origin === allowedOrigin ? origin : allowedOrigin);
  res.setHeader('Access-Control-Allow-Origin', allow);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 15 * 1024 * 1024) {
        reject(new Error('请求内容过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('请求 JSON 格式不正确')); }
    });
    req.on('error', reject);
  });
}
function bool(v) { return v === true || ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()); }
function bounded(v, low, high, fallback = 0) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(low, Math.min(high, n)) : fallback;
}
function eventId() { return crypto.randomUUID().replace(/-/g, ''); }
function cleanInstructions(value) { return String(value || '').trim(); }

class DuplexSession {
  constructor(config) {
    this.id = eventId();
    this.config = config;
    this.clients = new Set();
    this.history = [];
    this.closed = false;
    this.ready = false;
    this.ws = null;
    this.connect();
  }
  emit(type, payload = {}) {
    const message = `data: ${JSON.stringify({ type, ts: Date.now() / 1000, ...payload })}\n\n`;
    this.history.push(message);
    if (this.history.length > 250) this.history.shift();
    for (const client of this.clients) {
      if (!client.destroyed) client.write(message);
    }
  }
  addClient(res) {
    for (const item of this.history) res.write(item);
    if (this.closed) { res.end(); return; }
    this.clients.add(res);
    res.on('close', () => this.clients.delete(res));
  }
  connect() {
    const headers = { 'X-Api-Key': this.config.api_key, 'X-Api-Connect-Id': this.id };
    const extra = this.config.upstream_headers || {};
    for (const [k, v] of Object.entries(extra)) {
      if (/^x-/i.test(k) && !/^x-api-key$/i.test(k) && !/^x-api-connect-id$/i.test(k)) headers[k] = String(v);
    }
    this.ws = new WebSocket(UPSTREAM_URL, { headers, handshakeTimeout: 25000, perMessageDeflate: false });
    this.ws.on('open', () => {
      this.ready = true;
      this.emit('local.connected', { session_id: this.id, upstream: UPSTREAM_URL });
      const create = this.buildCreate();
      this.emit('local.session_create', { event: create });
      this.emit('local.outgoing', { event: create });
      this.send(create);
    });
    this.ws.on('message', data => {
      let msg;
      try { msg = JSON.parse(data.toString()); }
      catch { msg = { type: 'local.unparsed', raw: data.toString() }; }
      this.emit('upstream.event', { event: msg });
      if (msg.type === 'error') this.emit('local.error', { message: msg.message || '上游语音服务返回错误', event: msg });
      if (msg.type === 'session.closed' || msg.type === 'error') this.finish();
    });
    this.ws.on('unexpected-response', (_req, response) => {
      let body = '';
      response.on('data', chunk => { body += chunk.toString(); });
      response.on('end', () => {
        this.emit('local.error', {
          message: `火山引擎连接失败：HTTP ${response.statusCode}`,
          status: `HTTP ${response.statusCode}`,
          logid: response.headers['x-tt-logid'] || response.headers['x-tt-log-id'] || '',
          body: body.slice(0, 1800)
        });
        this.finish();
      });
    });
    this.ws.on('error', err => {
      this.emit('local.error', { message: err.message || 'WebSocket 连接失败' });
      this.finish();
    });
    this.ws.on('close', () => this.finish());
  }
  buildCreate() {
    const c = this.config;
    const session = {
      model: c.model || MODEL,
      instructions: cleanInstructions(c.instructions),
      audio: {
        input: { format: { type: c.input_format || 'pcm', sample_rate: 16000 } },
        output: {
          format: { type: c.output_format || 'ogg_opus', sample_rate: 24000 },
          voice: c.voice || DEFAULT_VOICE,
          speed: bounded(c.speed, -50, 100),
          loudness: bounded(c.loudness, -50, 100)
        }
      },
      tools: Array.isArray(c.tools) && bool(c.enable_tools) ? c.tools : []
    };
    if (c.dialog_id) session.id = String(c.dialog_id).trim();
    const extension = { extra: { enable_proactive_speak: bool(c.enable_proactive_speak) } };
    const dialogExtra = {};
    if (bool(c.enable_websearch)) {
      dialogExtra.enable_volc_websearch = true;
      dialogExtra.volc_websearch_type = c.volc_websearch_type || 'web_2.0';
      if (['web_custom_api', 'web_global_api'].includes(dialogExtra.volc_websearch_type) && c.volc_websearch_api_key) {
        dialogExtra.volc_websearch_api_key = c.volc_websearch_api_key;
      }
    }
    if (bool(c.enable_music)) dialogExtra.enable_music = true;
    if (Object.keys(dialogExtra).length) extension.dialog = { extra: dialogExtra };
    if (c.location && typeof c.location === 'object' && Object.keys(c.location).length) {
      extension.dialog = extension.dialog || {};
      extension.dialog.location = c.location;
    }
    return { type: 'session.create', session, extension };
  }
  send(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('语音连接尚未就绪');
    this.emit('local.outgoing', { event: payload });
    this.ws.send(JSON.stringify(payload));
  }
  requireReady() {
    if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('语音连接尚未就绪');
  }
  update(data) {
    this.requireReady();
    const voice = String(data.voice || this.config.voice || DEFAULT_VOICE);
    const update = {
      type: 'session.update',
      session: {
        model: data.model || MODEL,
        instructions: cleanInstructions(data.instructions || this.config.instructions),
        audio: { output: {
          format: { type: data.output_format || 'ogg_opus', sample_rate: 24000 },
          voice,
          speed: bounded(data.speed, -50, 100),
          loudness: bounded(data.loudness, -50, 100)
        } }
      }
    };
    const extension = {};
    if (Object.prototype.hasOwnProperty.call(data, 'enable_music')) {
      extension.dialog = { extra: { enable_music: bool(data.enable_music) && !/^S[_-]/i.test(voice) } };
    }
    if (Object.prototype.hasOwnProperty.call(data, 'location')) {
      extension.dialog = extension.dialog || {};
      extension.dialog.location = data.location || {};
    }
    if (Object.keys(extension).length) update.extension = extension;
    this.config = { ...this.config, ...data };
    this.send(update);
  }
  sendText(text) { this.requireReady(); this.send({ type: 'speech_text_buffer.commit', event_id: eventId(), text }); }
  sendAudio(audio) { this.requireReady(); this.send({ type: 'input_audio_buffer.append', event_id: eventId(), audio }); }
  commitAudio() { this.requireReady(); this.send({ type: 'input_audio_buffer.commit', event_id: eventId() }); }
  close() {
    if (this.closed) return;
    try { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'session.close' })); } catch {}
    setTimeout(() => { try { this.ws?.close(); } catch {} this.finish(); }, 300);
  }
  finish() {
    if (this.closed) return;
    this.closed = true;
    this.ready = false;
    this.emit('local.closed');
    for (const client of this.clients) { try { client.end(); } catch {} }
    this.clients.clear();
    setTimeout(() => sessions.delete(this.id), 120000).unref();
  }
}

function serveStatic(req, res, pathname) {
  let requested = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  const file = path.resolve(STATIC_DIR, `.${requested}`);
  if (!file.startsWith(STATIC_DIR + path.sep) && file !== path.join(STATIC_DIR, 'index.html')) return json(res, 403, { error: 'Forbidden' });
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return json(res, 404, { error: 'Not found' });
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp4': 'video/mp4', '.png': 'image/png', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const route = url.pathname;
  if (route === '/health') return json(res, 200, { ok: true, service: 'chongxiaoman-voice-proxy' });
  try {
    if (req.method === 'POST' && route === '/api/session') {
      const data = await readBody(req);
      if (!String(data.api_key || '').trim()) return json(res, 400, { ok: false, error: '请先输入火山引擎 API Key' });
      const session = new DuplexSession({ ...data, enable_tools: false, tools: [] });
      sessions.set(session.id, session);
      return json(res, 200, { ok: true, session_id: session.id, dialog_id: data.dialog_id || '', tool_root: '' });
    }
    if (req.method === 'GET' && route === '/api/events') {
      const session = sessions.get(url.searchParams.get('session_id'));
      if (!session) return json(res, 404, { ok: false, error: 'session not found' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(': connected\n\n');
      session.addClient(res);
      const ping = setInterval(() => { if (!res.destroyed) res.write(`data: ${JSON.stringify({ type: 'local.ping', ts: Date.now()/1000 })}\n\n`); }, 15000);
      res.on('close', () => clearInterval(ping));
      return;
    }
    if (req.method === 'POST' && route.startsWith('/api/')) {
      const data = await readBody(req);
      const session = sessions.get(data.session_id);
      if (route !== '/api/close' && !session) return json(res, 404, { ok: false, error: 'session not found' });
      if (route === '/api/session_update') session.update(data);
      else if (route === '/api/text') session.sendText(String(data.text || '').trim());
      else if (route === '/api/audio') session.sendAudio(String(data.audio || '').trim());
      else if (route === '/api/audio_commit') session.commitAudio();
      else if (route === '/api/close') { session?.close(); return json(res, 200, { ok: true }); }
      else return json(res, 404, { ok: false, error: '不支持的接口' });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET') return serveStatic(req, res, route);
    return json(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return json(res, 400, { ok: false, error: err.message || '请求处理失败' });
  }
});

server.listen(PORT, HOST, () => console.log(`Chongxiaoman proxy listening on ${HOST}:${PORT}`));
