// 崇小满 · Cloudflare Worker 语音代理
//
// 浏览器不能给 WebSocket 握手加自定义请求头，而火山引擎 Seeduplex 要求 X-Api-Key。
// 所以这里做一件事：把浏览器的一条 WebSocket 转发到上游，并把鉴权头补上。
//
// 浏览器  <-- ws -->  Worker  <-- wss + X-Api-Key -->  火山引擎
//
// 顺带代理声音复刻的两个 HTTP 接口。
//
// 浏览器 -> Worker 的消息：
//   {type:"start", api_key, config}   第一条，必须带 API Key
//   {type:"update", config}            改配置（音色/语速/…）
//   {type:"text", text}                纯文本输入
//   {type:"close"}                     结束通话
//   二进制帧                            一包 PCM 音频（20ms）
//
// Worker -> 浏览器：
//   {type:"local.connected", session_id}
//   {type:"local.session_create", event}
//   {type:"local.outgoing", event}     转发给上游的报文（仅用于事件面板）
//   {type:"upstream.event", event}     上游下行报文
//   {type:"local.error", message}
//   {type:"local.closed"}

// 注意：必须是 https://，不能用 wss://。
// Workers 的 fetch() 不认识 wss 协议，会直接抛 "Fetch API cannot load: wss://..."。
// 升级成 WebSocket 靠的是请求头里的 Upgrade: websocket，返回值在 resp.webSocket。
const UPSTREAM_URL = "https://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue";
const VOICE_CLONE_TRAIN_URL = "https://openspeech.bytedance.com/api/v3/tts/voice_clone";
const VOICE_CLONE_STATUS_URL = "https://openspeech.bytedance.com/api/v3/tts/get_voice";
const MODEL = "1.2.6.1";
const DEFAULT_VOICE = "zh_female_vv_jupiter_bigtts";
const CLONE_STATUS_NAMES = {
  0: "NotFound",
  1: "Training",
  2: "Success",
  3: "Failed",
  4: "Active",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {status: 204, headers: corsHeaders(env)});
    }
    if (url.pathname === "/health") {
      return json({ok: true, service: "chongxiaoman-voice-proxy"}, 200, env);
    }
    if (url.pathname === "/voice") {
      return handleVoice(request, env);
    }
    if (url.pathname === "/api/check_key") {
      return handleCheckKey(request, env);
    }
    if (url.pathname === "/api/voice_clone/train") {
      return handleCloneTrain(request, env);
    }
    if (url.pathname === "/api/voice_clone/status") {
      return handleCloneStatus(request, env);
    }
    return json({ok: false, error: "Not found"}, 404, env);
  },
};

// ── 语音主链路 ─────────────────────────────────────────────

