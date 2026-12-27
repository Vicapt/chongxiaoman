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
// 旧版控制台鉴权的固定值（官方《旧版控制台鉴权参考示例》）
const LEGACY_APP_KEY = "PlgvMymc7f3tQnJ6";
const LEGACY_RESOURCE_ID = "volc.speech.dialog";
// 声音复刻训练/查询在旧版控制台下的 Resource ID
const LEGACY_CLONE_RESOURCE_ID = "volc.megatts.voiceclone";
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

// ── 上游鉴权 ───────────────────────────────────────────────
//
// 火山引擎有两套并存的鉴权，不能混用：
//   新版：X-Api-Key                      —— 控制台 > API Key 管理
//   旧版：X-Api-App-Id + X-Api-Access-Key —— 控制台 > 应用 > 鉴权信息（Access Token）
//
// 拿不准是哪种，就两套都试一遍，把结果如实报给用户。

async function openUpstream(apiKey, appId, sessionId) {
  const attempts = [
    {
      label: "新版 X-Api-Key",
      headers: {
        Upgrade: "websocket",
        "X-Api-Key": apiKey,
        "X-Api-Connect-Id": sessionId,
      },
    },
    {
      // 官方 Rust SDK 是这么发的：带上 dialog 的 Resource-Id
      label: "新版 X-Api-Key + X-Api-Resource-Id",
      headers: {
        Upgrade: "websocket",
        "X-Api-Key": apiKey,
        "X-Api-Resource-Id": LEGACY_RESOURCE_ID,
        "X-Api-Connect-Id": sessionId,
      },
    },
  ];
  if (appId) {
    attempts.push({
      label: "旧版 X-Api-App-Id + X-Api-Access-Key",
      headers: {
        Upgrade: "websocket",
        "X-Api-App-Id": appId,
        "X-Api-Access-Key": apiKey,
        "X-Api-App-Key": LEGACY_APP_KEY,
        "X-Api-Resource-Id": LEGACY_RESOURCE_ID,
        "X-Api-Request-Id": crypto.randomUUID(),
      },
    });
  }

  const failures = [];
  for (const attempt of attempts) {
    // 握手超时只管握手，握手成功就永远不中止。
    // 以前这里挂的是 AbortSignal.timeout(20000)：那个定时器在 20 秒后照样触发，
    // 把已经建立好的 WebSocket 一起掐掉 ——
    // 实测每条上游连接都恰好活 20 秒就以 1006 硬断，
    // 表现为「小满话说到一半突然断线」，而且服务端一条 error 都不会给。
    // 现在改成手动 AbortController：只有握手 20 秒还没完成才 abort。
    const controller = new AbortController();
    const handshakeTimer = setTimeout(() => controller.abort(), 20000);
    let resp;
    try {
      resp = await fetch(UPSTREAM_URL, {
        headers: attempt.headers,
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(handshakeTimer);
      failures.push({
        label: attempt.label,
        detail: `${err && err.name ? `${err.name}: ` : ""}${err && err.message ? err.message : String(err)}`,
      });
      continue;
    }
    clearTimeout(handshakeTimer);
    if (resp.webSocket) {
      return {ok: true, ws: resp.webSocket, label: attempt.label};
    }
    let body = "";
    try {
      body = (await resp.text()).slice(0, 500);
    } catch {
      body = "";
    }
    failures.push({label: attempt.label, status: resp.status, body});
  }
  return {ok: false, failures};
}

function upstreamFailureMessage(failures) {
  const lines = failures.map(item => {
    const head = item.status ? `HTTP ${item.status}` : item.detail || "失败";
    return `· ${item.label}：${head}${item.body ? ` ${item.body}` : ""}`;
  });
  let hint = "";
  const joined = failures.map(f => `${f.body || ""} ${f.detail || ""}`).join(" ");
  if (/Invalid X-Api-Key/i.test(joined)) {
    hint =
      "\n火山引擎没认出这个值。常见原因有三个：\n" +
      "1. 填的是 API Key ID 而不是 Secret —— ID 只是标识符，Secret 才是密钥本体；\n" +
      "2. 这把 Key 建在火山引擎统一的「密钥管理」页（火山方舟那套），豆包语音不认；\n" +
      "3. 老式 Access Token 缺了配对的 App ID。\n" +
      "正确做法：打开豆包语音控制台 console.volcengine.com/speech ——\n" +
      "  先在「开通管理」里开通「端到端实时语音」模型（不开通会直接报错）；\n" +
      "  再到「API管理」页创建 API Key，Secret 只明文显示一次，当场存住。";
  } else if (/grant not found/i.test(joined)) {
    hint =
      "\n火山引擎认出了这个 Key，但找不到对应的授权。\n" +
      "如果是老式 Access Token，请在「App ID」里填同一个应用的 App ID；\n" +
      "如果用的是新版 API Key，请确认在「开通管理」里开通了「端到端实时语音」模型。";
  }
  return `上游连接失败：\n${lines.join("\n")}${hint}`;
}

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
  // 用户主动挂断时置 true，用来区分「我们主动结束的」和「上游自己断的」
  let closingOnPurpose = false;
  // 上游已经回过 session.closed 回执
  let upstreamClosedAck = false;
  // 最后一个收到的上游事件类型 —— 上游突然断开时，用来定位断在哪个环节
  let lastUpstreamEvent = "(none)";
  // ── 上游断线自动重连 ────────────────────────────────────
  // 实测：从 Cloudflare 边缘到火山引擎这条 WebSocket 会自己硬断
  // （code=1006，没有 Close 帧），一通电话能断好几次。
  // 对老人来说「说着话突然断线」是不能接受的，
  // 所以代理这边自己重连，并把上一次的 session.id 带回去接上下文，
  // 浏览器这一侧全程不感知（页面也不用重连）。
  let upstreamApiKey = "";
  let upstreamAppId = "";
  let upstreamConfig = null;
  let upstreamDialogId = "";
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  const MAX_RECONNECT = 6;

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
    if (upstreamAudioTimer) {
      clearTimeout(upstreamAudioTimer);
      upstreamAudioTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    upstreamAudioBuffer = new Uint8Array(0);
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
  // ── 上行音频节拍器 ────────────────────────────────────────
  // 官方《接入必读》要求：音频必须严格按实时节奏发送
  // （16k/int16 每 20ms 一包 640 字节），
  // “发送速率偏离实际节奏（过快或过慢）都将触发服务端错误”。
  // 浏览器里 setTimeout 有几毫秒抖动，页面一卡（播音/解码）还会出现上百毫秒的空洞，
  // 实测到达上游的间隔标准差 2.95ms、最小 17ms、偶尔 106ms。
  // 所以节拍器放在 Worker 这里：浏览器发来的字节先攒着，
  // 由 Worker 不早不晚、每 20ms 整整齐齐发一包给上游。
  const UPSTREAM_FRAME_BYTES = 640;
  const UPSTREAM_FRAME_MS = 20;
  let upstreamAudioBuffer = new Uint8Array(0);
  let upstreamAudioTimer = null;
  let upstreamAudioNextAt = 0;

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

  // 把浏览器发来的 PCM 攒起来，等节拍器到点再发
  function enqueueUpstreamAudio(bytes) {
    if (!bytes || !bytes.length) return;
    const merged = new Uint8Array(upstreamAudioBuffer.length + bytes.length);
    merged.set(upstreamAudioBuffer, 0);
    merged.set(bytes, upstreamAudioBuffer.length);
    upstreamAudioBuffer = merged;
    // 攒太多（网络堆积）就丢最旧的，保证实时
    const maxKeep = UPSTREAM_FRAME_BYTES * 10;
    if (upstreamAudioBuffer.length > maxKeep) {
      upstreamAudioBuffer = upstreamAudioBuffer.slice(upstreamAudioBuffer.length - maxKeep);
    }
    scheduleUpstreamAudio();
  }

  function scheduleUpstreamAudio() {
    if (upstreamAudioTimer || closed) return;
    const now = Date.now();
    if (!upstreamAudioNextAt) upstreamAudioNextAt = now + UPSTREAM_FRAME_MS;
    const delay = Math.max(0, upstreamAudioNextAt - now);
    upstreamAudioTimer = setTimeout(() => {
      upstreamAudioTimer = null;
      flushUpstreamAudioFrame();
      scheduleUpstreamAudio();
    }, delay);
  }

  function flushUpstreamAudioFrame() {
    const now = Date.now();
    upstreamAudioNextAt += UPSTREAM_FRAME_MS;
    if (upstreamAudioNextAt < now) {
      // 落后了：重新对齐，绝不把积压的帧一次性灌出去
      upstreamAudioNextAt = now + UPSTREAM_FRAME_MS;
    }
    if (!upstream) {
      // 上游还没接上（正在重连）：这期间的音频丢掉，别攒成突发
      upstreamAudioBuffer = new Uint8Array(0);
      return;
    }
    let frame;
    if (upstreamAudioBuffer.length >= UPSTREAM_FRAME_BYTES) {
      frame = upstreamAudioBuffer.slice(0, UPSTREAM_FRAME_BYTES);
      upstreamAudioBuffer = upstreamAudioBuffer.slice(UPSTREAM_FRAME_BYTES);
    } else {
      // 不够一包：用静音补齐，保证每 20ms 都有包（上游靠这个保活）
      frame = new Uint8Array(UPSTREAM_FRAME_BYTES);
      frame.set(upstreamAudioBuffer, 0);
      upstreamAudioBuffer = new Uint8Array(0);
    }
    toUpstream({type: "input_audio_buffer.append", event_id: eventId(), audio: bytesToBase64(frame)}, false);
  }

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
      const bytes = toBytes(event.data);
      if (!bytes || !bytes.length) return;
      // 先攒着，由节拍器按实时节奏发给上游
      enqueueUpstreamAudio(bytes);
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
      case "cancel":
        // 真人一直在说话，把当前这一轮回答掐掉（别让小满自顾自说下去）
        toUpstream({type: "response.cancel", event_id: eventId()});
        break;
      case "text":
        toUpstream({type: "speech_text_buffer.commit", event_id: eventId(), text: String(msg.text || "")});
        break;
      case "update": {
        const cfg = msg.config || msg;
        // 带上服务端给的 session.id，接续上一轮的上下文
        if (msg.session_id) cfg.session_id = msg.session_id;
        toUpstream(buildUpdate(cfg));
        break;
      }
      case "close":
        // 主动挂断：先发 session.close，等上游回 session.closed 再断链。
        // 官方文档说直接断开 WebSocket 会触发 ContextCanceled(55000001)，
        // 所以这里等回执，最多等 3 秒兜底。
        closingOnPurpose = true;
        toUpstream({type: "session.close"});
        setTimeout(() => {
          toBrowser({type: "local.closed", reason: "hangup"});
          closeAll();
        }, 3000);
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
    upstreamApiKey = apiKey;
    upstreamAppId = String(msg.app_id || "").trim();
    // 前端把配置放在 msg.config 里；老版本前端是平铺的，这里两种都认
    upstreamConfig = msg.config || msg;
    const sessionId = eventId();
    toBrowser({type: "local.connected", session_id: sessionId});
    await connectUpstream(false);
  }

  // 连上游（首次连接，或断线后重连）。
  // 重连时把上一次的 session.id 带回去 —— 服务端保留最近 20 轮问答，
  // 老人不用把刚才的话再说一遍。
  async function connectUpstream(isReconnect) {
    if (closed || closingOnPurpose) return;
    const connectId = eventId();
    console.log(`[voice] connecting upstream reconnect=${isReconnect} attempt=${reconnectAttempts}`);
    const result = await openUpstream(upstreamApiKey, upstreamAppId, connectId);
    if (!result.ok) {
      console.log(`[voice] upstream handshake failed (${result.failures.length} attempts)`);
      if (isReconnect) {
        scheduleReconnect(upstreamFailureMessage(result.failures));
        return;
      }
      fail(upstreamFailureMessage(result.failures));
      return;
    }
    upstream = result.ws;
    upstream.accept();
    console.log(`[voice] upstream accepted via ${result.label}, session=${connectId} reconnect=${isReconnect}`);
    attachUpstreamHandlers(upstream);

    // 重连时带上上一次的 session.id，服务端就能接着刚才的话继续
    if (upstreamDialogId && upstreamConfig) upstreamConfig.dialog_id = upstreamDialogId;
    const create = buildCreate(upstreamConfig || {});
    if (isReconnect) {
      reconnectAttempts = 0;
      // 浏览器这一侧从头到尾没断过，页面不用重连，只提示一句
      toBrowser({type: "local.reconnected", session_id: connectId});
    } else {
      toBrowser({type: "local.session_create", event: create});
    }
    toUpstream(create);
    // 节拍器从这一刻开始跑：哪怕浏览器一时没送来音频，
    // 也按 20ms 一包静音发给上游，模型靠这个保活（官方要求）。
    scheduleUpstreamAudio();
  }

  // 上游突然断了：自己接回去，别把这通电话判死。
  // 实测从 Cloudflare 边缘到火山引擎这条连接会自己硬断
  // （code=1006，没有 Close 帧），一次通话能断好几次。
  function scheduleReconnect(reason) {
    if (closed || closingOnPurpose) return;
    if (reconnectTimer) return;
    if (reconnectAttempts >= MAX_RECONNECT) {
      console.log("[voice] reconnect give up");
      toBrowser({
        type: "local.closed",
        reason: "upstream",
        message: "上游语音连接反复断开，重新发起通话再试。",
      });
      closeAll();
      return;
    }
    reconnectAttempts += 1;
    const delay = Math.min(4000, 400 * reconnectAttempts);
    console.log(`[voice] schedule reconnect attempt=${reconnectAttempts} delay=${delay}ms reason=${reason || "upstream closed"}`);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectUpstream(true).catch(err => {
        console.log(`[voice] reconnect error ${err && err.message ? err.message : err}`);
      });
    }, delay);
  }

  function attachUpstreamHandlers(ws) {
    ws.addEventListener("message", upstreamEvent => {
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
      const upstreamType = parsed && parsed.type ? parsed.type : "?";
      lastUpstreamEvent = upstreamType;
      console.log(`[voice] upstream event ${upstreamType}`);
      if (parsed && parsed.type === "session.created") {
        // 上游给的 session.id 就是 dialog.id，重连时带回去就能接上上下文
        const sid = String((parsed.session || {}).id || "");
        if (sid) upstreamDialogId = sid;
      }
      if (parsed && parsed.type === "session.closed") {
        // 上游确认了关闭，可以安全断链了
        upstreamClosedAck = true;
        if (closingOnPurpose) {
          toBrowser({type: "local.closed", reason: "hangup"});
          closeAll();
          return;
        }
      }
      toBrowser({type: "upstream.event", event: parsed});
    });
    ws.addEventListener("close", closeEvent => {
      console.log(
        `[voice] upstream closed code=${closeEvent && closeEvent.code} reason=${closeEvent && closeEvent.reason} last=${lastUpstreamEvent} purpose=${closingOnPurpose}`,
      );
      if (closed || closingOnPurpose) return;
      if (upstream === ws) upstream = null;
      scheduleReconnect("upstream closed");
    });
    ws.addEventListener("error", errEvent => {
      console.log(
        `[voice] upstream error ${errEvent && errEvent.message ? errEvent.message : ""} last=${lastUpstreamEvent}`,
      );
      // 边���一般紧跟着一个 close；万一只有 error 没有 close，
      // 一秒后主动收掉它，交给重连逻辑处理。
      setTimeout(() => {
        if (closed || closingOnPurpose) return;
        if (upstream !== ws) return;
        upstream = null;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        scheduleReconnect("upstream error");
      }, 1200);
    });
  }

  server.addEventListener("close", closeAll);

  return new Response(null, {status: 101, webSocket: client});
}