async function handleVoice(request, env) {
  if (request.headers.get("Upgrade") !== "websocket") {
    return new Response("Expected WebSocket upgrade", {status: 426});
  }
  if (!originAllowed(request, env)) {
    return new Response("Origin not allowed", {status: 403});
  }

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  let upstream = null;
  let closed = false;

  const toBrowser = payload => {
    if (closed) return;
    try {
      server.send(JSON.stringify(payload));
    } catch {
      /* 浏览器已断开 */
    }
  };
  const closeAll = () => {
    if (closed) return;
    closed = true;
    try {
      server.close();
    } catch {
      /* ignore */
    }
    try {
      upstream && upstream.close();
    } catch {
      /* ignore */
    }
  };
  const fail = (message, extra) => {
    toBrowser({type: "local.error", message, ...(extra || {})});
    closeAll();
  };
  const toUpstream = (payload, echo = true) => {
    if (!upstream) return;
    try {
      upstream.send(JSON.stringify(payload));
      // 音频包体很大，回显给浏览器只会白白吃掉带宽，事件面板不需要它
      if (echo) toBrowser({type: "local.outgoing", event: payload});
    } catch (err) {
      fail(`发送失败：${err.message}`);
    }
  };

  // 串行处理浏览器消息：start 需要 await 连上游，期间到达的音频要排队，不能丢
  let chain = Promise.resolve();

  server.addEventListener("message", event => {
    chain = chain
      .then(() => onBrowserMessage(event))
      .catch(err => fail(`代理异常：${err.message || err}`));
  });

  async function onBrowserMessage(event) {
    // 二进制帧 = 一包 PCM 音频（浏览器每 20ms 一包，WebSocket 天然保序）
    if (typeof event.data !== "string") {
      const audio = bytesToBase64(event.data);
      if (!audio) return;
      toUpstream({type: "input_audio_buffer.append", event_id: eventId(), audio}, false);
      return;
    }

    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    console.log(`[voice] recv ${msg.type}`);

    switch (msg.type) {
      case "start":
        await handleStart(msg);
        break;
      case "audio":
        toUpstream({type: "input_audio_buffer.append", event_id: eventId(), audio: String(msg.data || "")}, false);
        break;
      case "commit":
        toUpstream({type: "input_audio_buffer.commit", event_id: eventId()});
        break;
      case "text":
        toUpstream({type: "speech_text_buffer.commit", event_id: eventId(), text: String(msg.text || "")});
        break;
      case "update":
        toUpstream(buildUpdate(msg.config || {}));
        break;
      case "close":
        toUpstream({type: "session.close"});
        // 上游一般会回 session.closed 后自己断开；兜个底，别把浏览器挂在这儿
        setTimeout(() => {
          toBrowser({type: "local.closed"});
          closeAll();
        }, 1500);
        break;
      default:
        break;
    }
  }

  async function handleStart(msg) {
    if (upstream) return;
    const apiKey = String(msg.api_key || "").trim();
    if (!apiKey) {
      fail("请先填写火山引擎 API Key");
      return;
    }
    const sessionId = eventId();
    try {
      // 注意：不要把 key 的任何部分写进日志，Worker 端只记不含密钥的信息
      console.log("[voice] connecting upstream");
      const resp = await fetch(UPSTREAM_URL, {
        headers: {
          Upgrade: "websocket",
          "X-Api-Key": apiKey,
          "X-Api-Connect-Id": sessionId,
        },
        // 上游连不上时不能无限挂着，否则浏览器那边只会一直显示「连接中」
        signal: AbortSignal.timeout(20000),
      });
      console.log(`[voice] upstream handshake status=${resp.status} has_ws=${Boolean(resp.webSocket)}`);
      if (!resp.webSocket) {
        let detail = "";
        try {
          detail = (await resp.text()).slice(0, 400);
        } catch (err) {
          detail = `(读取响应体失败: ${err.message})`;
        }
        fail(`上游连接失败：HTTP ${resp.status}${detail ? ` ${detail}` : ""}`);
        return;
      }
      upstream = resp.webSocket;
      upstream.accept();
      console.log(`[voice] upstream accepted, session=${sessionId}`);
    } catch (err) {
      console.log(`[voice] upstream handshake failed: ${err && err.name}: ${err && err.message}`);
      fail(`上游连接失败：${err && err.name ? `${err.name}: ` : ""}${err && err.message ? err.message : String(err)}`);
      return;
    }

    upstream.addEventListener("message", upstreamEvent => {
      const raw =
        typeof upstreamEvent.data === "string"
          ? upstreamEvent.data
          : new TextDecoder().decode(upstreamEvent.data);
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = {type: "local.unparsed", raw};
      }
      console.log(`[voice] upstream event ${parsed && parsed.type ? parsed.type : "?"}`);
      toBrowser({type: "upstream.event", event: parsed});
    });
    upstream.addEventListener("close", () => {
      console.log("[voice] upstream closed");
      toBrowser({type: "local.closed"});
      closeAll();
    });
    upstream.addEventListener("error", () => {
      console.log("[voice] upstream error");
      toBrowser({type: "local.error", message: "上游语音连接异常"});
    });

    const create = buildCreate(msg.config || {});
    toBrowser({type: "local.connected", session_id: sessionId});
    toBrowser({type: "local.session_create", event: create});
    toUpstream(create);
  }

  server.addEventListener("close", closeAll);

  return new Response(null, {status: 101, webSocket: client});
}

function buildCreate(c) {
  const session = {
    model: c.model || MODEL,
    instructions: String(c.instructions || "").trim(),
    audio: {
      input: {format: {type: c.input_format || "pcm", sample_rate: 16000}},
      output: {
        format: {type: c.output_format || "ogg_opus", sample_rate: 24000},
        voice: c.voice || DEFAULT_VOICE,
        speed: bounded(c.speed, -50, 100),
        loudness: bounded(c.loudness, -50, 100),
      },
    },
    tools: [],
  };
  if (c.dialog_id) session.id = String(c.dialog_id).trim();

  const extension = {extra: {enable_proactive_speak: bool(c.enable_proactive_speak)}};
  const dialogExtra = {};
  if (bool(c.enable_websearch)) {
    dialogExtra.enable_volc_websearch = true;
    dialogExtra.volc_websearch_type = c.volc_websearch_type || "web_2.0";
    if (
      ["web_custom_api", "web_global_api"].includes(dialogExtra.volc_websearch_type) &&
      c.volc_websearch_api_key
    ) {
      dialogExtra.volc_websearch_api_key = c.volc_websearch_api_key;
    }
  }
  if (bool(c.enable_music)) dialogExtra.enable_music = true;
  if (Object.keys(dialogExtra).length) extension.dialog = {extra: dialogExtra};
  if (c.location && typeof c.location === "object" && Object.keys(c.location).length) {
    extension.dialog = extension.dialog || {};
    extension.dialog.location = c.location;
  }
  return {type: "session.create", session, extension};
}