function buildCreate(c) {
  const session = {
    model: c.model || MODEL,
    instructions: String(c.instructions || "").trim(),
    audio: {
      // 注意：字段名是 rate，不是 sample_rate（官方文档里写的就是 rate）
      input: {format: {type: c.input_format || "pcm", rate: 16000}},
      output: {
        format: {type: c.output_format || "ogg_opus", rate: 24000},
        voice: c.voice || DEFAULT_VOICE,
        speed: bounded(c.speed, -50, 100),
        loudness: bounded(c.loudness, -50, 100),
      },
    },
    tools: [],
  };
  if (c.dialog_id) session.id = String(c.dialog_id).trim();

  // 官方《接入必读》：extension 里放 asr / tts / dialog，
  // 模型专属参数（联网搜索、音乐、主动开口）统一放在 extension.dialog.extra。
  // 以前「主动开口」放在 extension.extra（老 S2S 的位置），这里挪到文档位置，
  // 旧位置也保留一份 —— 服务端不认识的字段会直接忽略，两边都放最稳。
  const proactiveSpeak = bool(c.enable_proactive_speak);
  const extension = {extra: {enable_proactive_speak: proactiveSpeak}};
  const dialogExtra = {enable_proactive_speak: proactiveSpeak};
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
        // session.update 是全量覆盖，不是增量 —— audio.input 也得带上，
        // 漏掉的话等于把上行音频格式清空了。
        input: {format: {type: d.input_format || "pcm", rate: 16000}},
        output: {
          format: {type: d.output_format || "ogg_opus", rate: 24000},
          voice,
          speed: bounded(d.speed, -50, 100),
          loudness: bounded(d.loudness, -50, 100),
        },
      },
      tools: [],
    },
  };
  // 回传 session.id 就能接续上一次的上下文（服务端默认保留最近 20 轮）
  const resumeId = String(d.session_id || "").trim();
  if (resumeId) update.session.id = resumeId;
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
  const appId = String(data.app_id || "").trim();

  const result = await openUpstream(apiKey, appId, eventId());
  if (result.ok) {
    try {
      result.ws.close();
    } catch {
      /* ignore */
    }
    return json({ok: true, message: `Key 有效，火山引擎已接受握手（用的是${result.label}）。`}, 200, env);
  }

  return json({ok: false, error: upstreamFailureMessage(result.failures)}, 200, env);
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

  const appId = String(data.app_id || "").trim();
  const result = await volcenginePost(VOICE_CLONE_TRAIN_URL, apiKey, payload, appId, LEGACY_CLONE_RESOURCE_ID);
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

  const appId = String(data.app_id || "").trim();
  const result = await volcenginePost(VOICE_CLONE_STATUS_URL, apiKey, {speaker_id: voiceId}, appId, LEGACY_CLONE_RESOURCE_ID);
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

async function volcenginePost(url, apiKey, payload, appId, resourceId) {
  const requestId = eventId();
  const attempts = [
    {
      label: "新版 X-Api-Key",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": apiKey,
        "X-Api-Request-Id": requestId,
      },
    },
  ];
  if (appId) {
    const legacy = {
      "Content-Type": "application/json",
      "X-Api-App-Id": appId,
      "X-Api-Access-Key": apiKey,
      "X-Api-Request-Id": requestId,
    };
    if (resourceId) legacy["X-Api-Resource-Id"] = resourceId;
    attempts.push({label: "旧版 X-Api-App-Id + X-Api-Access-Key", headers: legacy});
  }

  let resp = null;
  let usedLabel = attempts[0].label;
  const failures = [];
  for (const attempt of attempts) {
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: attempt.headers,
        body: JSON.stringify(payload),
      });
    } catch (err) {
      failures.push({label: attempt.label, detail: err.message});
      resp = null;
      continue;
    }
    usedLabel = attempt.label;
    if (resp.ok) break;
    const rawFail = await resp.text();
    failures.push({label: attempt.label, status: resp.status, body: rawFail});
    resp = null;
  }

  if (!resp) {
    const detail = failures
      .map(f => `· ${f.label}：${f.status ? `HTTP ${f.status}` : f.detail}${f.body ? ` ${f.body}` : ""}`)
      .join("\n");
    return {ok: false, error: `请求火山引擎失败：\n${detail}`};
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
  return {ok: true, body, logid: resp.headers.get("X-Tt-Logid") || "", request_id: requestId, auth: usedLabel};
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

function toBytes(data) {
  if (!data) return null;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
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