function buildUpdate(d) {
  const voice = String(d.voice || DEFAULT_VOICE);
  const update = {
    type: "session.update",
    session: {
      model: d.model || MODEL,
      instructions: String(d.instructions || "").trim(),
      audio: {
        output: {
          format: {type: d.output_format || "ogg_opus", sample_rate: 24000},
          voice,
          speed: bounded(d.speed, -50, 100),
          loudness: bounded(d.loudness, -50, 100),
        },
      },
    },
  };
  const extension = {};
  if (Object.prototype.hasOwnProperty.call(d, "enable_music")) {
    extension.dialog = {extra: {enable_music: bool(d.enable_music) && !/^S[_-]/i.test(voice)}};
  }
  if (Object.prototype.hasOwnProperty.call(d, "location")) {
    extension.dialog = extension.dialog || {};
    extension.dialog.location = d.location || {};
  }
  if (Object.keys(extension).length) update.extension = extension;
  return update;
}

// ── Key 自检 ───────────────────────────────────────────────

// 走真实的上游握手来验 Key —— 别的接口（比如声音复刻）权限范围可能不一样，
// 只有握手成功才能说明这个 Key 真的能用于 Seeduplex。
async function handleCheckKey(request, env) {
  const data = await readJson(request);
  const apiKey = String(data.api_key || "").trim();
  if (!apiKey) return json({ok: false, error: "请先填写 API Key"}, 400, env);

  let resp;
  try {
    resp = await fetch(UPSTREAM_URL, {
      headers: {
        Upgrade: "websocket",
        "X-Api-Key": apiKey,
        "X-Api-Connect-Id": eventId(),
      },
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    return json(
      {ok: false, error: `连不上火山引擎：${err && err.name ? `${err.name}: ` : ""}${err && err.message ? err.message : String(err)}`},
      502,
      env,
    );
  }

  if (resp.webSocket) {
    try {
      resp.webSocket.close();
    } catch {
      /* ignore */
    }
    return json(
      {ok: true, message: "Key 有效，火山引擎已接受握手。"},
      200,
      env,
    );
  }

  let detail = "";
  try {
    detail = (await resp.text()).slice(0, 500);
  } catch {
    detail = "";
  }
  let parsed = null;
  try {
    parsed = JSON.parse(detail);
  } catch {
    /* 不是 JSON就算了 */
  }
  const upstreamError = parsed && parsed.error ? parsed.error : null;
  const message = upstreamError
    ? `${upstreamError.message || "未知错误"}${upstreamError.code ? `（code ${upstreamError.code}）` : ""}`
    : detail || `HTTP ${resp.status}`;

  let hint = "";
  if (resp.status === 401 || (upstreamError && upstreamError.code === 45000010)) {
    hint =
      "这个 Key 火山引擎不认。Seeduplex 要的是【语音技术】控制台发的 Key，" +
      "不是方舟（ark- 开头）那个，也不是联网搜索控制台那个。";
  }

  return json({ok: false, status: resp.status, error: message, hint}, 200, env);
}

// ── 声音复刻（HTTP） ───────────────────────────────────────

async function handleCloneTrain(request, env) {
  const data = await readJson(request);
  const apiKey = String(data.api_key || "").trim();
  if (!apiKey) return json({ok: false, error: "请先填写火山引擎 API Key"}, 400, env);

  const voiceId = String(data.voice_id || "").trim();
  if (!voiceId) return json({ok: false, error: "请填写音色槽位 ID"}, 400, env);
  if (/\s/.test(voiceId)) return json({ok: false, error: "音色 ID 不能包含空白字符"}, 400, env);

  const audio = data.audio && typeof data.audio === "object" ? data.audio : null;
  const format = String((audio && audio.format) || "").trim().toLowerCase();
  const audioData = String((audio && audio.data) || "").replace(/\s+/g, "");
  if (!format || !audioData) return json({ok: false, error: "缺少训练音频"}, 400, env);

  const payload = {
    speaker_id: voiceId,
    audio: {data: audioData, format},
    language: 0,
  };
  const text = String(data.text || "").trim();
  if (text) payload.text = text;

  const extraParams = {};
  if ("enable_audio_denoise" in data) extraParams.enable_audio_denoise = Boolean(data.enable_audio_denoise);
  if ("disable_volume_normalization" in data) {
    extraParams.disable_volume_normalization = Boolean(data.disable_volume_normalization);
  }
  const demoText = String(data.demo_text || "").trim();
  if (demoText) extraParams.demo_text = demoText;
  extraParams.voice_clone_denoise_model_id = String(data.voice_clone_denoise_model_id || "").trim();
  payload.extra_params = extraParams;

  const result = await volcenginePost(VOICE_CLONE_TRAIN_URL, apiKey, payload);
  if (!result.ok) return json({ok: false, error: result.error}, 502, env);

  const body = result.body;
  const data2 = body && typeof body === "object" && body.result ? body.result : body;
  const status = data2 && typeof data2 === "object" ? data2.status : null;

  return json(
    {
      ok: true,
      voice: {
        id: voiceId,
        mode: "speaker",
        status: status,
        status_name: cloneStatusName(status),
        language: data2 && typeof data2 === "object" ? data2.language : 0,
        create_time: data2 && typeof data2 === "object" ? data2.create_time : null,
      },
      response: body,
      logid: result.logid,
      request_id: result.request_id,
    },
    200,
    env,
  );
}

async function handleCloneStatus(request, env) {
  const data = await readJson(request);
  const apiKey = String(data.api_key || "").trim();
  if (!apiKey) return json({ok: false, error: "请先填写火山引擎 API Key"}, 400, env);

  const voiceId = String(data.voice_id || "").trim();
  if (!voiceId) return json({ok: false, error: "请填写音色槽位 ID"}, 400, env);
  if (/\s/.test(voiceId)) return json({ok: false, error: "音色 ID 不能包含空白字符"}, 400, env);

  const result = await volcenginePost(VOICE_CLONE_STATUS_URL, apiKey, {speaker_id: voiceId});
  if (!result.ok) return json({ok: false, error: result.error}, 502, env);

  const body = result.body;
  const data2 = body && typeof body === "object" && body.result ? body.result : body;
  const status = data2 && typeof data2 === "object" ? data2.status : null;

  return json(
    {
      ok: true,
      voice: {
        id: voiceId,
        mode: "speaker",
        status: status,
        status_name: cloneStatusName(status),
        language: data2 && typeof data2 === "object" ? data2.language : null,
        create_time: data2 && typeof data2 === "object" ? data2.create_time : null,
      },
      response: body,
      logid: result.logid,
      request_id: result.request_id,
    },
    200,
    env,
  );
}

async function volcenginePost(url, apiKey, payload) {
  const requestId = eventId();
  let resp;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": apiKey,
        "X-Api-Request-Id": requestId,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return {ok: false, error: `请求火山引擎失败：${err.message}`};
  }
  const raw = await resp.text();
  let body = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  if (!resp.ok) {
    const message = body && typeof body === "object" ? body.message : "";
    return {
      ok: false,
      error: `火山引擎返回 HTTP ${resp.status}${message ? `：${message}` : ""}`,
    };
  }
  return {ok: true, body, logid: resp.headers.get("X-Tt-Logid") || "", request_id: requestId};
}

// ── 小工具 ─────────────────────────────────────────────────

function eventId() {
  return crypto.randomUUID().replace(/-/g, "");
}

function bool(v) {
  return v === true || ["1", "true", "yes", "on"].includes(String(v).toLowerCase());
}

function bounded(v, low, high, fallback = 0) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(low, Math.min(high, n)) : fallback;
}

function cloneStatusName(status) {
  const n = Number.parseInt(status, 10);
  return CLONE_STATUS_NAMES[Number.isFinite(n) ? n : -1] || "Unknown";
}

function bytesToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

// ALLOWED_ORIGIN 可以限制哪些站点能调用这个 Worker；不配则不限制。
function originAllowed(request, env) {
  const allowed = String((env && env.ALLOWED_ORIGIN) || "").trim();
  if (!allowed) return true;
  const origin = request.headers.get("Origin") || "";
  return allowed
    .split(",")
    .map(item => item.trim())
    .filter(Boolean)
    .includes(origin);
}

function corsHeaders(env) {
  const allowed = String((env && env.ALLOWED_ORIGIN) || "").trim();
  return {
    "Access-Control-Allow-Origin": allowed || "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(obj, status = 200, env) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {"Content-Type": "application/json; charset=utf-8", ...corsHeaders(env)},
  });
}
