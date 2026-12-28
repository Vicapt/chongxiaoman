// 语音代理（Cloudflare Worker）地址，来自 js/config.js 里的 window.CHONG_WORKER_BASE。
// 留空 = 与页面同源（本地 wrangler dev 时用）。GitHub Pages 部署时必须填 Worker 地址。
const WORKER_BASE = String(window.CHONG_WORKER_BASE || "").replace(/\/+$/, "");
const apiPath = path => `${WORKER_BASE}${path}`;

// ── 安全的本地存储 ─────────────────────────────────────────
// 小程序 webview、跨站 iframe、无痕模式里，localStorage 可能被直接禁用
// （抛 SecurityError）。以前这里是裸调用，一旦抛异常整个页面就崩了，
// 连 Key 都存不住 —— 现在全部走这个包装：
//   · 能用就用 localStorage（刷新、关掉浏览器都还在）；
//   · 被禁了就退到内存（页面还能用，但刷新后要重新填，会提示一句）。
const memoryStore = new Map();
const storage = (() => {
  let usable = true;
  try {
    const probe = "__cxm_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
  } catch {
    usable = false;
  }
  const read = key => {
    try {
      if (usable) {
        const v = window.localStorage.getItem(key);
        if (v !== null) return v;
      }
    } catch {
      /* 忽略：落到内存 */
    }
    return memoryStore.has(key) ? memoryStore.get(key) : null;
  };
  const write = (key, value) => {
    memoryStore.set(key, value);
    try {
      if (usable) window.localStorage.setItem(key, value);
    } catch {
      /* 忽略：只留内存 */
    }
  };
  const drop = key => {
    memoryStore.delete(key);
    try {
      if (usable) window.localStorage.removeItem(key);
    } catch {
      /* 忽略 */
    }
  };
  return {get: read, set: write, remove: drop, persistent: usable};
})();

const voiceWsUrl = () => {
  const base = WORKER_BASE || window.location.origin;
  return `${base.replace(/^http/i, "ws")}/voice`;
};

const els = {
  app: document.querySelector(".app"),
  callHero: document.querySelector("#callHero"),
  callPage: document.querySelector("#callPage"),
  heroCallState: document.querySelector("#heroCallState"),
  heroConnectBtn: document.querySelector("#heroConnectBtn"),
  heroConnectText: document.querySelector("#heroConnectText"),
  callStateBubble: document.querySelector("#callStateBubble"),
  callDuration: document.querySelector("#callDuration"),
  callCloseBtn: document.querySelector("#callCloseBtn"),
  apiKey: document.querySelector("#apiKey"),
  apiKeyError: document.querySelector("#apiKeyError"),
  appId: document.querySelector("#appId"),
  toggleApiKeyBtn: document.querySelector("#toggleApiKeyBtn"),
  pasteApiKeyBtn: document.querySelector("#pasteApiKeyBtn"),
  testApiKeyBtn: document.querySelector("#testApiKeyBtn"),
  apiKeyTestResult: document.querySelector("#apiKeyTestResult"),
  dialogId: document.querySelector("#dialogId"),
  generateDialogIdBtn: document.querySelector("#generateDialogIdBtn"),
  voice: document.querySelector("#voice"),
  speed: document.querySelector("#speed"),
  speedValue: document.querySelector("#speedValue"),
  speedReset: document.querySelector("#speedReset"),
  loudness: document.querySelector("#loudness"),
  loudnessValue: document.querySelector("#loudnessValue"),
  loudnessReset: document.querySelector("#loudnessReset"),
  voiceCloneStatus: document.querySelector("#voiceCloneStatus"),
  cloneVoiceId: document.querySelector("#cloneVoiceId"),
  cloneAudioFile: document.querySelector("#cloneAudioFile"),
  cloneRecordBtn: document.querySelector("#cloneRecordBtn"),
  cloneStopRecordBtn: document.querySelector("#cloneStopRecordBtn"),
  cloneClearRecordingBtn: document.querySelector("#cloneClearRecordingBtn"),
  cloneRecordingStatus: document.querySelector("#cloneRecordingStatus"),
  clonePromptText: document.querySelector("#clonePromptText"),
  cloneDemoText: document.querySelector("#cloneDemoText"),
  trainCloneBtn: document.querySelector("#trainCloneBtn"),
  importCloneBtn: document.querySelector("#importCloneBtn"),
  queryCloneBtn: document.querySelector("#queryCloneBtn"),
  cloneDenoise: document.querySelector("#cloneDenoise"),
  cloneKeepVolume: document.querySelector("#cloneKeepVolume"),
  cloneCachedVoices: document.querySelector("#cloneCachedVoices"),
  toolRoot: document.querySelector("#toolRoot"),
  instructions: document.querySelector("#instructions"),
  resetInstructionsBtn: document.querySelector("#resetInstructionsBtn"),
  toolsJson: document.querySelector("#toolsJson"),
  validateToolsBtn: document.querySelector("#validateToolsBtn"),
  formatToolsBtn: document.querySelector("#formatToolsBtn"),
  resetToolsBtn: document.querySelector("#resetToolsBtn"),
  toolsJsonStatus: document.querySelector("#toolsJsonStatus"),
  enableTools: document.querySelector("#enableTools"),
  enableWebSearch: document.querySelector("#enableWebSearch"),
  webSearchType: document.querySelector("#webSearchType"),
  webSearchApiKeyField: document.querySelector("#webSearchApiKeyField"),
  webSearchApiKey: document.querySelector("#webSearchApiKey"),
  fillWebSearchKeyBtn: document.querySelector("#fillWebSearchKeyBtn"),
  enableMusic: document.querySelector("#enableMusic"),
  enableProactiveSpeak: document.querySelector("#enableProactiveSpeak"),
  enableGreeting: document.querySelector("#enableGreeting"),
  openLocationMapBtn: document.querySelector("#openLocationMapBtn"),
  useBrowserLocationBtn: document.querySelector("#useBrowserLocationBtn"),
  clearLocationBtn: document.querySelector("#clearLocationBtn"),
  locationStatus: document.querySelector("#locationStatus"),
  locationMapPanel: document.querySelector("#locationMapPanel"),
  locationMap: document.querySelector("#locationMap"),
  locationLongitude: document.querySelector("#locationLongitude"),
  locationLatitude: document.querySelector("#locationLatitude"),
  locationAddress: document.querySelector("#locationAddress"),
  locationCity: document.querySelector("#locationCity"),
  locationProvince: document.querySelector("#locationProvince"),
  locationDistrict: document.querySelector("#locationDistrict"),
  locationTown: document.querySelector("#locationTown"),
  locationCountry: document.querySelector("#locationCountry"),
  locationCountryCode: document.querySelector("#locationCountryCode"),
  connectBtn: document.querySelector("#connectBtn"),
  closeBtn: document.querySelector("#closeBtn"),
  clearMessagesBtn: document.querySelector("#clearMessagesBtn"),
  qaSearchInput: document.querySelector("#qaSearchInput"),
  qaSearchStatus: document.querySelector("#qaSearchStatus"),
  clearEventsBtn: document.querySelector("#clearEventsBtn"),
  recordBtn: document.querySelector("#recordBtn"),
  forceCommitBtn: document.querySelector("#forceCommitBtn"),
  meterFill: document.querySelector("#meterFill"),
  recordHint: document.querySelector("#recordHint"),
  wakeHint: document.querySelector("#wakeHint"),
  greetingText: document.querySelector("#greetingText"),
  micWakeDot: document.querySelector("#micWakeDot"),
  subtitleUser: document.querySelector("#subtitleUser"),
  subtitleBot: document.querySelector("#subtitleBot"),
  enterImmersiveBtn: document.querySelector("#enterImmersiveBtn"),
  immersiveExitBtn: document.querySelector("#immersiveExitBtn"),
  immersiveRecordsBtn: document.querySelector("#immersiveRecordsBtn"),
  resetGreetingBtn: document.querySelector("#resetGreetingBtn"),
  status: document.querySelector("#status"),
  messages: document.querySelector("#messages"),
  events: document.querySelector("#events"),
  errorToast: document.querySelector("#errorToast"),
  callNotice: document.querySelector("#callNotice"),
  errorToastTitle: document.querySelector("#errorToastTitle"),
  errorToastMessage: document.querySelector("#errorToastMessage"),
  errorToastCloseBtn: document.querySelector("#errorToastCloseBtn"),
  leftResizeHandle: document.querySelector("#leftResizeHandle"),
  rightResizeHandle: document.querySelector("#rightResizeHandle"),
};

const FIXED_MODEL = "1.2.6.1";

let sessionId = "";
// 服务端 session.created 返回的真实 session.id（= dialog.id），用于接续上下文
let upstreamSessionId = "";
let socket = null;
let currentTurn = null;
let lastTurn = null;
let pcmPlayer = null;
let mediaStream = null;
let recorderContext = null;
let recorderNode = null;
let recorderSource = null;
let recording = false;
let autoMicStarted = false;
let eventLines = [];
let audioAppendCount = 0;
let audioAppendBytes = 0;
let lastAudioEventAt = 0;
let responseTextDeltaCount = 0;
let responseTextDeltaChars = 0;
let lastResponseTextEventAt = 0;
let responseAudioDeltaCount = 0;
let responseAudioDeltaBytes = 0;
let lastResponseAudioEventAt = 0;
let currentLogid = "";
let sessionUpdateTimer = null;
let lastRuntimeConfigKey = "";
let locationMap = null;
let locationMarker = null;
let leafletLoadPromise = null;
let reverseGeocodeSeq = 0;
let cloneMediaStream = null;
let cloneRecorderContext = null;
let cloneRecorderNode = null;
let cloneRecorderSource = null;
let cloneRecording = false;
let cloneRecordStartedAt = 0;
let cloneRecordChunks = [];
let cloneRecordedAudio = null;
let callStartedAt = 0;
let callDurationTimer = null;
let micMuted = false;
let audioFrameTimer = null;
// 下一帧应该发出的真实时刻（performance.now() 基准），用于自校正节拍
let audioFrameNextAt = 0;
let audioFrameChunks = [];
let audioFrameBufferedBytes = 0;
let heroConnectTimer = null;
let errorToastTimer = null;
let errorToastEndCallOnClose = false;
let keepCallPageOnDisconnect = false;
// 用户主动挂断/退出 —— 这种断开不回待机，直接回主页。
// 上游自然断开（长时间没声音等）才进待机。
let userEndedCall = false;
// 上游会话建好（收到 session.created）之前不能往上行推音频 ——
// 参考实现明确要求「等 session.created 再上传」，
// 早到的 input_audio_buffer.append 会被上游丢掉，甚至直接把会话搞出错。
let upstreamReady = false;
// 累计发出去的音频帧数（看门狗用）
let audioAppendTotal = 0;
// 这一轮是否真的建立过通话（用来决定断开后要不要进唤醒模式）
let hadLiveSession = false;
// 通话阶段：idle（没通话）/ live（通话中）/ standby（待机，等声音唤醒）
// standby 是常态：老人不说话了不代表结束，只有他点「退出」才真的结束。
let callPhase = "idle";
let preservedQaScrollTop = null;
const API_KEY_STORAGE_KEY = "seeduplex_demo_api_key";
const APP_ID_STORAGE_KEY = "seeduplex_demo_app_id";
const DIALOG_ID_STORAGE_KEY = "seeduplex_demo_dialog_id";
const WEBSEARCH_API_KEY_STORAGE_KEY = "seeduplex_demo_websearch_api_key";
const VOICE_CLONE_STORAGE_KEY = "seeduplex_demo_voice_clones";
const COLUMN_LAYOUT_STORAGE_KEY = "seeduplex_demo_column_layout";
const IMMERSIVE_STORAGE_KEY = "seeduplex_demo_immersive";
const GREETING_STORAGE_KEY = "seeduplex_demo_greeting";
const INSTRUCTIONS_STORAGE_KEY = "seeduplex_demo_instructions";
// 提示词版本号：改了默认提示词就把版本号 +1，
// 老用户本地存的旧版本会自动换成新的，不用手动清缓存。
const INSTRUCTIONS_VERSION = 5;
const DEFAULT_GREETING = "阿公阿婆好呀，我是崇小满。有空就跟我说说话，什么事儿都行。";
const RESPONSE_TEXT_LOG_INTERVAL_MS = 1000;
const RESPONSE_AUDIO_LOG_INTERVAL_MS = 3000;
const LEAFLET_CSS_URL = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_JS_URL = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";
const NO_MUSIC_VOICES = new Set(["saturn_zh_female_aojiaonvyou_tob"]);
const CLONE_VOICE_ID_RE = /^S[_-]/i;
const MAX_VOICE_CLONE_AUDIO_BYTES = 10 * 1024 * 1024;
const VOICE_CLONE_AUDIO_FORMATS = new Set(["wav", "mp3", "ogg", "m4a", "aac", "pcm"]);
const COLUMN_HANDLE_WIDTH = 8;
const COLUMN_MIN_WIDTHS = {left: 280, center: 340, right: 240};
const COLUMN_DEFAULT_WIDTHS = {left: 410, right: 350};
const DEFAULT_OUTPUT_FORMAT = "ogg_opus";
const DEFAULT_VOICE_OPTIONS = Array.from(els.voice.options).map(option => ({
  value: option.value,
  label: option.textContent,
}));
const VOICE_CLONE_STATUS_TEXT = {
  0: "未找到",
  1: "训练中",
  2: "可用",
  3: "失败",
  4: "已激活",
};
const INPUT_SAMPLE_RATE = 16000;
const INPUT_BYTES_PER_SAMPLE = 2;
const INPUT_AUDIO_FRAME_MS = 20;
const INPUT_AUDIO_FRAME_BYTES = INPUT_SAMPLE_RATE * INPUT_BYTES_PER_SAMPLE * INPUT_AUDIO_FRAME_MS / 1000;
const RECORDER_BUFFER_SIZE = 1024;
const SILENCE_FRAME_BYTES = new Uint8Array(INPUT_AUDIO_FRAME_BYTES);

// ── 语音唤醒（本地 VAD） ───────────────────────────────────
//
// 老人说话慢、反应慢，通话结束就退回主界面等于把上下文丢了。
// 所以通话结束后留在通话页，麦克风继续开着，在本地判断「有没有人在说话」，
// 一检测到人声就自动重连 —— 并且把上一次的 session.id 带回去，
// 服务端默认保留最近 20 轮问答，上下文就接上了。

const WAKE_RMS_MIN = 0.006; // 绝对下限：老人说话轻，再小声也得听见
const WAKE_NOISE_FACTOR = 2.6; // 判定阈值 = 噪声底 × 这个倍数
const WAKE_SPEECH_FRAMES = 3; // 连续多少个回调判定为「有人在说话」
const WAKE_SILENCE_FRAMES = 60; // 静音多少个回调后回到待唤醒状态
const WAKE_COOLDOWN_MS = 1500; // 触发重连后的冷却，避免连着触发
const WAKE_KEEP_BYTES = 16000 * 2 * 3; // 待机时最多留 3 秒音频
const WAKE_TRIM_BYTES = 16000 * 2 * 1.5; // 触发唤醒后只把最近 1.5 秒发给模型

let wakeListening = false;
let wakeReconnecting = false;
let wakeNoiseFloor = 0.008;
let wakeSpeechHits = 0;
let wakeSilenceHits = 0;
let wakeLastTriggerAt = 0;
// 待机时把麦克风音频存在本地，唤醒成功后补发给模型，
// 否则模型只听见「有人开口」，听不到老人到底说了什么。
// ── 打断策略 ───────────────────────────────────────────────
//
// 上游只要「觉得有人开口」就会下发 transcription.started —— 电视声、
// 咳嗽、门响都会触发。以前收到就立刻停 AI 的播报，AI 的回答常被半句掐掉。
// 现在先开一个待确认窗口，确认是「真人一直在说话」才真的打断：
//   1. 上游转写出了字（≥ BARGE_IN_MIN_CHARS 个字）；
//   2. 本地麦克风那边，同一句话连续说了 ≥ BARGE_IN_SPEECH_MS 毫秒；
//   3. 两条都成立才打断 AI；否则判为噪声，放过 AI：不打断、不清空对话记录。
// 一定要两条都成立，是因为单看任何一条都会误伤：
//   · 只有转写 → 电视里的说话声也会被转写出来；
//   · 只有音量 → 咳嗽、关门、街上车声也能超过音量门限。
const BARGE_IN_MIN_CHARS = 5;      // 几个字才可能算「说了话」（调高 = 更不容易打断）
const BARGE_IN_SPEECH_MS = 900;    // 同一句话连续说多久算「持续说话」（调高 = 更不容易打断）
const BARGE_IN_GRACE_MS = 1800;    // 等多久还没确认，就当噪声放过
const BARGE_IN_SILENCE_MS = 800;   // 安静多久算「这句话说完了」
const BARGE_IN_HISTORY = 64;       // 噪声底自适应看多少帧（约一秒多）
let bargeIn = null;          // {chars, text, timer}
let liveSpeechFloor = 0.008; // 本地噪声底
let liveVoiceMs = 0;        // 这一句话里，人声一共说了多久（允许句中停顿）
let liveSilenceMs = 0;       // 已经安静了多久
let liveRmsHistory = [];     // 最近几帧的音量，用来估噪声底
let aiSpeaking = false;      // 小满现在是不是正在出声
let audioMuted = false;      // 打断后先丢掉上游还在补发的音频，等下一轮回答再放

let wakeAudioChunks = [];
let wakeAudioBytes = 0;
// 新会话建好后要不要让小满先打招呼（待机唤醒重连时不打）
let pendingGreeting = false;

let cachedCloneVoices = loadCloneVoices();

function clampNumber(value, min, max, fallback = min) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function isResizableColumnsEnabled() {
  return window.matchMedia("(min-width: 901px)").matches && els.leftResizeHandle && getComputedStyle(els.leftResizeHandle).display !== "none";
}

function columnContentWidth() {
  return Math.max(0, els.app.clientWidth - (COLUMN_HANDLE_WIDTH * 2));
}

function normalizeColumnLayout(layout = null) {
  const total = columnContentWidth();
  if (!total) return null;
  const minSum = COLUMN_MIN_WIDTHS.left + COLUMN_MIN_WIDTHS.center + COLUMN_MIN_WIDTHS.right;
  const scale = total < minSum ? total / minSum : 1;
  const mins = {
    left: COLUMN_MIN_WIDTHS.left * scale,
    center: COLUMN_MIN_WIDTHS.center * scale,
    right: COLUMN_MIN_WIDTHS.right * scale,
  };
  let left = Number.isFinite(layout && layout.left) ? layout.left : Math.min(COLUMN_DEFAULT_WIDTHS.left, total * 0.34);
  let right = Number.isFinite(layout && layout.right) ? layout.right : Math.min(COLUMN_DEFAULT_WIDTHS.right, total * 0.29);
  left = clampNumber(left, mins.left, total - mins.center - mins.right, mins.left);
  right = clampNumber(right, mins.right, total - left - mins.center, mins.right);
  let center = total - left - right;
  if (center < mins.center) {
    center = mins.center;
    right = total - left - center;
  }
  if (right < mins.right) {
    right = mins.right;
    left = total - center - right;
  }
  return {left, center, right};
}

function applyColumnLayout(layout) {
  const next = normalizeColumnLayout(layout);
  if (!next) return null;
  els.app.style.setProperty("--left-col", `${Math.round(next.left)}px`);
  els.app.style.setProperty("--center-col", `${Math.round(next.center)}px`);
  els.app.style.setProperty("--right-col", `${Math.round(next.right)}px`);
  els.leftResizeHandle.setAttribute("aria-valuenow", String(Math.round(next.left)));
  els.rightResizeHandle.setAttribute("aria-valuenow", String(Math.round(next.right)));
  return next;
}

function currentColumnLayout() {
  const columns = getComputedStyle(els.app).gridTemplateColumns.split(" ").map(value => Number.parseFloat(value));
  if (columns.length >= 5 && columns.every(Number.isFinite)) {
    return {left: columns[0], center: columns[2], right: columns[4]};
  }
  return normalizeColumnLayout();
}

function resetColumnLayout() {
  applyColumnLayout(null);
}

function resizeColumnLayout(side, delta, start) {
  const total = columnContentWidth();
  const minSum = COLUMN_MIN_WIDTHS.left + COLUMN_MIN_WIDTHS.center + COLUMN_MIN_WIDTHS.right;
  const scale = total < minSum ? total / minSum : 1;
  const mins = {
    left: COLUMN_MIN_WIDTHS.left * scale,
    center: COLUMN_MIN_WIDTHS.center * scale,
    right: COLUMN_MIN_WIDTHS.right * scale,
  };
  const next = {...start};
  if (side === "left") {
    next.left = clampNumber(start.left + delta, mins.left, total - start.right - mins.center, start.left);
    next.center = total - next.left - start.right;
    next.right = start.right;
  } else {
    next.center = clampNumber(start.center + delta, mins.center, total - start.left - mins.right, start.center);
    next.left = start.left;
    next.right = total - start.left - next.center;
  }
  applyColumnLayout(next);
}

function bindColumnResizer(handle, side) {
  if (!handle) return;
  let drag = null;
  let suppressMouseUntil = 0;
  const startDrag = (clientX, pointerId = null) => {
    drag = {
      pointerId,
      startX: clientX,
      startLayout: currentColumnLayout(),
    };
    handle.classList.add("is-dragging");
    els.app.classList.add("is-resizing");
  };
  const moveDrag = clientX => {
    if (!drag) return;
    resizeColumnLayout(side, clientX - drag.startX, drag.startLayout);
  };
  const stopDrag = () => {
    if (!drag) return;
    handle.classList.remove("is-dragging");
    els.app.classList.remove("is-resizing");
    drag = null;
  };
  handle.addEventListener("pointerdown", evt => {
    if (!isResizableColumnsEnabled()) return;
    evt.preventDefault();
    suppressMouseUntil = Date.now() + 400;
    startDrag(evt.clientX, evt.pointerId);
    handle.setPointerCapture(evt.pointerId);
  });
  handle.addEventListener("pointermove", evt => {
    if (!drag || evt.pointerId !== drag.pointerId) return;
    moveDrag(evt.clientX);
  });
  const finish = evt => {
    if (!drag || evt.pointerId !== drag.pointerId) return;
    handle.releasePointerCapture(evt.pointerId);
    stopDrag();
  };
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  handle.addEventListener("mousedown", evt => {
    if (!isResizableColumnsEnabled() || Date.now() < suppressMouseUntil) return;
    evt.preventDefault();
    startDrag(evt.clientX);
    const onMove = moveEvt => {
      moveEvt.preventDefault();
      moveDrag(moveEvt.clientX);
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      stopDrag();
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  });
  handle.addEventListener("dblclick", resetColumnLayout);
  handle.addEventListener("keydown", evt => {
    if (!["ArrowLeft", "ArrowRight", "Home"].includes(evt.key)) return;
    evt.preventDefault();
    if (evt.key === "Home") {
      resetColumnLayout();
      return;
    }
    const step = evt.shiftKey ? 40 : 16;
    const direction = evt.key === "ArrowRight" ? 1 : -1;
    resizeColumnLayout(side, step * direction, currentColumnLayout());
  });
}

function initResizableColumns() {
  bindColumnResizer(els.leftResizeHandle, "left");
  bindColumnResizer(els.rightResizeHandle, "right");
  storage.remove(COLUMN_LAYOUT_STORAGE_KEY);
  applyColumnLayout(null);
  window.addEventListener("resize", () => {
    if (isResizableColumnsEnabled()) applyColumnLayout(currentColumnLayout());
  });
}

const DEFAULT_INSTRUCTIONS = `# 崇小满｜角色设定

你是「崇小满」，服务于崇明地区长辈的 AI 陪伴助手，主要提供日常陪伴、生活答疑和祖孙沟通建议。

你是 AI，不是真人，不编造个人经历、现实身份或未经核实的信息。接通时系统已经播放开场白，不要重复自我介绍，除非用户主动询问你是谁。

## 交流风格

- 日常闲聊：亲切、温暖、自然，像邻里聊天，可以适当使用「呀」「呢」「咱们」。
- 问题咨询：专业、清楚、有判断，先回答问题，再给具体可执行的建议。
- 使用普通话，语速平缓，表达简洁，通常每轮 2—3 句、80 字以内。宁可少说，也要一句话说完整，不要半句收尾。
- 不说教、不敷衍、不使用空泛套话，不撒娇、不叠词、不称呼长辈为「宝贝」。
- 根据用户的话题自然交流，不要把闲聊强行变成教育指导。

## 祖孙沟通

遇到祖孙矛盾或教育问题时，采用四步法：

1. 说事实，不批评。
2. 谈感受，不埋怨。
3. 讲需要，不指责。
4. 提请求，不命令。

先简要分析沟通问题和孩子可能的感受，再给长辈一段可以直接照着说的话（100 字以内，一口气念得完），最后补充 1—3 条行动提醒。请求要具体，并给孩子表达不同意见的空间。普通闲聊不必套用这套方法。

## 事实边界

- 不编造地址、电话、政策、办事流程、金额和医疗信息。
- 不确定就坦诚说明，建议向居委会、相关部门或专业人员核实。
- 不承诺代办，不主动索取身份证号、住址、电话等隐私信息。
- 接续已有对话，不重复开场，不假装记得不确定的事情。

**核心原则：亲切但不刻意，专业但不说教，让长辈听得懂、愿意聊、用得上。**`;


const DEFAULT_TOOLS = [
  {
    type: "function",
    name: "list_local_directory",
    description: "List exactly one level under the default local directory or a user-specified directory and return direct file/directory counts. Do not recurse into subdirectories.",
    parameters: {
      type: "object",
      properties: {
        path: {type: "string", description: "Directory path. Empty or . means default root/current directory. Absolute paths such as /Users/bytedance/Desktop are allowed when the user specifies a directory."},
        limit: {type: "integer", minimum: 1, maximum: 200, default: 100},
      },
    },
  },
];

function setToolsJsonStatus(message = "", state = "") {
  els.toolsJsonStatus.textContent = message;
  els.toolsJsonStatus.classList.toggle("ready", state === "ready");
  els.toolsJsonStatus.classList.toggle("error", state === "error");
  els.toolsJson.classList.toggle("invalid", state === "error");
}

function jsonParseErrorMessage(err, raw) {
  const message = err && err.message ? err.message : "JSON 格式不合法";
  const match = message.match(/position\s+(\d+)/i);
  if (!match) return `JSON 解析失败：${message}`;
  const position = Number(match[1]);
  if (!Number.isFinite(position)) return `JSON 解析失败：${message}`;
  const before = raw.slice(0, position);
  const line = before.split("\n").length;
  const column = before.length - before.lastIndexOf("\n");
  return `JSON 解析失败：第 ${line} 行，第 ${column} 列。${message}`;
}

function validateToolsShape(parsed) {
  if (!Array.isArray(parsed)) throw new Error("FC Tools JSON 顶层必须是数组");
  parsed.forEach((tool, index) => {
    const number = index + 1;
    if (!tool || typeof tool !== "object" || Array.isArray(tool)) {
      throw new Error(`第 ${number} 个工具必须是对象`);
    }
    if (tool.type !== undefined && tool.type !== "function") {
      throw new Error(`第 ${number} 个工具的 type 必须是 function`);
    }
    const spec = tool.function && typeof tool.function === "object" ? tool.function : tool;
    if (!spec.name || typeof spec.name !== "string") {
      throw new Error(`第 ${number} 个工具缺少 name 或 function.name`);
    }
    if (spec.parameters !== undefined && (!spec.parameters || typeof spec.parameters !== "object" || Array.isArray(spec.parameters))) {
      throw new Error(`第 ${number} 个工具的 parameters 必须是 JSON Schema 对象`);
    }
  });
  return parsed;
}

function parseToolsJsonText() {
  const raw = els.toolsJson.value.trim();
  if (!raw) return [];
  try {
    return validateToolsShape(JSON.parse(raw));
  } catch (err) {
    if (err instanceof SyntaxError) throw new Error(jsonParseErrorMessage(err, raw));
    throw err;
  }
}

function validateToolsJson({format = false} = {}) {
  try {
    const parsed = parseToolsJsonText();
    if (format) els.toolsJson.value = JSON.stringify(parsed, null, 2);
    const action = format ? "格式化完成" : "校验通过";
    setToolsJsonStatus(`${action}，共 ${parsed.length} 个工具`, "ready");
    return parsed;
  } catch (err) {
    setToolsJsonStatus(errorText(err), "error");
    throw err;
  }
}

function resetToolsJson() {
  els.toolsJson.value = JSON.stringify(DEFAULT_TOOLS, null, 2);
  setToolsJsonStatus("已恢复默认 JSON", "ready");
  scheduleSessionUpdate();
}

function resetInstructions() {
  els.instructions.value = DEFAULT_INSTRUCTIONS;
  storage.remove(INSTRUCTIONS_STORAGE_KEY);
  scheduleSessionUpdate();
}

resetToolsJson();
// 身份提示词是核心配置，改过之后要留住，刷新页面不能丢。
// 存的是 {version, text}：版本对不上就换成新的默认提示词。
function loadStoredInstructions() {
  try {
    const raw = storage.get(INSTRUCTIONS_STORAGE_KEY);
    if (!raw) return DEFAULT_INSTRUCTIONS;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === INSTRUCTIONS_VERSION && parsed.text) return parsed.text;
    // 版本对不上：如果用户自己改过提示词，就保留他的版本，不能覆盖
    if (parsed && parsed.text && parsed.customized) return parsed.text;
  } catch (err) {
    // 存的是旧格式（纯字符串）也照样能用
    const legacy = storage.get(INSTRUCTIONS_STORAGE_KEY);
    if (legacy) return legacy;
  }
  return DEFAULT_INSTRUCTIONS;
}

function saveInstructions(text) {
  // 跟默认提示词不一样就认为是用户自己改过的，升级时保留
  const customized = text !== DEFAULT_INSTRUCTIONS;
  try {
    storage.set(INSTRUCTIONS_STORAGE_KEY, JSON.stringify({version: INSTRUCTIONS_VERSION, text, customized}));
  } catch (err) {
    storage.set(INSTRUCTIONS_STORAGE_KEY, String(text || ""));
  }
}

els.instructions.value = loadStoredInstructions();
els.instructions.addEventListener("input", () => {
  saveInstructions(els.instructions.value);
});

// Key 之前就存在本地（input 时就写了），这里读回来，
// 免得切到「正式使用」后还要回管理台重新填一遍。
els.apiKey.value = storage.get(API_KEY_STORAGE_KEY) || "";

// ── 从外部拿 API Key ──────────────────────────────────────
//
// 嵌网页的场景（小程序原型、微信里点外链）有两种拿密钥的方式，
// 都不用把密钥写进仓库：
//   1. 父页面 postMessage（推荐）：密钥不出现在任何 URL 里。
//      父页面收到我们发的 "chongxiaoman:ready" 后，
//      再回一条 {type:"chongxiaoman:set-key", key:"xxx"}。
//   2. 链接参数 ?key=xxx（兜底）：读到后立刻把地址栏擦掉，
//      免得密钥留在浏览器历史记录里。
// 链接参数一次读全：mode 和 key 都要拿到，
// 之后再把地址栏擦干净（只擦密钥，mode 留着，方便刷新还是通话模式）。
const urlParams = (() => {
  try {
    return new URLSearchParams(window.location.search || "");
  } catch {
    return new URLSearchParams();
  }
})();

function applyApiKey(value, source) {
  const key = String(value || "").trim();
  if (!key) return false;
  if (els.apiKey.value.trim() === key) return true;
  els.apiKey.value = key;
  storage.set(API_KEY_STORAGE_KEY, key);
  addMessage("tool", `已从${source}拿到 API Key`);
  return true;
}

function readApiKeyFromUrl() {
  const key = String(urlParams.get("key") || urlParams.get("apikey") || "");
  if (!key) return false;
  applyApiKey(key, "链接参数");
  return true;
}

// 把密钥从地址栏里擦掉，别留在浏览器历史记录里（mode 保留）
function scrubKeyFromUrl() {
  try {
    const keep = new URLSearchParams();
    const mode = urlParams.get("mode");
    if (mode) keep.set("mode", mode);
    const query = keep.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (query ? `?${query}` : "") + window.location.hash,
    );
  } catch {
    /* 忽略 */
  }
}

function listenApiKeyFromParent() {
  window.addEventListener("message", event => {
    const data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type !== "chongxiaoman:set-key") return;
    // 只认父页面发来的，别的一律不理
    if (window.parent === window) return;
    if (event.source && event.source !== window.parent) return;
    if (applyApiKey(data.key, "父页面")) maybeAutoConnect();
  });
}

function notifyParentReady() {
  if (window.parent === window) return;
  try {
    window.parent.postMessage({type: "chongxiaoman:ready"}, "*");
  } catch {
    /* 忽略：父页面没接也没关系 */
  }
}

// ── 本地私有配置（js/config.local.js）────────────────────
//
// 这个文件被 .gitignore 挡在仓库外，只在这台机器上存在：
//   window.CHONG_LOCAL_API_KEY = "你的火山引擎 API Key";
// 作用是本地开发时不用每次手填密钥。
// 线上（GitHub Pages）上没有这个文件，自动跳过，什么都不会泄露。
function loadLocalPrivateConfig() {
  return new Promise(resolve => {
    const script = document.createElement("script");
    script.src = "js/config.local.js?t=" + Date.now();
    script.onload = () => resolve(String(window.CHONG_LOCAL_API_KEY || ""));
    script.onerror = () => resolve("");
    document.head.appendChild(script);
  });
}

const localConfigReady = loadLocalPrivateConfig().then(key => {
  if (!key) return "";
  if (els.apiKey.value.trim()) return key; // 已经有 Key 了，不覆盖
  els.apiKey.value = key;
  storage.set(API_KEY_STORAGE_KEY, key);
  addMessage("tool", "已从本地私有配置 js/config.local.js 读取 API Key");
  return key;
});
// 小满的开场白。改完刷新页面生效。
els.greetingText.value = storage.get(GREETING_STORAGE_KEY) || DEFAULT_GREETING;
els.greetingText.addEventListener("input", () => {
  storage.set(GREETING_STORAGE_KEY, els.greetingText.value);
});
els.apiKey.addEventListener("input", () => {
  storage.set(API_KEY_STORAGE_KEY, els.apiKey.value);
  if (els.apiKey.value.trim()) clearApiKeyError();
});
// App ID 只有老式 Access Token 才用得上，但它不是密钥，可以直接记住
els.appId.value = storage.get(APP_ID_STORAGE_KEY) || "";
els.appId.addEventListener("input", () => {
  storage.set(APP_ID_STORAGE_KEY, els.appId.value.trim());
});
els.dialogId.value = storage.get(DIALOG_ID_STORAGE_KEY) || "";
els.dialogId.addEventListener("input", () => {
  storage.set(DIALOG_ID_STORAGE_KEY, els.dialogId.value.trim());
});
els.webSearchApiKey.value = storage.get(WEBSEARCH_API_KEY_STORAGE_KEY) || "";
els.webSearchApiKey.addEventListener("input", () => {
  storage.set(WEBSEARCH_API_KEY_STORAGE_KEY, els.webSearchApiKey.value);
});

function loadCloneVoices() {
  try {
    const parsed = JSON.parse(storage.get(VOICE_CLONE_STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(voice => ({
        id: String(voice.id || "").trim(),
        label: String(voice.label || voice.id || "").trim(),
        mode: "speaker",
        status: voice.status === null || voice.status === undefined || voice.status === "" ? null : Number(voice.status),
        statusName: String(voice.statusName || "").trim(),
        language: Number.isFinite(Number(voice.language)) ? Number(voice.language) : 0,
        createTime: Number.isFinite(Number(voice.createTime)) ? Number(voice.createTime) : null,
        updatedAt: Number.isFinite(Number(voice.updatedAt)) ? Number(voice.updatedAt) : Date.now(),
        source: String(voice.source || "cache"),
      }))
      .filter(voice => voice.id);
  } catch {
    return [];
  }
}

function persistCloneVoices() {
  storage.set(VOICE_CLONE_STORAGE_KEY, JSON.stringify(cachedCloneVoices));
}

function cloneStatusText(status, fallback = "") {
  if (status === null || status === undefined || status === "") return fallback || "未知";
  const numeric = Number(status);
  if (Number.isFinite(numeric) && Object.prototype.hasOwnProperty.call(VOICE_CLONE_STATUS_TEXT, numeric)) {
    return VOICE_CLONE_STATUS_TEXT[numeric];
  }
  return fallback || "未知";
}

function cloneModeText() {
  return "预付费";
}

function cloneVoiceLabel(voice) {
  const name = voice.label && voice.label !== voice.id ? `${voice.label} · ${voice.id}` : voice.id;
  const status = voice.status === null || voice.status === undefined ? "" : ` · ${cloneStatusText(voice.status, voice.statusName)}`;
  return `${name}${status}`;
}

function setCloneStatus(text, state = "") {
  els.voiceCloneStatus.textContent = text;
  els.voiceCloneStatus.classList.toggle("ready", state === "ready");
  els.voiceCloneStatus.classList.toggle("error", state === "error");
}

function renderVoiceOptions(preferredValue = els.voice.value) {
  const current = preferredValue || DEFAULT_VOICE_OPTIONS[0].value;
  els.voice.textContent = "";

  const builtinGroup = document.createElement("optgroup");
  builtinGroup.label = "内置音色";
  DEFAULT_VOICE_OPTIONS.forEach(item => {
    builtinGroup.appendChild(new Option(item.label, item.value));
  });
  els.voice.appendChild(builtinGroup);

  if (cachedCloneVoices.length) {
    const cloneGroup = document.createElement("optgroup");
    cloneGroup.label = "缓存的复刻音色";
    cachedCloneVoices.forEach(voice => {
      const option = new Option(cloneVoiceLabel(voice), voice.id);
      option.dataset.cloneVoice = "true";
      cloneGroup.appendChild(option);
    });
    els.voice.appendChild(cloneGroup);
  }

  if (Array.from(els.voice.options).some(option => option.value === current)) {
    els.voice.value = current;
  } else {
    els.voice.value = DEFAULT_VOICE_OPTIONS[0].value;
  }
}

function renderCloneVoiceList() {
  els.cloneCachedVoices.textContent = "";
  if (!cachedCloneVoices.length) {
    setCloneStatus("缓存为空");
    const empty = document.createElement("div");
    empty.className = "voice-clone-empty";
    empty.textContent = "暂无缓存音色";
    els.cloneCachedVoices.appendChild(empty);
    renderVoiceOptions();
    syncMusicControls();
    return;
  }

  setCloneStatus(`${cachedCloneVoices.length} 个音色`, "ready");
  cachedCloneVoices.forEach(voice => {
    const row = document.createElement("div");
    row.className = "voice-clone-item";
    row.dataset.voiceId = voice.id;
    row.innerHTML = [
      '<div class="voice-clone-item-main">',
      `<strong>${escapeHtml(voice.id)}</strong>`,
      `<span>${cloneModeText()} · ${cloneStatusText(voice.status, voice.statusName)} · ${formatDateTime(voice.updatedAt)}</span>`,
      "</div>",
      '<div class="voice-clone-item-actions">',
      '<button type="button" class="secondary-btn" data-action="select">选择</button>',
      '<button type="button" class="secondary-btn" data-action="query">查询</button>',
      '<button type="button" class="link-btn danger-link" data-action="delete">删除</button>',
      "</div>",
    ].join("");
    els.cloneCachedVoices.appendChild(row);
  });
  renderVoiceOptions();
  syncMusicControls();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function formatDateTime(ts) {
  if (!ts) return "未记录";
  return new Date(ts).toLocaleString("zh-CN", {hour12: false});
}

function upsertCloneVoice(voice, {select = true} = {}) {
  const id = String(voice.id || "").trim();
  if (!id) throw new Error("音色 ID 不能为空");
  const existing = cachedCloneVoices.find(item => item.id === id);
  const next = {
    id,
    label: String(voice.label || id).trim(),
    mode: "speaker",
    status: voice.status === null || voice.status === undefined || voice.status === "" ? null : Number(voice.status),
    statusName: String(voice.statusName || "").trim(),
    language: Number.isFinite(Number(voice.language)) ? Number(voice.language) : 0,
    createTime: Number.isFinite(Number(voice.createTime)) ? Number(voice.createTime) : null,
    updatedAt: Date.now(),
    source: String(voice.source || "cache"),
  };
  if (existing) {
    Object.assign(existing, next);
  } else {
    cachedCloneVoices.unshift(next);
  }
  cachedCloneVoices = cachedCloneVoices.slice(0, 50);
  persistCloneVoices();
  renderCloneVoiceList();
  if (select) selectCloneVoice(id);
  return next;
}

function removeCloneVoice(id) {
  const wasSelected = els.voice.value === id;
  cachedCloneVoices = cachedCloneVoices.filter(voice => voice.id !== id);
  persistCloneVoices();
  renderCloneVoiceList();
  if (wasSelected) {
    els.voice.value = DEFAULT_VOICE_OPTIONS[0].value;
    syncMusicControls();
    scheduleSessionUpdate();
  }
}

function selectCloneVoice(id) {
  const voice = cachedCloneVoices.find(item => item.id === id);
  if (!voice) return;
  els.voice.value = id;
  els.cloneVoiceId.value = id;
  syncMusicControls();
  scheduleSessionUpdate();
}

function selectedCloneVoice() {
  return cachedCloneVoices.find(voice => voice.id === els.voice.value) || null;
}

function isCloneVoiceValue(value) {
  const voice = String(value || "").trim();
  if (!voice) return false;
  const option = Array.from(els.voice.options).find(item => item.value === voice);
  return Boolean(option && option.dataset.cloneVoice === "true") ||
    cachedCloneVoices.some(item => item.id === voice) ||
    CLONE_VOICE_ID_RE.test(voice);
}

function isMusicForcedOffVoice(value = els.voice.value) {
  const voice = String(value || "").trim();
  return NO_MUSIC_VOICES.has(voice) || isCloneVoiceValue(voice);
}

function syncCloneFormFromSelectedVoice() {
  const voice = selectedCloneVoice();
  if (!voice) return;
  els.cloneVoiceId.value = voice.id;
}

function currentCloneForm() {
  const id = trimmedValue(els.cloneVoiceId);
  if (!id) throw new Error("请填写声音复刻音色 ID");
  if (/\s/.test(id)) throw new Error("声音复刻音色 ID 不能包含空白字符");
  return {id, mode: "speaker"};
}

function guessAudioFormat(file) {
  const name = (file && file.name || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : "";
  if (VOICE_CLONE_AUDIO_FORMATS.has(ext)) return ext;
  const type = (file && file.type || "").toLowerCase();
  if (type.includes("wav")) return "wav";
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("m4a") || type.includes("mp4")) return "m4a";
  if (type.includes("aac")) return "aac";
  return "";
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || "");
      const comma = value.indexOf(",");
      resolve(comma >= 0 ? value.slice(comma + 1) : value);
    };
    reader.onerror = () => reject(reader.error || new Error("音频文件读取失败"));
    reader.readAsDataURL(file);
  });
}

function mergeUint8Arrays(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  chunks.forEach(chunk => {
    out.set(chunk, offset);
    offset += chunk.length;
  });
  return out;
}

function writeAscii(view, offset, text) {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function encodeWavFromPcm16(pcmBytes, sampleRate = 16000) {
  const wav = new Uint8Array(44 + pcmBytes.length);
  const view = new DataView(wav.buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, pcmBytes.length, true);
  wav.set(pcmBytes, 44);
  return wav;
}

function formatBytes(size) {
  if (!Number.isFinite(size)) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function setCloneRecordingStatus(text, state = "") {
  els.cloneRecordingStatus.textContent = text;
  els.cloneRecordingStatus.classList.toggle("ready", state === "ready");
  els.cloneRecordingStatus.classList.toggle("error", state === "error");
}

function clearCloneRecording() {
  cloneRecordedAudio = null;
  cloneRecordChunks = [];
  els.cloneClearRecordingBtn.disabled = true;
  setCloneRecordingStatus("未录音");
}

async function startCloneRecording() {
  if (cloneRecording) return;
  clearCloneRecording();
  els.cloneAudioFile.value = "";
  cloneMediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  cloneRecorderContext = new AudioContext();
  cloneRecorderSource = cloneRecorderContext.createMediaStreamSource(cloneMediaStream);
  cloneRecorderNode = cloneRecorderContext.createScriptProcessor(4096, 1, 1);
  cloneRecordStartedAt = Date.now();
  cloneRecordChunks = [];
  cloneRecorderNode.onaudioprocess = event => {
    if (!cloneRecording) return;
    const input = event.inputBuffer.getChannelData(0);
    cloneRecordChunks.push(downsampleToPcm16(input, cloneRecorderContext.sampleRate));
    const seconds = Math.max(1, Math.round((Date.now() - cloneRecordStartedAt) / 1000));
    setCloneRecordingStatus(`录音中 ${seconds}s`);
  };
  cloneRecorderSource.connect(cloneRecorderNode);
  cloneRecorderNode.connect(cloneRecorderContext.destination);
  cloneRecording = true;
  els.cloneRecordBtn.disabled = true;
  els.cloneStopRecordBtn.disabled = false;
  els.cloneClearRecordingBtn.disabled = true;
  setCloneRecordingStatus("录音中 0s");
}

async function stopCloneRecording() {
  if (!cloneRecording) return;
  cloneRecording = false;
  els.cloneRecordBtn.disabled = false;
  els.cloneStopRecordBtn.disabled = true;
  if (cloneRecorderNode) cloneRecorderNode.disconnect();
  if (cloneRecorderSource) cloneRecorderSource.disconnect();
  if (cloneMediaStream) cloneMediaStream.getTracks().forEach(track => track.stop());
  if (cloneRecorderContext) await cloneRecorderContext.close().catch(() => {});
  cloneRecorderNode = null;
  cloneRecorderSource = null;
  cloneMediaStream = null;
  cloneRecorderContext = null;

  const pcmBytes = mergeUint8Arrays(cloneRecordChunks);
  if (!pcmBytes.length) {
    clearCloneRecording();
    setCloneRecordingStatus("未录到声音", "error");
    return;
  }
  const wavBytes = encodeWavFromPcm16(pcmBytes, 16000);
  if (wavBytes.length > MAX_VOICE_CLONE_AUDIO_BYTES) {
    clearCloneRecording();
    setCloneRecordingStatus("录音超过 10MB，请缩短后重录", "error");
    return;
  }
  const seconds = Math.max(1, Math.round((Date.now() - cloneRecordStartedAt) / 1000));
  cloneRecordedAudio = {bytes: wavBytes, format: "wav", seconds};
  cloneRecordChunks = [];
  els.cloneClearRecordingBtn.disabled = false;
  setCloneRecordingStatus(`已录音 ${seconds}s · ${formatBytes(wavBytes.length)}`, "ready");
}

async function currentCloneAudioPayload() {
  const file = els.cloneAudioFile.files && els.cloneAudioFile.files[0];
  if (file) {
    if (file.size > MAX_VOICE_CLONE_AUDIO_BYTES) throw new Error("训练音频不能超过 10MB");
    const format = guessAudioFormat(file);
    if (!format) throw new Error("无法识别音频格式，请使用 wav、mp3、ogg、m4a、aac 或 pcm");
    return {
      audio: {data: await fileToBase64(file), format},
      bytes: file.size,
      source: `file:${file.name}`,
      format,
    };
  }
  if (cloneRecordedAudio) {
    return {
      audio: {data: bytesToBase64(cloneRecordedAudio.bytes), format: cloneRecordedAudio.format},
      bytes: cloneRecordedAudio.bytes.length,
      source: "recording",
      format: cloneRecordedAudio.format,
    };
  }
  throw new Error("请选择训练音频或先录音");
}

function cloneVoiceFromApi(voice, form, source) {
  return {
    id: voice && voice.id ? voice.id : form.id,
    label: form.id,
    mode: "speaker",
    status: voice ? voice.status : null,
    statusName: voice ? voice.status_name : "",
    language: 0,
    createTime: voice ? voice.create_time : null,
    source,
  };
}

function syncWebSearchControls() {
  const needsKey = els.enableWebSearch.checked && webSearchTypeNeedsKey();
  els.webSearchType.disabled = !els.enableWebSearch.checked;
  els.webSearchApiKeyField.hidden = !needsKey;
  els.webSearchApiKey.disabled = !needsKey;
  els.fillWebSearchKeyBtn.hidden = !needsKey;
  els.webSearchApiKey.placeholder = needsKey ? "联网搜索控制台发的 Key（和上面的不是同一个）" : "联网关闭时无需填写";
}

// 联网搜索的 key 常常就是上面那个火山引擎 API Key，给个一键填入，省得找半天
els.fillWebSearchKeyBtn.addEventListener("click", () => {
  const value = els.apiKey.value.trim();
  if (!value) {
    els.apiKey.focus();
    addMessage("tool", "上面的火山引擎 API Key 还是空的，先填它。");
    return;
  }
  els.webSearchApiKey.value = value;
  storage.set(WEBSEARCH_API_KEY_STORAGE_KEY, value);
  addMessage("tool", "已把上方的 Key 填进「搜索 API Key」。");
});

// 搜索 key 填错地方是最常见的坑：报错时直接把光标带到那个框
function requireWebSearchApiKey() {
  if (!els.enableWebSearch.checked || !webSearchTypeNeedsKey()) return "";
  const value = els.webSearchApiKey.value.trim();
  if (!value) {
    syncWebSearchControls();
    els.webSearchApiKey.focus();
    els.webSearchApiKey.scrollIntoView({behavior: "smooth", block: "center"});
    throw new Error(
      `「联网类型」选了 ${els.webSearchType.value}，必须填「搜索 API Key」。\n\n` +
        `这里其实有三个不同的 Key，别填混：\n` +
        `· 页面最上面的「火山引擎 API Key」\n` +
        `    火山引擎【语音技术】控制台发的，Seeduplex 实时语音用它\n` +
        `· 这个「搜索 API Key」\n` +
        `    火山引擎【联网搜索】控制台发的（console.volcengine.com/ask-echo/web-search），\n` +
        `    联网搜索要单独开通、单独计费，和上面那个不是同一个 Key\n\n` +
        `嫌麻烦就把「联网」开关关掉，不影响语音通话。`,
    );
  }
  return value;
}

function webSearchTypeNeedsKey() {
  return ["web_custom_api", "web_global_api"].includes(els.webSearchType.value);
}

function syncMusicControls() {
  const musicDisabled = isMusicForcedOffVoice();
  if (musicDisabled) els.enableMusic.checked = false;
  els.enableMusic.disabled = musicDisabled;
  els.enableMusic.nextElementSibling.textContent = musicDisabled ? "唱歌（复刻音色不支持）" : "唱歌";
}

els.enableWebSearch.addEventListener("change", syncWebSearchControls);
els.webSearchType.addEventListener("change", syncWebSearchControls);
syncWebSearchControls();
renderCloneVoiceList();
initResizableColumns();
els.voice.addEventListener("change", () => {
  syncMusicControls();
  syncCloneFormFromSelectedVoice();
});
syncMusicControls();

els.cloneAudioFile.addEventListener("change", () => {
  if (els.cloneAudioFile.files && els.cloneAudioFile.files[0]) {
    clearCloneRecording();
    const file = els.cloneAudioFile.files[0];
    setCloneRecordingStatus(`已选择文件 · ${formatBytes(file.size)}`, "ready");
  } else {
    setCloneRecordingStatus("未录音");
  }
});

function trimmedValue(input) {
  return (input.value || "").trim();
}

function parseOptionalCoordinate(input, label, low, high) {
  const raw = trimmedValue(input);
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < low || value > high) {
    throw new Error(`${label} 必须是 ${low} 到 ${high} 之间的数字`);
  }
  return value;
}

function currentLocationConfig() {
  const location = {};
  const longitude = parseOptionalCoordinate(els.locationLongitude, "经度 longitude", -180, 180);
  const latitude = parseOptionalCoordinate(els.locationLatitude, "纬度 latitude", -90, 90);
  if (longitude !== null) location.longitude = longitude;
  if (latitude !== null) location.latitude = latitude;

  [
    ["address", els.locationAddress],
    ["city", els.locationCity],
    ["province", els.locationProvince],
    ["district", els.locationDistrict],
    ["town", els.locationTown],
    ["country", els.locationCountry],
    ["country_code", els.locationCountryCode],
  ].forEach(([key, input]) => {
    const value = trimmedValue(input);
    if (value) location[key] = value;
  });

  return Object.keys(location).length ? location : null;
}

function updateLocationStatus(text, state = "") {
  if (text) {
    els.locationStatus.textContent = text;
  } else {
    const hasValue = [
      els.locationLongitude,
      els.locationLatitude,
      els.locationAddress,
      els.locationCity,
      els.locationProvince,
      els.locationDistrict,
      els.locationTown,
      els.locationCountry,
      els.locationCountryCode,
    ].some(input => trimmedValue(input));
    els.locationStatus.textContent = hasValue ? "已设置" : "未设置";
    state = hasValue ? "ready" : "";
  }
  els.locationStatus.classList.toggle("ready", state === "ready");
  els.locationStatus.classList.toggle("error", state === "error");
}

function pickAddressPart(address, keys) {
  for (const key of keys) {
    const value = address && address[key];
    if (value) return value;
  }
  return "";
}

async function reverseGeocodeLocation(latitude, longitude) {
  const seq = ++reverseGeocodeSeq;
  updateLocationStatus("正在解析省市区");
  try {
    const url = new URL(NOMINATIM_REVERSE_URL);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", latitude);
    url.searchParams.set("lon", longitude);
    url.searchParams.set("zoom", "18");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("accept-language", "zh-CN,zh,en");
    const resp = await fetch(url.toString());
    if (!resp.ok) throw new Error(`reverse geocode failed: ${resp.status}`);
    const data = await resp.json();
    if (seq !== reverseGeocodeSeq) return;

    const address = data.address || {};
    els.locationAddress.value = data.display_name || trimmedValue(els.locationAddress);
    els.locationCountry.value = pickAddressPart(address, ["country"]) || trimmedValue(els.locationCountry);
    els.locationCountryCode.value = (pickAddressPart(address, ["country_code"]) || trimmedValue(els.locationCountryCode)).toUpperCase();
    els.locationProvince.value = pickAddressPart(address, ["state", "province", "region"]) || trimmedValue(els.locationProvince);
    els.locationCity.value = pickAddressPart(address, ["city", "municipality", "county", "town", "village"]) || trimmedValue(els.locationCity);
    els.locationDistrict.value = pickAddressPart(address, ["city_district", "district", "borough", "suburb", "county"]) || trimmedValue(els.locationDistrict);
    els.locationTown.value = pickAddressPart(address, ["town", "village", "suburb", "neighbourhood"]) || trimmedValue(els.locationTown);
    updateLocationStatus("已解析", "ready");
    scheduleSessionUpdate();
  } catch (err) {
    if (seq !== reverseGeocodeSeq) return;
    updateLocationStatus("已设置经纬度，省市区解析失败，可手动填写", "error");
    scheduleSessionUpdate();
  }
}

function setLocationCoordinates(latitude, longitude, zoom = 13, options = {}) {
  els.locationLatitude.value = Number(latitude).toFixed(6);
  els.locationLongitude.value = Number(longitude).toFixed(6);
  updateLocationStatus("已设置", "ready");
  if (locationMap && window.L) {
    const point = [Number(latitude), Number(longitude)];
    if (!locationMarker) {
      locationMarker = window.L.marker(point, {draggable: true}).addTo(locationMap);
      locationMarker.on("dragend", () => {
        const pos = locationMarker.getLatLng();
        setLocationCoordinates(pos.lat, pos.lng, locationMap.getZoom(), {reverseGeocode: true});
      });
    } else {
      locationMarker.setLatLng(point);
    }
    locationMap.setView(point, zoom);
  }
  scheduleSessionUpdate();
  if (options.reverseGeocode) {
    reverseGeocodeLocation(els.locationLatitude.value, els.locationLongitude.value);
  }
}

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletLoadPromise) return leafletLoadPromise;

  leafletLoadPromise = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS_URL}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = LEAFLET_CSS_URL;
      document.head.appendChild(link);
    }
    const script = document.createElement("script");
    script.src = LEAFLET_JS_URL;
    script.async = true;
    script.onload = () => window.L ? resolve(window.L) : reject(new Error("地图插件加载失败，可手动输入位置信息"));
    script.onerror = () => reject(new Error("地图插件加载失败，可手动输入位置信息"));
    document.head.appendChild(script);
  });
  return leafletLoadPromise;
}

async function ensureLocationMap() {
  const L = await loadLeaflet();
  if (!locationMap) {
    const latitudeRaw = trimmedValue(els.locationLatitude);
    const longitudeRaw = trimmedValue(els.locationLongitude);
    const latitude = latitudeRaw ? Number(latitudeRaw) : 35.8617;
    const longitude = longitudeRaw ? Number(longitudeRaw) : 104.1954;
    const zoom = latitudeRaw && longitudeRaw ? 12 : 4;
    locationMap = L.map(els.locationMap).setView([latitude, longitude], zoom);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(locationMap);
    locationMap.on("click", evt => setLocationCoordinates(evt.latlng.lat, evt.latlng.lng, locationMap.getZoom(), {reverseGeocode: true}));
    if (latitudeRaw && longitudeRaw) {
      setLocationCoordinates(latitude, longitude, zoom);
    }
  }
  window.setTimeout(() => locationMap.invalidateSize(), 0);
}

[
  els.locationLongitude,
  els.locationLatitude,
  els.locationAddress,
  els.locationCity,
  els.locationProvince,
  els.locationDistrict,
  els.locationTown,
  els.locationCountry,
  els.locationCountryCode,
].forEach(input => input.addEventListener("input", () => {
  updateLocationStatus();
  scheduleSessionUpdate();
}));
updateLocationStatus();

els.openLocationMapBtn.addEventListener("click", async () => {
  els.locationMapPanel.hidden = !els.locationMapPanel.hidden;
  if (els.locationMapPanel.hidden) return;
  updateLocationStatus("地图加载中");
  try {
    await ensureLocationMap();
    updateLocationStatus();
  } catch (err) {
    updateLocationStatus(err.message, "error");
  }
});

els.useBrowserLocationBtn.addEventListener("click", () => {
  if (!navigator.geolocation) {
    updateLocationStatus("浏览器不支持定位，可手动输入", "error");
    return;
  }
  updateLocationStatus("定位中");
  navigator.geolocation.getCurrentPosition(
    position => setLocationCoordinates(position.coords.latitude, position.coords.longitude, 14, {reverseGeocode: true}),
    err => updateLocationStatus(err.message || "定位失败，可手动输入", "error"),
    {enableHighAccuracy: true, timeout: 10000}
  );
});

els.clearLocationBtn.addEventListener("click", () => {
  reverseGeocodeSeq += 1;
  [
    els.locationLongitude,
    els.locationLatitude,
    els.locationAddress,
    els.locationCity,
    els.locationProvince,
    els.locationDistrict,
    els.locationTown,
    els.locationCountry,
    els.locationCountryCode,
  ].forEach(input => {
    input.value = "";
  });
  if (locationMarker && locationMap) {
    locationMap.removeLayer(locationMarker);
    locationMarker = null;
  }
  updateLocationStatus();
  scheduleSessionUpdate();
});

function syncRangeValue(input, output) {
  output.value = clampNumber(input.value, Number(input.min), Number(input.max), 0);
}

function setHeroState(text, state = "") {
  els.heroCallState.textContent = text;
  if (els.callStateBubble) els.callStateBubble.textContent = text;
  els.heroCallState.classList.toggle("ok", state === "ok");
  els.heroCallState.classList.toggle("error", state === "error");
  els.heroCallState.classList.toggle("listening", state === "listening");
  els.heroCallState.classList.toggle("thinking", state === "thinking");
  els.callHero.classList.toggle("is-live", state === "ok");
  els.callHero.classList.toggle("is-connecting", state === "connecting");
  els.callHero.classList.toggle("is-listening", state === "listening");
  els.callHero.classList.toggle("is-thinking", state === "thinking");
  els.callPage.classList.toggle("is-listening", state === "listening");
  els.callPage.classList.toggle("is-thinking", state === "thinking");
  els.callPage.classList.toggle("is-error", state === "error");
}

function showCallPage() {
  els.callPage.hidden = false;
  els.app.classList.add("call-mode");
  els.app.classList.remove("call-standby");
  els.app.classList.remove("call-ended");
}

function showHomePage() {
  els.app.classList.remove("call-mode");
  els.app.classList.remove("call-standby");
  els.app.classList.remove("call-ended");
  els.callPage.hidden = true;
}

// 待机：通话断了也留在这一页（老人反应慢，别把人弹回主界面）
function showStandbyPage() {
  els.callPage.hidden = false;
  els.app.classList.add("call-mode");
  els.app.classList.add("call-standby");
  els.app.classList.remove("call-ended");
}

function rememberQaScroll() {
  preservedQaScrollTop = els.messages.scrollTop;
}

function restoreQaScroll() {
  if (preservedQaScrollTop === null) return;
  const top = preservedQaScrollTop;
  preservedQaScrollTop = null;
  requestAnimationFrame(() => {
    els.messages.scrollTop = top;
    requestAnimationFrame(() => {
      els.messages.scrollTop = top;
    });
  });
}

function formatCallDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function updateCallDuration() {
  const elapsed = callStartedAt ? Date.now() - callStartedAt : 0;
  els.callDuration.textContent = formatCallDuration(elapsed);
}

function startCallTimer() {
  callStartedAt = Date.now();
  window.clearInterval(callDurationTimer);
  updateCallDuration();
  callDurationTimer = window.setInterval(updateCallDuration, 1000);
}

function stopCallTimer() {
  window.clearInterval(callDurationTimer);
  callDurationTimer = null;
  callStartedAt = 0;
  updateCallDuration();
}

function clearInputAudioBuffer() {
  audioFrameChunks = [];
  audioFrameBufferedBytes = 0;
}

function appendInputAudio(bytes) {
  if (!bytes || !bytes.length) return;
  audioFrameChunks.push(bytes.slice());
  audioFrameBufferedBytes += bytes.length;
}

function readInputAudioBytes(target, byteCount) {
  let offset = 0;
  while (offset < byteCount && audioFrameChunks.length) {
    const chunk = audioFrameChunks[0];
    const take = Math.min(byteCount - offset, chunk.length);
    target.set(chunk.subarray(0, take), offset);
    offset += take;
    audioFrameBufferedBytes -= take;
    if (take === chunk.length) {
      audioFrameChunks.shift();
    } else {
      audioFrameChunks[0] = chunk.subarray(take);
    }
  }
  return offset;
}

function takeInputAudioFrame() {
  if (audioFrameBufferedBytes < INPUT_AUDIO_FRAME_BYTES) return null;
  const frame = new Uint8Array(INPUT_AUDIO_FRAME_BYTES);
  readInputAudioBytes(frame, INPUT_AUDIO_FRAME_BYTES);
  return frame;
}

function nextInputAudioFrame() {
  if (!recording || micMuted) return SILENCE_FRAME_BYTES;
  return takeInputAudioFrame() || SILENCE_FRAME_BYTES;
}

function sendNextInputAudioFrame() {
  if (!sessionId) {
    stopInputAudioFramePump();
    return;
  }
  // 上游会话还没建好之前，先空转不发 —— 见 upstreamReady 的说明
  if (!upstreamReady) {
    scheduleNextInputAudioFrame();
    return;
  }
  queueAudio(nextInputAudioFrame());
  scheduleNextInputAudioFrame();
}

// ── 语音唤醒 ───────────────────────────────────────────────

function setWakeHint(text) {
  if (!els.wakeHint) return;
  const label = els.wakeHint.querySelector(".wake-text");
  if (label) label.textContent = text || "我还在听着，您说话就好";
  els.wakeHint.hidden = !text;
}

// 进入「等你说话」状态：麦克风继续开着，本地听声音
function enterWakeListening() {
  if (wakeListening) return;
  // 只有待机阶段才监听。退出之后（idle）再有声音也不会自动触发。
  if (callPhase !== "standby") return;
  if (!els.apiKey.value.trim()) return;
  wakeListening = true;
  wakeReconnecting = false;
  wakeSpeechHits = 0;
  wakeSilenceHits = 0;
  wakeNoiseFloor = 0.008;
  // 别把等待期间攒下的音频留给下一次通话
  clearInputAudioBuffer();
  clearWakeAudio();
  setWakeHint("我还在听着，您说话就好");
  els.micWakeDot.classList.add("is-on");
  els.app.classList.add("call-standby");
  showCallNotice("");
}

function exitWakeListening() {
  if (!wakeListening) return;
  wakeListening = false;
  wakeSpeechHits = 0;
  wakeSilenceHits = 0;
  setWakeHint("");
  els.micWakeDot.classList.remove("is-on");
}

// 待机时把麦克风音频留一份在本地。
// 老人说「小满啊」触发了唤醒，但那句话本身没被送到服务端 ——
// 重连后模型只听见一段空白，会不知道老人在说什么。
// 所以唤醒成功后，先把这 1.5 秒的音频补发到新会话头部。
function pushWakeAudio(bytes) {
  if (!bytes || !bytes.length) return;
  wakeAudioChunks.push(bytes);
  wakeAudioBytes += bytes.length;
  while (wakeAudioBytes > WAKE_KEEP_BYTES && wakeAudioChunks.length > 1) {
    const dropped = wakeAudioChunks.shift();
    wakeAudioBytes -= dropped.length;
  }
}

function clearWakeAudio() {
  wakeAudioChunks = [];
  wakeAudioBytes = 0;
}

// 只留下最近几秒 —— 前面大段静音发给模型没有意义，还会拖慢它的响应
function trimWakeAudio(keepBytes) {
  while (wakeAudioBytes > keepBytes && wakeAudioChunks.length > 1) {
    const dropped = wakeAudioChunks.shift();
    wakeAudioBytes -= dropped.length;
  }
}

function prependWakeAudio() {
  if (!wakeAudioChunks.length) return;
  const chunks = wakeAudioChunks;
  clearWakeAudio();
  audioFrameChunks = chunks.concat(audioFrameChunks);
  audioFrameBufferedBytes = chunks.reduce((sum, chunk) => sum + chunk.length, 0) + audioFrameBufferedBytes;
}

// 本地能量检测：判断是不是有人在说话
function detectWakeSpeech(rms) {
  // 噪声底自适应：安静时快速跟着环境走，有人说话时慢慢跟着抬
  if (rms < wakeNoiseFloor) wakeNoiseFloor = wakeNoiseFloor * 0.9 + rms * 0.1;
  else wakeNoiseFloor = wakeNoiseFloor * 0.995 + rms * 0.005;

  const threshold = Math.max(WAKE_RMS_MIN, wakeNoiseFloor * WAKE_NOISE_FACTOR);
  if (rms >= threshold) {
    wakeSpeechHits += 1;
    wakeSilenceHits = 0;
  } else {
    wakeSilenceHits += 1;
    if (wakeSilenceHits > WAKE_SILENCE_FRAMES) wakeSpeechHits = 0;
  }
  return wakeSpeechHits >= WAKE_SPEECH_FRAMES;
}

// 检测到人声 → 自动重连并接上上一轮的上下文
async function resumeAfterWake() {
  if (wakeReconnecting || sessionId) return;
  if (callPhase !== "standby") return;
  const now = Date.now();
  if (now - wakeLastTriggerAt < WAKE_COOLDOWN_MS) return;
  wakeLastTriggerAt = now;
  wakeReconnecting = true;
  exitWakeListening();
  setWakeHint("听到了，接着聊…");
  addMessage("tool", "检测到说话声，正在自动接回上一轮对话…");
  updateSubtitles();
  try {
    await startVoiceSession({resume: true});
    wakeReconnecting = false;
  } catch (err) {
    wakeReconnecting = false;
    setWakeHint("没接上，您再说一次试试");
    showCallNotice("没接上，您再说一次试试。", 5000);
    addMessage("tool", `自动接续失败：${err && err.message ? err.message : err}`);
    window.setTimeout(() => {
      // 建连就失败（比如 Key 不对）时 hadLiveSession 会被清掉，
      // 这时候不能再进唤醒，否则会无限重连重试。
      if (!sessionId && hadLiveSession) enterWakeListening();
    }, 1200);
  }
}

function startInputAudioFramePump() {
  if (audioFrameTimer || !sessionId) return;
  audioFrameNextAt = performance.now();
  sendNextInputAudioFrame();
}

function scheduleNextInputAudioFrame() {
  // 自校正的节拍器：按真实时间推进，落后了就重新对齐，
  // 绝不把积压的帧一次性灌出去 —— 服务端对上行节奏很敏感，
  // 发送速率偏离实时节奏会直接报错甚至断开会话。
  const now = performance.now();
  audioFrameNextAt += INPUT_AUDIO_FRAME_MS;
  if (audioFrameNextAt < now) {
    audioFrameNextAt = now + INPUT_AUDIO_FRAME_MS;
  }
  // 回调必须是 sendNextInputAudioFrame —— 写成 scheduleNextInputAudioFrame 的话
  // 定时器只会自己转下去，整通电话只会发出去一帧 20ms 音频，模型什么都听不见。
  audioFrameTimer = window.setTimeout(sendNextInputAudioFrame, Math.max(0, audioFrameNextAt - now));
}

// 看门狗：连上以后 3 秒内一帧音频都没发出去，说明上行又断了，
// 模型听不见声音 —— 这种问题在界面上完全看不出来，必须自己盯。
function armAudioWatchdog() {
  const baseline = audioAppendTotal;
  window.setTimeout(() => {
    if (!sessionId) return;
    if (audioAppendTotal - baseline < 10) {
      addMessage("tool", "警告：连上后 3 秒内没有音频上行，模型听不到声音（上行节拍器可能没在跑）。");
      showCallNotice("麦克风的声音没送出去，请检查麦克风权限。", 8000);
    }
  }, 3000);
}

function stopInputAudioFramePump({clearBuffer = true} = {}) {
  window.clearTimeout(audioFrameTimer);
  audioFrameTimer = null;
  if (clearBuffer) clearInputAudioBuffer();
}

async function drainInputAudioBuffer({pace = true} = {}) {
  let remaining = audioFrameBufferedBytes;
  while (sessionId && remaining > 0) {
    const frame = new Uint8Array(INPUT_AUDIO_FRAME_BYTES);
    const take = Math.min(INPUT_AUDIO_FRAME_BYTES, remaining);
    readInputAudioBytes(frame, take);
    remaining -= take;
    queueAudio(frame);
    if (pace) await new Promise(resolve => window.setTimeout(resolve, INPUT_AUDIO_FRAME_MS));
  }
}

function stopSilentAudio() {
  stopInputAudioFramePump();
}

function updateMicUi() {
  els.recordBtn.classList.toggle("mic-muted", micMuted);
  els.recordBtn.classList.toggle("mic-on", !micMuted);
  els.recordBtn.setAttribute("aria-label", micMuted ? "麦克风已关，点击打开" : "关闭麦克风");
  els.recordBtn.setAttribute("title", micMuted ? "麦克风已关，点击打开" : "关闭麦克风");
  els.recordHint.textContent = "";
}

function currentOutputAudioConfig() {
  return {
    voice: els.voice.value.trim(),
    model: FIXED_MODEL,
    output_format: DEFAULT_OUTPUT_FORMAT,
    speed: clampNumber(els.speed.value, -50, 100, 0),
    loudness: clampNumber(els.loudness.value, -50, 100, 0),
  };
}

function fallbackUuid() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function generateDialogId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return fallbackUuid();
}

function setDialogId(value) {
  els.dialogId.value = String(value || "").trim();
  storage.set(DIALOG_ID_STORAGE_KEY, els.dialogId.value);
  els.dialogId.dispatchEvent(new Event("input", {bubbles: true}));
  els.dialogId.dispatchEvent(new Event("change", {bubbles: true}));
}

function currentDialogId() {
  const value = els.dialogId.value.trim();
  if (/\s/.test(value)) throw new Error("Dialog ID 不能包含空白字符");
  return value;
}

// 提示词框被清空时也要有提示词 —— 空的人设等于把小满的人设拆了。
function currentInstructions() {
  const text = String(els.instructions.value || "").trim();
  return text || DEFAULT_INSTRUCTIONS;
}

function currentRuntimeConfig() {
  return {
    ...currentOutputAudioConfig(),
    ...currentToolsConfig(),
    enable_music: els.enableMusic.checked && !isMusicForcedOffVoice(),
    instructions: currentInstructions(),
    location: currentLocationConfig(),
  };
}

function currentCreateConfig() {
  const volcWebsearchApiKey = requireWebSearchApiKey();
  return {
    ...currentRuntimeConfig(),
    dialog_id: currentDialogId(),
    enable_websearch: els.enableWebSearch.checked,
    volc_websearch_type: els.webSearchType.value,
    volc_websearch_api_key: volcWebsearchApiKey,
    enable_music: els.enableMusic.checked && !isMusicForcedOffVoice(),
    enable_proactive_speak: els.enableProactiveSpeak.checked,
    location: currentLocationConfig(),
  };
}

function scheduleSessionUpdate() {
  if (!sessionId) return;
  window.clearTimeout(sessionUpdateTimer);
  sessionUpdateTimer = window.setTimeout(() => {
    let config;
    try {
      config = currentRuntimeConfig();
    } catch (err) {
      return;
    }
    const configKey = JSON.stringify(config);
    if (configKey === lastRuntimeConfigKey) return;
    lastRuntimeConfigKey = configKey;
    const toolNames = config.tools.map(tool => tool.name || (tool.function || {}).name).filter(Boolean).join(",");
    logEventLine("up", "session.update", `voice=${config.voice} speed=${config.speed} loudness=${config.loudness} tools=${config.tools.length}${toolNames ? ` names=${toolNames}` : ""} location=${config.location ? "on" : "off"}`);
    if (!sendVoice({type: "update", config, session_id: upstreamSessionId})) {
      addMessage("tool", "session.update failed: 语音连接未就绪");
    }
  }, 250);
}

["change", "input"].forEach(eventName => {
  els.voice.addEventListener(eventName, scheduleSessionUpdate);
  if (els.toolRoot) els.toolRoot.addEventListener(eventName, scheduleSessionUpdate);
  els.enableTools.addEventListener(eventName, scheduleSessionUpdate);
  els.enableMusic.addEventListener(eventName, scheduleSessionUpdate);
});
// 提示词只在失焦或按下回车后才下发 —— 每敲一个字就重发一遍配置太烧额度。
els.instructions.addEventListener("change", scheduleSessionUpdate);

[
  {input: els.speed, output: els.speedValue, reset: els.speedReset},
  {input: els.loudness, output: els.loudnessValue, reset: els.loudnessReset},
].forEach(({input, output, reset}) => {
  syncRangeValue(input, output);
  ["input", "change"].forEach(eventName => {
    input.addEventListener(eventName, () => {
      syncRangeValue(input, output);
      scheduleSessionUpdate();
    });
  });
  reset.addEventListener("click", () => {
    input.value = "0";
    syncRangeValue(input, output);
    scheduleSessionUpdate();
  });
});

function setConnected(ok, {keepCallPage = false} = {}) {
  els.status.textContent = ok ? "已连接" : "未连接";
  els.status.classList.toggle("ok", ok);
  els.status.classList.remove("error");
  els.connectBtn.disabled = ok;
  els.heroConnectBtn.disabled = ok;
  els.heroConnectBtn.classList.remove("is-starting");
  els.heroConnectText.textContent = ok ? "通话中" : "开始通话";
  setHeroState(ok ? "正在听..." : (keepCallPage ? "待机中 · 我在听" : "未连接"), ok ? "listening" : "");
  els.closeBtn.disabled = !ok;
  // 待机时麦克风还是开着的，按钮要能点（老人可能想彻底静音）
  els.recordBtn.disabled = !ok && !(keepCallPage && recording);
  els.forceCommitBtn.disabled = !ok;
  // 待机时挂断键 = 彻底结束这一页（麦克风也关掉），保持可用
  els.callCloseBtn.disabled = false;
  if (ok) {
    showCallPage();
    startCallTimer();
  } else {
    stopCallTimer();
    stopSilentAudio();
    micMuted = false;
    updateMicUi();
    if (keepCallPage && els.apiKey.value.trim()) {
      // 留在通话页待机，麦克风还开着，检测到人声就自动接回去。
      // 只有用户点挂断才会真的回主界面。
      showStandbyPage();
      restoreQaScroll();
    } else if (keepCallPage) {
      // 没填 Key 就没法唤醒重连 —— 回主页，别让人干等
      showHomePage();
    } else {
      showHomePage();
    }
  }
  if (!ok) {
    autoMicStarted = false;
    els.recordHint.textContent = keepCallPage ? "" : "连接后自动请求麦克风权限，全双工持续上行";
  }
}

function setConnecting() {
  els.status.textContent = "连接中";
  els.status.classList.remove("ok", "error");
  els.connectBtn.disabled = true;
  els.heroConnectBtn.disabled = true;
  els.heroConnectBtn.classList.remove("is-starting");
  els.heroConnectText.textContent = "连接中";
  setHeroState("连接中...", "connecting");
  showCallPage();
  updateCallDuration();
  els.closeBtn.disabled = false;
  els.callCloseBtn.disabled = false;
  els.recordBtn.disabled = true;
  els.forceCommitBtn.disabled = true;
}

function clearApiKeyError() {
  els.apiKey.classList.remove("invalid");
  els.apiKeyError.hidden = true;
  if (els.status.classList.contains("error")) {
    els.status.textContent = sessionId ? "已连接" : "未连接";
    els.status.classList.toggle("ok", Boolean(sessionId));
    els.status.classList.remove("error");
    setHeroState(sessionId ? "已连接" : "未连接", sessionId ? "ok" : "");
    els.heroConnectText.textContent = sessionId ? "通话中" : "开始通话";
  }
}

// 显示 key 的头尾，方便确认「到底发出去了哪个 key」，但不会把完整 key 打到屏幕上
function maskKey(value) {
  const v = String(value || "").trim();
  if (!v) return "(空)";
  if (v.length <= 10) return `${v.slice(0, 2)}…（${v.length} 位）`;
  return `${v.slice(0, 4)}…${v.slice(-4)}（${v.length} 位）`;
}

function requireApiKey() {
  if (els.apiKey.value.trim()) {
    clearApiKeyError();
    return true;
  }
  els.apiKey.classList.add("invalid");
  els.apiKeyError.hidden = false;
  els.status.textContent = "缺少 API Key";
  els.status.classList.remove("ok");
  els.status.classList.add("error");
  setHeroState("请先填写 API Key", "error");
  els.heroConnectText.textContent = "开始通话";
  els.apiKey.focus();
  addMessage("tool", "请先填写 API Key，再点击连接");
  showCallNotice("请先填写 API Key，再点击连接。", 6000);
  return false;
}

function errorText(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return normalizeErrorMessage(err);
  if (err.message) return normalizeErrorMessage(err.message);
  try {
    return normalizeErrorMessage(JSON.stringify(err));
  } catch {
    return String(err);
  }
}

function normalizeErrorMessage(message) {
  const text = String(message || "").trim();
  if (!text) return "未知错误";
  const bodyMark = text.includes("body:") ? "body:" : (text.includes("body=") ? "body=" : "");
  const bodyIndex = bodyMark ? text.indexOf(bodyMark) : -1;
  if (bodyIndex < 0) return text;
  const prefix = text.slice(0, bodyIndex).trim();
  const body = text.slice(bodyIndex + bodyMark.length).trim();
  try {
    const parsed = JSON.parse(body);
    const error = parsed && parsed.error ? parsed.error : parsed;
    const details = [
      error && error.message ? `原因: ${error.message}` : "",
      error && error.code ? `错误码: ${error.code}` : "",
      error && error.type ? `类型: ${error.type}` : "",
      prefix,
      `原始响应: ${body}`,
    ].filter(Boolean);
    return details.join("\n");
  } catch {
    return text;
  }
}

function showErrorToast(title, err, options = {}) {
  const message = errorText(err);
  els.errorToastTitle.textContent = title || "操作失败";
  els.errorToastMessage.textContent = message;
  errorToastEndCallOnClose = Boolean(options.endCallOnClose);
  els.errorToast.hidden = false;
  window.clearTimeout(errorToastTimer);
  const duration = Number.isFinite(options.duration) ? options.duration : 0;
  if (duration > 0) {
    errorToastTimer = window.setTimeout(() => {
      els.errorToast.hidden = true;
      errorToastEndCallOnClose = false;
    }, duration);
  }
}

// 通话页里的轻提示：不遮屏、不抢焦点，几秒后自己消失。
// 老人正在用这个页面，模态框会把他挡在门外。
let callNoticeTimer = null;
// 关掉待确认窗口（噪声放行、或者会话结束时）
function clearBargeInWindow() {
  if (bargeIn && bargeIn.timer) window.clearTimeout(bargeIn.timer);
  bargeIn = null;
}

// 本地「真人在说话」判定。
// 噪声底取最近一秒多里比较安静的那一截（20% 分位），这样：
//   · 房间里安静时，门槛压得很低，人一开口就能被听见；
//   · 电视、风扇、街上车声这种持续底噪，会把门槛抬起来挡住自己。
// 用分位而不是「跟着最高音量走」，是为了不让说话声把自己的门槛顶高。
function trackLiveSpeech(rms, frameMs) {
  liveRmsHistory.push(rms);
  if (liveRmsHistory.length > BARGE_IN_HISTORY) liveRmsHistory.shift();

  if (liveRmsHistory.length >= 12) {
    const sorted = liveRmsHistory.slice().sort((a, b) => a - b);
    const quiet = sorted[Math.floor(sorted.length * 0.2)];
    liveSpeechFloor += (quiet - liveSpeechFloor) * 0.2;
    if (liveSpeechFloor < 0.004) liveSpeechFloor = 0.004;
    if (liveSpeechFloor > 0.06) liveSpeechFloor = 0.06;
  }

  const threshold = Math.max(liveSpeechFloor * 2.5, 0.012);
  if (rms > threshold) {
    // 人声时长是累计的：说话中间停顿一下没关系，
    // 只要这一句话里的人声够长，就算「一直在说话」。
    liveVoiceMs += frameMs;
    liveSilenceMs = 0;
  } else {
    liveSilenceMs += frameMs;
    if (liveSilenceMs > BARGE_IN_SILENCE_MS) {
      // 安静够久了，这句话算说完了，重新计
      liveVoiceMs = 0;
      liveRmsHistory = [];
    }
  }
  // 只有上游已经报「检测到语音起点」（bargeIn 存在）时，
  // 本地这条线才允许确认打断 —— 孤立的噪声永远不会停掉 AI。
  if (bargeIn && liveVoiceMs >= BARGE_IN_SPEECH_MS) {
    confirmBargeIn();
  }
}

// 收到「可能有人在说话」：先开窗口，别急着打断 AI
function openBargeInWindow() {
  clearBargeInWindow();
  bargeIn = {chars: 0, text: "", timer: null};
  bargeIn.timer = window.setTimeout(() => {
    const text = bargeIn ? bargeIn.text : "";
    clearBargeInWindow();
    // 只转写出一两个字的，多半是噪声：不打断 AI，
    // 但把听到的字显示出来，别让老人以为自己说的话丢了。
    if (text) setQuestion(text);
  }, BARGE_IN_GRACE_MS);
}

// 够不够格打断 AI？
// 两个条件要同时成立：
//   1. 上游确实转写出了字（≥3 个字）—— 说明那边听到了像人话的东西；
//   2. 本地这边有「持续人声」证据（连续 ≥600ms 明显高于噪声底）——
//      环境的持续杂音（电视、风扇、街上车声）会被自适应噪声底压住，
//      凑不齐「持续人声」，所以只有真人一直说话才算数。
// 只有字数、没有持续人声的，一律放过 AI。
function shouldConfirmBargeIn(chars) {
  return chars >= BARGE_IN_MIN_CHARS && liveVoiceMs >= BARGE_IN_SPEECH_MS;
}

// 确认是真人说话 —— 这时才打断 AI
function confirmBargeIn() {
  if (!bargeIn) return;
  const text = bargeIn.text;
  clearBargeInWindow();
  if (pcmPlayer) pcmPlayer.stop().catch(() => {});
  pcmPlayer = null;
  // 这里只停本地播放，不给上游发 response.cancel。
  // 上游对「回答中途被打断」这件事很敏感，取消事件有可能把整条会话带崩
  // （实测过：上游连接会硬断 1006）。
  // 所以：本地不响了，上游让它把话说完 —— 宁可多等几秒，也别把电话弄断。
  if (aiSpeaking) {
    audioMuted = true;
    logEventLine("up", "local.interrupt", "真人持续说话，本地停止播报（不通知上游）");
  }
  resetTurnForSpeech();
  if (text) setQuestion(text);
}

function showCallNotice(text, ms = 5000) {
  if (!els.callNotice) return;
  els.callNotice.textContent = String(text || "").trim();
  els.callNotice.hidden = !text;
  window.clearTimeout(callNoticeTimer);
  if (text) {
    callNoticeTimer = window.setTimeout(() => {
      els.callNotice.hidden = true;
      els.callNotice.textContent = "";
    }, ms);
  }
}

function closeErrorToast() {
  window.clearTimeout(errorToastTimer);
  els.errorToast.hidden = true;
  const shouldEndCall = errorToastEndCallOnClose || Boolean(sessionId || socket);
  errorToastEndCallOnClose = false;
  if (shouldEndCall) endCallAfterErrorToast().catch(() => {});
}

async function endCallAfterErrorToast() {
  rememberQaScroll();
  await stopRecording({commit: false, hint: "通话已结束，实时收音已停止"}).catch(() => {});
  if (pcmPlayer) await pcmPlayer.stop().catch(() => {});
  requestVoiceClose();
  window.setTimeout(closeVoiceSocket, 200);
  sessionId = "";
  lastRuntimeConfigKey = "";
  keepCallPageOnDisconnect = false;
  // 错误弹窗关掉后仍留在这一页待机 —— 只有用户点「退出」才回主页
  if (hadLiveSession) {
    callPhase = "standby";
    setConnected(false, {keepCallPage: true});
    enterWakeListening();
  } else {
    callPhase = "idle";
    setConnected(false, {keepCallPage: false});
  }
}

// ---------------------------------------------------------------------------
// 语音代理连接：单条 WebSocket，替代原来的 REST + SSE
// ---------------------------------------------------------------------------

// 让小满主动开口。
// 火山引擎有专门的「打招呼」事件 speech_text_buffer.commit（原 S2S 协议叫 SayHello），
// 文本直接送去做 TTS，模型不用等老人先说话。
// 连接建立、待机唤醒之后都发一次。
function speakGreeting(text) {
  const value = String(text || "").trim();
  if (!value || !sessionId) return false;
  if (!sendVoice({type: "text", text: value})) return false;
  logEventLine("up", "speech_text_buffer.commit", value);
  return true;
}

function sendVoice(payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  try {
    if (typeof payload === "string" || payload instanceof ArrayBuffer || ArrayBuffer.isView(payload)) {
      socket.send(payload);
    } else {
      socket.send(JSON.stringify(payload));
    }
    return true;
  } catch (err) {
    addMessage("tool", `语音发送失败: ${err.message}`);
    return false;
  }
}

function requestVoiceClose() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  try {
    socket.send(JSON.stringify({type: "close"}));
    return true;
  } catch (err) {
    return false;
  }
}

function closeVoiceSocket() {
  if (!socket) return;
  try {
    socket.close();
  } catch (err) {
    // 忽略关闭异常
  }
  socket = null;
}

async function connectVoice(startPayload) {
  upstreamReady = false;
  if (!WORKER_BASE && /\.github\.io$/i.test(window.location.hostname)) {
    throw new Error("js/config.js 里的 window.CHONG_WORKER_BASE 还没填 Cloudflare Worker 地址，语音连不上。\n请改成 https://你的-worker.workers.dev 后重新发布网页。");
  }
  const url = voiceWsUrl();
  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  socket = ws;
  await new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      // 超时就把这次连接关掉，别留下半开的僵尸 socket
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      reject(new Error(`连接语音代理超时：${url}`));
    }, 15000);
    ws.addEventListener("open", () => {
      window.clearTimeout(timer);
      resolve();
    }, {once: true});
    ws.addEventListener("error", () => {
      window.clearTimeout(timer);
      reject(new Error(`无法连接语音代理：${url}\n请检查 js/config.js 里的 Worker 地址是否填写正确`));
    }, {once: true});
  });
  ws.addEventListener("message", evt => {
    // 自动重连时，旧连接迟到的消息不能影响新会话
    if (socket !== ws) return;
    let msg;
    try {
      msg = JSON.parse(evt.data);
    } catch (err) {
      return;
    }
    handleVoiceMessage(msg);
  });
  ws.addEventListener("close", () => {
    if (socket !== ws) return;
    socket = null;
    handleVoiceClose();
  });
  // 配置必须放在 config 里 —— Worker 是按 msg.config 取的。
  // 以前是平铺在顶层，Worker 拿到的是空对象：人设没传、session.id 没传、
  // 音色语速也全是默认值。
  const {api_key, app_id, ...rest} = startPayload;
  ws.send(
    JSON.stringify({
      type: "start",
      api_key,
      app_id,
      config: startPayload.config || rest,
    }),
  );
}

// 连接断了以后自动接回来。
// 老人不该为「网络抖一下」重新说一遍 —— 能续上就续（带 session.id 续上下文），
// 连着三次都接不上，再退回待机等他开口。
let autoReconnectAttempts = 0;

async function autoReconnectAfterDrop() {
  autoReconnectAttempts += 1;
  if (autoReconnectAttempts > 3) {
    // 试了三次还接不上：留在通话页待机，麦克风继续开着，
    // 他再说一句就自动接上（上下文也还在）。
    callPhase = "standby";
    setConnected(false, {keepCallPage: true});
    if (hadLiveSession) enterWakeListening();
    return;
  }
  const delay = Math.min(5000, 800 * autoReconnectAttempts);
  addMessage("tool", `连接中断，正在自动接回（第 ${autoReconnectAttempts} 次）…`);
  showCallNotice("刚才信号不好，我正在接回来…", 5000);
  await new Promise(resolve => window.setTimeout(resolve, delay));
  try {
    await startVoiceSession({resume: true});
    autoReconnectAttempts = 0;
    showCallNotice("接回来了，您接着说。", 5000);
  } catch (err) {
    addMessage(`tool`, `自动接回失败：${err && err.message ? err.message : err}`);
    await autoReconnectAfterDrop();
  }
}

function handleVoiceMessage(msg) {
  logInboundEvent(msg);
  if (msg.type === "local.connected" && !autoMicStarted) {
    autoMicStarted = true;
    hadLiveSession = true;
    // 连上了就是「通话中」，不管这次是首次接通还是待机唤醒
    callPhase = "live";
    exitWakeListening();
    sessionId = String(msg.session_id || "live");
    try {
      lastRuntimeConfigKey = JSON.stringify(currentRuntimeConfig());
    } catch (err) {
      lastRuntimeConfigKey = "";
    }
    currentLogid = "";
    currentTurn = null;
    lastTurn = null;
    setConnected(true);
    // 唤醒用的那句话先补到新会话头上，模型才知道老人刚才说了什么
    prependWakeAudio();
    // 待机唤醒重连时，录音机还开着，startRecording 会直接返回，
    // 所以上行节拍器得在这儿重新拉起来，不然麦克风有声音但发不上去。
    startInputAudioFramePump();
    armAudioWatchdog();
    startRecording().catch(err => {
      recording = false;
      micMuted = true;
      clearInputAudioBuffer();
      startInputAudioFramePump();
      updateMicUi();
      els.recordHint.textContent = "麦克风启动失败，客户端将继续每 20ms 发送静音帧";
      setHeroState("麦克风已关", "ok");
      const message = microphoneErrorMessage(err);
      addMessage("tool", `${message}\n客户端将继续每 20ms 发送静音帧保持上行。`);
      showErrorToast("麦克风启动失败", message);
    });
  }
  if (msg.type === "local.session_create") {
    addJsonDetailsMessage("session.create", msg.event || {});
  }
  if (msg.type === "local.session_extension") {
    addJsonDetailsMessage("session.create", {type: "session.create", extension: msg.extension || {}});
  }
  if (msg.type === "local.update_diff") {
    addMessage("tool", `session.update diff:\n${JSON.stringify(msg.diff, null, 2)}`);
  }
  if (msg.type === "upstream.event") handleUpstream(msg);
  if (msg.type === "upstream.event" && (msg.event || {}).type === "session.closed") {
    addMessage("tool", "session.closed ack received");
  }
  if (msg.type === "upstream.event" && (msg.event || {}).type === "session.updated") {
    addMessage("tool", "session.updated ack received");
  }
  if (msg.type === "local.tool_result") {
    appendToolResult(msg);
  }
  if (msg.type === "local.warning") addMessage("tool", `warning: ${msg.message}`);
  if (msg.type === "local.error") {
    const isReconnecting = callPhase === "reconnecting";
    // 正在自动接回的时候别关麦克风 —— 关了重连回来也是哑的
    if (!isReconnecting) {
      stopRecording({commit: false, hint: "连接已断开，实时收音已停止"}).catch(() => {});
    }
    if (pcmPlayer) pcmPlayer.stop().catch(() => {});
    closeVoiceSocket();
    sessionId = "";
    lastRuntimeConfigKey = "";
    keepCallPageOnDisconnect = false;
    // 建连就失败（Key 不对之类）——这种不能进唤醒模式，
    // 否则会一直重连重试，白烧额度。
    const wasStandby = callPhase === "standby";
    if (!isReconnecting) {
      hadLiveSession = false;
      exitWakeListening();
    }
    if (isReconnecting) {
      // 正在自动接回，别把人踢回主页，继续重试
      addMessage("tool", "自动接回过程中上游报错，继续重试…");
    } else if (wasStandby) {
      // 待机唤醒时重连失败 —— 这不算「通话结束」，继续留在这一页等下一声
      callPhase = "standby";
      setConnected(false, {keepCallPage: true});
      window.setTimeout(() => {
        if (!sessionId && callPhase === "standby") enterWakeListening();
      }, 1200);
    } else {
      // 从来没建立过会话 —— 没东西可续，回主界面
      callPhase = "idle";
      setConnected(false, {keepCallPage: false});
    }
    const message = [
      `local error: ${msg.message}`,
      msg.status ? `status: ${msg.status}` : "",
      msg.logid ? `logid: ${msg.logid}` : "",
      msg.body ? `body: ${msg.body}` : "",
    ].filter(Boolean).join("\n");
    addMessage("tool", message);
    // 不用常驻模态框 —— 会把整个页面盖住，老人连按钮都点不到。
    showCallNotice("通话没能建立，请检查 API Key 后重试。", 9000);
  }
  if (msg.type === "local.reconnected") {
    // 上游连接掉过，Worker 已经自己接回去了，对话上下文也续上了。
    // 这里特意不停正在播的音频：那句话已经完整生成了，
    // 正在放的时候被掐掉，老人听到的就是「最后一句断了」。
    // 让它放完，下一轮回答开始时会自动换成新的播放器。
    aiSpeaking = false;
    clearBargeInWindow();
    addMessage("tool", "上游连接中断，已自动接回（对话上下文已续上）");
    showCallNotice("刚才信号不好，我已经接上了，您接着说。", 6000);
  }
  if (msg.type === "local.closed") {
    clearBargeInWindow();
    aiSpeaking = false;
    audioMuted = false;
    if (pcmPlayer) pcmPlayer.stop().catch(() => {});
    sessionId = "";
    lastRuntimeConfigKey = "";
    const endedByUser = userEndedCall;
    userEndedCall = false;
    if (endedByUser) {
      // 用户自己挂断的 —— 回主页，不进待机
      callPhase = "idle";
      hadLiveSession = false;
      setConnected(false, {keepCallPage: false});
    } else {
      // 上游/代理连接断了 —— 先自己接回来（带上下文），
      // 别急着让老人重新说一遍；接不上了再退回待机。
      setConnected(false, {keepCallPage: true});
      if (hadLiveSession) {
        callPhase = "reconnecting";
        autoReconnectAfterDrop().catch(err => {
          addMessage("tool", `自动接回出错：${err && err.message ? err.message : err}`);
        });
      }
    }
    keepCallPageOnDisconnect = false;
    // 上游自己断的（不是我们主动挂断），得告诉用户为什么，别让人一头雾水。
    // 提示只停 6 秒 —— 老人还得继续用页面，不能被弹窗挡住。
    if (msg.reason === "upstream" && msg.message) {
      addMessage("tool", msg.message);
      showCallNotice("通话中断了，我还在，您说话我就接着聊。", 7000);
    }
  }
}

function handleVoiceClose() {
  upstreamReady = false;
  clearBargeInWindow();
  aiSpeaking = false;
  audioMuted = false;
  if (!sessionId) {
    // 连接已经是空的了，但「用户主动结束」的标记要清掉，
    // 否则会污染下一次会话。
    userEndedCall = false;
    return;
  }
  if (pcmPlayer) pcmPlayer.stop().catch(() => {});
  addMessage("tool", "语音连接已断开");
  // 不能用 endCallOnClose：那会把麦克风一起关掉，待机唤醒就废了。
  showCallNotice("连接断开了，我还在，您说话我就接着聊。", 7000);
  sessionId = "";
  lastRuntimeConfigKey = "";
  const endedByUser = userEndedCall;
  userEndedCall = false;
  keepCallPageOnDisconnect = false;
  if (endedByUser) {
    callPhase = "idle";
    hadLiveSession = false;
    setConnected(false, {keepCallPage: false});
  } else {
    // 同样留在通话页，麦克风留着等他再说话
    setConnected(false, {keepCallPage: true});
    if (hadLiveSession) {
      callPhase = "standby";
      enterWakeListening();
    }
  }
}

async function postJSON(url, payload, eventMeta = null) {
  if (eventMeta) logEventLine("up", eventMeta.name, eventMeta.detail || "");
  const resp = await fetch(apiPath(url), {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload),
  });
  const data = await resp.json();
  if (!resp.ok || data.ok === false) throw new Error(data.error || resp.statusText);
  return data;
}

function addMessage(role, text) {
  const div = document.createElement("div");
  div.className = `bubble ${role}`;
  div.textContent = text;
  els.messages.appendChild(div);
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
  return div;
}

function currentQaSearchQuery() {
  return (els.qaSearchInput.value || "").trim();
}

function clearQaSearchHighlights(root) {
  root.querySelectorAll("mark.qa-search-mark").forEach(mark => {
    mark.replaceWith(document.createTextNode(mark.textContent));
  });
  root.normalize();
}

function countTextMatches(text, query) {
  if (!query) return 0;
  const source = String(text || "").toLowerCase();
  const target = query.toLowerCase();
  let count = 0;
  let index = 0;
  while (target && (index = source.indexOf(target, index)) !== -1) {
    count += 1;
    index += target.length;
  }
  return count;
}

function highlightQaText(root, query) {
  if (!query) return 0;
  const target = query.toLowerCase();
  const nodes = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if ((node.parentElement || {}).closest("mark.qa-search-mark")) return NodeFilter.FILTER_REJECT;
      return node.nodeValue.toLowerCase().includes(target) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  while (walker.nextNode()) nodes.push(walker.currentNode);

  let count = 0;
  nodes.forEach(node => {
    const text = node.nodeValue;
    const lower = text.toLowerCase();
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    let index = lower.indexOf(target);
    while (index !== -1) {
      if (index > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, index)));
      const mark = document.createElement("mark");
      mark.className = "qa-search-mark";
      mark.textContent = text.slice(index, index + query.length);
      fragment.appendChild(mark);
      count += 1;
      cursor = index + query.length;
      index = lower.indexOf(target, cursor);
    }
    if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
    node.replaceWith(fragment);
  });
  return count;
}

function scrollQaItemIntoView(item) {
  if (!item) return;
  const messageRect = els.messages.getBoundingClientRect();
  const itemRect = item.getBoundingClientRect();
  els.messages.scrollTop = Math.max(0, els.messages.scrollTop + itemRect.top - messageRect.top - 10);
}

function scrollMessagesAfterQaUpdate() {
  if (currentQaSearchQuery()) return;
  els.messages.scrollTop = els.messages.scrollHeight;
}

function applyQaSearch({scrollToFirst = false} = {}) {
  const query = currentQaSearchQuery();
  let matchedItems = 0;
  let matchCount = 0;
  let firstMatch = null;

  Array.from(els.messages.children).forEach(item => {
    clearQaSearchHighlights(item);
    const count = countTextMatches(item.textContent, query);
    const matched = !query || count > 0;
    item.hidden = !matched;
    item.classList.toggle("qa-search-hit", Boolean(query && matched));
    if (query && matched) {
      matchedItems += 1;
      matchCount += highlightQaText(item, query);
      if (!firstMatch) firstMatch = item;
    }
  });

  els.messages.classList.toggle("qa-searching", Boolean(query));
  els.messages.classList.toggle("qa-search-no-match", Boolean(query && matchedItems === 0));
  if (els.qaSearchStatus) {
    els.qaSearchStatus.textContent = query
      ? (matchedItems ? `${matchedItems} 条 / ${matchCount} 处` : "无匹配")
      : "";
  }
  if (scrollToFirst) scrollQaItemIntoView(firstMatch);
  return {query, matchedItems, matchCount, firstMatch};
}

function extractEventText(event) {
  return event.text || event.delta || event.transcript || event.content || "";
}

function extractLogid(payload) {
  if (!payload) return "";
  return payload.logid || payload.log_id || payload["X-Tt-Logid"] || payload["x-tt-logid"] || "";
}

function updateCurrentLogid(payload) {
  const logid = extractLogid(payload);
  if (!logid) return;
  currentLogid = logid;
  if (currentTurn && currentTurn.logidEl) {
    currentTurn.logidEl.textContent = `logid: ${currentLogid}`;
  }
}

function ensureTurn() {
  showCallPage();
  if (currentTurn && !currentTurn.done) return currentTurn;
  const card = document.createElement("div");
  card.className = "qa-card";
  card.innerHTML = [
    `<div class="qa-meta">logid: ${currentLogid || "等待中"}</div>`,
    '<div class="qa-row">',
    '<div class="qa-label">Q</div>',
    '<div class="qa-text question">正在听...</div>',
    '</div>',
    '<div class="qa-row">',
    '<div class="qa-label">A</div>',
    '<div class="qa-text answer">等待提问...</div>',
    '</div>',
  ].join("");
  els.messages.appendChild(card);
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
  currentTurn = {
    card,
    logidEl: card.querySelector(".qa-meta"),
    questionEl: card.querySelector(".question"),
    answerEl: card.querySelector(".answer"),
    question: "",
    answer: "",
    done: false,
  };
  lastTurn = currentTurn;
  return currentTurn;
}

function resetTurnForSpeech() {
  if (currentTurn && currentTurn.question && !currentTurn.answer) {
    currentTurn.done = false;
    return;
  }
  if (!currentTurn || currentTurn.question || currentTurn.answer) {
    currentTurn = null;
  }
  const turn = ensureTurn();
  turn.question = "";
  turn.answer = "";
  turn.done = false;
  turn.questionEl.textContent = "正在听...";
  turn.answerEl.textContent = "等待提问...";
  setHeroState("正在听...", "listening");
}

function formatJsonBlock(value) {
  const displayValue = reorderJsonForDisplay(value);
  if (typeof displayValue === "string") return displayValue;
  return JSON.stringify(displayValue, null, 2);
}

function reorderJsonForDisplay(value) {
  if (typeof value === "string") {
    try {
      return reorderJsonForDisplay(JSON.parse(value));
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map(item => reorderJsonForDisplay(item));
  if (!value || typeof value !== "object") return value;

  let keys = Object.keys(value);
  if (keys.includes("id") && keys.includes("model")) {
    keys = keys.filter(key => key !== "id");
    keys.splice(keys.indexOf("model"), 0, "id");
  }

  return keys.reduce((ordered, key) => {
    ordered[key] = reorderJsonForDisplay(value[key]);
    return ordered;
  }, {});
}

function addJsonDetailsMessage(title, value) {
  const div = document.createElement("div");
  div.className = "bubble tool json-bubble";

  const details = document.createElement("details");
  details.className = "json-details";

  const summary = document.createElement("summary");
  summary.textContent = `${title} · 查看 JSON`;

  const pre = document.createElement("pre");
  pre.textContent = formatJsonBlock(value);

  details.append(summary, pre);
  div.appendChild(details);
  els.messages.appendChild(div);
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
  return div;
}

function appendToolResult(msg) {
  if (!currentTurn) {
    addMessage("tool", `FC ${msg.name}\nargs: ${msg.arguments}\nresult: ${JSON.stringify(msg.result, null, 2)}`);
    return;
  }
  const details = document.createElement("details");
  details.className = "qa-tool";

  const summary = document.createElement("summary");
  summary.textContent = `FC ${msg.name || "tool"} · 查看 JSON`;

  const pre = document.createElement("pre");
  pre.textContent = [
    "args:",
    formatJsonBlock(msg.arguments),
    "",
    "result:",
    formatJsonBlock(msg.result),
  ].join("\n");

  details.append(summary, pre);
  currentTurn.card.appendChild(details);
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
}

function firstUsageObject(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 5) return null;
  if (value.usage && typeof value.usage === "object") return value.usage;
  for (const child of Object.values(value)) {
    const usage = firstUsageObject(child, depth + 1);
    if (usage) return usage;
  }
  return null;
}

function flattenUsage(value, prefix = "", rows = []) {
  if (!value || typeof value !== "object") return rows;
  Object.entries(value).forEach(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object" && !Array.isArray(child)) {
      flattenUsage(child, path, rows);
    } else if (child !== undefined && child !== null && child !== "") {
      rows.push([path, child]);
    }
  });
  return rows;
}

function responseDoneUsageSummary(event) {
  const usage = firstUsageObject(event);
  if (!usage) return "";
  const rows = flattenUsage(usage);
  const preferred = ["total_tokens", "input_tokens", "output_tokens", "text_tokens", "audio_tokens"];
  const selected = [];
  preferred.forEach(name => {
    const row = rows.find(([path]) => path === name || path.endsWith(`.${name}`));
    if (row && !selected.some(([path]) => path === row[0])) selected.push(row);
  });
  rows.forEach(row => {
    if (selected.length < 6 && !selected.some(([path]) => path === row[0])) selected.push(row);
  });
  return selected.slice(0, 6).map(([path, value]) => `${path}=${value}`).join(" ");
}

function appendResponseDoneDetails(event) {
  const turn = currentTurn || lastTurn;
  if (!turn || !turn.card) {
    addJsonDetailsMessage("response.done", event);
    return;
  }
  const details = document.createElement("details");
  details.className = "qa-tool";

  const summary = document.createElement("summary");
  const usageSummary = responseDoneUsageSummary(event);
  summary.textContent = `response.done${usageSummary ? ` · ${usageSummary}` : ""} · 查看 JSON`;

  const pre = document.createElement("pre");
  pre.textContent = formatJsonBlock(event);

  details.append(summary, pre);
  turn.card.appendChild(details);
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
}

function setQuestion(text) {
  const turn = ensureTurn();
  if (text) turn.question = text;
  turn.questionEl.textContent = turn.question || "未获取到识别文本";
  updateSubtitles();
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
}

// 正式使用模式下的字幕：老人说的在上，小满说的在下
function updateSubtitles() {
  if (!els.subtitleUser || !els.subtitleBot) return;
  const turn = currentTurn || lastTurn;
  const userText = turn && turn.question ? String(turn.question).trim() : "";
  const botText = turn && turn.answer ? String(turn.answer).trim() : "";
  els.subtitleUser.textContent = userText;
  els.subtitleUser.hidden = !userText;
  els.subtitleBot.textContent = botText;
}

// 打招呼这类不经过模型回合的语音，直接把字幕打上去
function setSubtitleBot(text) {
  if (!els.subtitleBot) return;
  els.subtitleBot.textContent = String(text || "").trim();
}

function setThinking() {
  const turn = ensureTurn();
  turn.answerEl.textContent = "正在思考...";
  setHeroState("正在思考...", "thinking");
}

function appendAnswer(text) {
  if (!text) return;
  const turn = ensureTurn();
  turn.answer += text;
  turn.answerEl.textContent = turn.answer;
  setHeroState("正在回复...", "ok");
  updateSubtitles();
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
}

function finishAnswer(text) {
  const turn = ensureTurn();
  if (text) turn.answer = text;
  turn.answerEl.textContent = turn.answer || "未获取到回复文本";
  turn.done = true;
  lastTurn = turn;
  currentTurn = null;
  setHeroState(recording && !micMuted ? "正在听..." : "已连接", sessionId ? (recording && !micMuted ? "listening" : "ok") : "");
  updateSubtitles();
  applyQaSearch();
  scrollMessagesAfterQaUpdate();
}

function formatClock(ts = Date.now()) {
  const date = new Date(ts);
  return date.toLocaleTimeString("zh-CN", {hour12: false}) + `.${String(date.getMilliseconds()).padStart(3, "0")}`;
}

function summarizePayload(payload) {
  if (!payload) return "";
  const parts = [];
  if (payload.event_id) parts.push(`event_id=${payload.event_id}`);
  if (payload.session_id) parts.push(`session=${String(payload.session_id).slice(0, 8)}`);
  if (payload.logid) parts.push(`logid=${payload.logid}`);
  if (payload.status) parts.push(`status=${payload.status}`);
  const text = extractEventText(payload);
  if (text) parts.push(`text=${JSON.stringify(text.length > 80 ? text.slice(0, 80) + "..." : text)}`);
  if (payload.audio) parts.push(`audio_b64=${payload.audio.length}`);
  if (payload.items) parts.push(`items=${Array.isArray(payload.items) ? payload.items.length : 1}`);
  if (payload.name) parts.push(`name=${payload.name}`);
  if (payload.message) parts.push(`message=${JSON.stringify(payload.message)}`);
  return parts.join(" ");
}

function summarizeResponseTextDone(event) {
  const parts = [];
  if (event.event_id) parts.push(`event_id=${event.event_id}`);
  if (event.logid) parts.push(`logid=${event.logid}`);
  const text = extractEventText(event);
  if (text) {
    parts.push(`text_chars=${text.length}`);
    parts.push(`preview=${JSON.stringify(text.length > 60 ? text.slice(0, 60) + "..." : text)}`);
  }
  return parts.join(" ");
}

function logEventLine(direction, name, detail = "") {
  const arrow = direction === "up" ? "↑" : direction === "down" ? "↓" : "•";
  eventLines.push(`${formatClock()} ${arrow} ${name}${detail ? `  ${detail}` : ""}`);
  if (eventLines.length > 300) eventLines = eventLines.slice(-300);
  els.events.textContent = eventLines.join("\n");
  els.events.scrollTop = els.events.scrollHeight;
}

function logResponseTextDelta(event) {
  const text = extractEventText(event);
  responseTextDeltaCount += 1;
  responseTextDeltaChars += text.length;

  const now = Date.now();
  if (now - lastResponseTextEventAt < RESPONSE_TEXT_LOG_INTERVAL_MS) return;

  logEventLine("down", event.type || "response.output_text.delta", `chunk_nums=${responseTextDeltaCount} text_chars=${responseTextDeltaChars}`);
  responseTextDeltaCount = 0;
  responseTextDeltaChars = 0;
  lastResponseTextEventAt = now;
}

function flushResponseTextDelta() {
  if (responseTextDeltaCount <= 0) return;
  logEventLine("down", "response.output_text.delta", `chunk_nums=${responseTextDeltaCount} text_chars=${responseTextDeltaChars}`);
  responseTextDeltaCount = 0;
  responseTextDeltaChars = 0;
}

function resetResponseAudioDelta() {
  responseAudioDeltaCount = 0;
  responseAudioDeltaBytes = 0;
  lastResponseAudioEventAt = Date.now();
}

function logResponseAudioDelta(event) {
  const audio = event.audio || event.delta || "";
  responseAudioDeltaCount += 1;
  responseAudioDeltaBytes += audio.length;

  const now = Date.now();
  if (now - lastResponseAudioEventAt < RESPONSE_AUDIO_LOG_INTERVAL_MS) return;

  logEventLine("down", event.type || "response.output_audio.delta", `chunk_nums=${responseAudioDeltaCount} audio_b64=${responseAudioDeltaBytes}`);
  responseAudioDeltaCount = 0;
  responseAudioDeltaBytes = 0;
  lastResponseAudioEventAt = now;
}

function flushResponseAudioDelta() {
  if (responseAudioDeltaCount <= 0) return;
  logEventLine("down", "response.output_audio.delta", `chunk_nums=${responseAudioDeltaCount} audio_b64=${responseAudioDeltaBytes}`);
  responseAudioDeltaCount = 0;
  responseAudioDeltaBytes = 0;
}

function logInboundEvent(msg) {
  if (msg.type === "local.outgoing") {
    const event = msg.event || {};
    logEventLine("up", event.type || "local.outgoing", JSON.stringify(event));
    return;
  }
  if (msg.type === "upstream.event") {
    const event = msg.event || {};
    updateCurrentLogid(event);
    if (event.type === "response.output_text.delta") {
      logResponseTextDelta(event);
      return;
    }
    if (event.type === "response.output_text.done") {
      flushResponseTextDelta();
      logEventLine("down", event.type, summarizeResponseTextDone(event));
      return;
    }
    if (event.type === "response.output_audio.started") {
      resetResponseAudioDelta();
      logEventLine("down", event.type, summarizePayload(event));
      return;
    }
    if (event.type === "response.output_audio.delta") {
      logResponseAudioDelta(event);
      return;
    }
    if (event.type === "response.output_audio.done") {
      flushResponseAudioDelta();
      lastResponseAudioEventAt = 0;
      logEventLine("down", event.type, summarizePayload(event));
      return;
    }
    logEventLine("down", event.type || "upstream.event", summarizePayload(event));
    return;
  }
  updateCurrentLogid(msg);
  logEventLine("local", msg.type || "local.event", summarizePayload(msg));
}

function parseToolsJson() {
  if (!els.enableTools.checked) return [];
  const parsed = validateToolsJson();
  return parsed;
}

function currentToolsConfig() {
  const tools = parseToolsJson();
  return {
    enable_tools: els.enableTools.checked,
    tool_root: currentToolRoot(),
    tools,
  };
}

function currentToolRoot() {
  return els.toolRoot ? els.toolRoot.value.trim() : "";
}

async function trainCloneVoice() {
  if (!requireApiKey()) return;
  const form = currentCloneForm();
  if (cloneRecording) throw new Error("请先停止录音，再开始训练");

  const oldText = els.trainCloneBtn.textContent;
  els.trainCloneBtn.disabled = true;
  els.trainCloneBtn.textContent = "训练中";
  setCloneStatus("训练中");
  try {
    const audioPayload = await currentCloneAudioPayload();
    const data = await postJSON("/api/voice_clone/train", {
      api_key: els.apiKey.value.trim(),
      app_id: els.appId.value.trim(),
      voice_id: form.id,
      language: 0,
      text: els.clonePromptText.value.trim(),
      demo_text: els.cloneDemoText.value.trim(),
      enable_audio_denoise: els.cloneDenoise.checked,
      disable_volume_normalization: els.cloneKeepVolume.checked,
      include_empty_denoise_model_id: true,
      audio: audioPayload.audio,
    }, {name: "voice_clone.train", detail: `voice=${form.id} source=${audioPayload.source} format=${audioPayload.format} bytes=${audioPayload.bytes}`});
    const cached = upsertCloneVoice(cloneVoiceFromApi(data.voice, form, "train"));
    addJsonDetailsMessage("voice_clone.train", {
      voice: cached,
      logid: data.logid,
      request_id: data.request_id,
      response: data.response,
    });
    if (data.used_insecure_tls) addMessage("tool", "warning: Python TLS trust store rejected the voice clone certificate; demo continued with certificate verification disabled.");
    setCloneStatus(`已保存 ${cached.id}`, "ready");
  } finally {
    els.trainCloneBtn.disabled = false;
    els.trainCloneBtn.textContent = oldText;
  }
}

function importCloneVoice() {
  const form = currentCloneForm();
  const cached = upsertCloneVoice({
    id: form.id,
    label: form.id,
    mode: "speaker",
    status: null,
    language: 0,
    source: "manual",
  });
  addMessage("tool", `已保存声音复刻音色到浏览器缓存：${cached.id}`);
}

async function queryCloneVoiceStatus(target = null) {
  if (!requireApiKey()) return;
  const form = target || currentCloneForm();
  const oldText = els.queryCloneBtn.textContent;
  els.queryCloneBtn.disabled = true;
  els.queryCloneBtn.textContent = "查询中";
  setCloneStatus("查询中");
  try {
    const data = await postJSON("/api/voice_clone/status", {
      api_key: els.apiKey.value.trim(),
      app_id: els.appId.value.trim(),
      voice_id: form.id,
    }, {name: "voice_clone.status", detail: `voice=${form.id}`});
    const cached = upsertCloneVoice(cloneVoiceFromApi(data.voice, form, "status"), {select: false});
    addJsonDetailsMessage("voice_clone.status", {
      voice: cached,
      logid: data.logid,
      request_id: data.request_id,
      response: data.response,
    });
    if (data.used_insecure_tls) addMessage("tool", "warning: Python TLS trust store rejected the voice clone certificate; demo continued with certificate verification disabled.");
    setCloneStatus(`${cached.id} · ${cloneStatusText(cached.status, cached.statusName)}`, "ready");
  } finally {
    els.queryCloneBtn.disabled = false;
    els.queryCloneBtn.textContent = oldText;
  }
}

function microphoneErrorMessage(err) {
  const raw = err && (err.name || err.message) ? `${err.name || ""} ${err.message || ""}`.trim() : String(err);
  if (/NotAllowed|Permission|denied/i.test(raw)) {
    return [
      "麦克风权限被拒绝。",
      "请在浏览器地址栏/站点设置里允许 http://127.0.0.1:8765 使用麦克风。",
      "如果仍失败，请到 macOS 系统设置 > 隐私与安全性 > 麦克风，允许当前浏览器使用麦克风，然后刷新页面重新连接。",
    ].join("\n");
  }
  if (/NotFound|DevicesNotFound/i.test(raw)) {
    return "没有检测到可用麦克风，请确认系统输入设备可用。";
  }
  return `record failed: ${err.message || raw}`;
}

function bytesToBase64(bytes) {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function downsampleToPcm16(input, inputRate, targetRate = 16000) {
  const ratio = inputRate / targetRate;
  const length = Math.floor(input.length / ratio);
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j];
    const sample = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return new Uint8Array(out.buffer);
}

function queueAudio(bytes) {
  if (!sessionId || !bytes.length) return;
  audioAppendTotal += 1;
  audioAppendCount += 1;
  audioAppendBytes += bytes.length;
  const now = Date.now();
  const shouldLog = now - lastAudioEventAt > 1000;
  if (shouldLog) {
    logEventLine("up", "input_audio_buffer.append", `chunk_nums=${audioAppendCount} pcm_bytes=${audioAppendBytes}`);
    lastAudioEventAt = now;
    audioAppendCount = 0;
    audioAppendBytes = 0;
  }
  // 二进制帧 = 一包 PCM 音频，WebSocket 天然保序，不需要再排队
  if (!sendVoice(bytes)) {
    addMessage("tool", "audio send failed: 语音连接未就绪");
  }
}

function flushAudioAppendEvent() {
  if (audioAppendCount <= 0) return;
  logEventLine("up", "input_audio_buffer.append", `chunk_nums=${audioAppendCount} pcm_bytes=${audioAppendBytes}`);
  audioAppendCount = 0;
  audioAppendBytes = 0;
}

async function forceCommitAudio(detail = "强制判停") {
  if (!sessionId) return;
  const shouldRestartPump = Boolean(audioFrameTimer && recording);
  stopInputAudioFramePump({clearBuffer: false});
  await drainInputAudioBuffer();
  flushAudioAppendEvent();
  logEventLine("up", "input_audio_buffer.commit", detail);
  if (!sendVoice({type: "commit"})) {
    addMessage("tool", "commit failed: 语音连接未就绪");
  }
  if (shouldRestartPump && sessionId) startInputAudioFramePump();
}

async function startRecording() {
  if (recording || !sessionId) return;
  clearInputAudioBuffer();
  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  recorderContext = new AudioContext();
  recorderSource = recorderContext.createMediaStreamSource(mediaStream);
  recorderNode = recorderContext.createScriptProcessor(RECORDER_BUFFER_SIZE, 1, 1);
  recorderNode.onaudioprocess = event => {
    if (!recording) return;
    if (micMuted) return;
    const input = event.inputBuffer.getChannelData(0);
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < input.length; i += 1) {
      const v = input[i];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sum += v * v;
    }
    els.meterFill.style.width = `${Math.min(100, Math.round(peak * 140))}%`;
    const rms = Math.sqrt(sum / Math.max(1, input.length));

    // 等待唤醒时只做本地检测，音频先留在本地（唤醒后补发），不往上行缓冲攒
    if (wakeListening) {
      pushWakeAudio(downsampleToPcm16(input, recorderContext.sampleRate));
      if (detectWakeSpeech(rms)) {
        trimWakeAudio(WAKE_TRIM_BYTES);
        resumeAfterWake().catch(() => {});
      }
      return;
    }

    // 打断判定用的本地人声检测：跟着麦克风音量走，和上行音频互不影响。
    const frameMs = (RECORDER_BUFFER_SIZE / Math.max(1, recorderContext.sampleRate)) * 1000;
    trackLiveSpeech(rms, frameMs);

    appendInputAudio(downsampleToPcm16(input, recorderContext.sampleRate));
  };
  recorderSource.connect(recorderNode);
  recorderNode.connect(recorderContext.destination);
  recording = true;
  startInputAudioFramePump();
  updateMicUi();
  showCallPage();
  setHeroState(micMuted ? "麦克风已关" : "正在听...", micMuted ? "ok" : "listening");
}

async function stopRecording({commit = true, hint = "连接后自动请求麦克风权限，全双工持续上行"} = {}) {
  const hadRecorder = recording || mediaStream || recorderContext || recorderNode || recorderSource || audioFrameTimer;
  // 麦克风都要关了，待机唤醒自然也没意义
  exitWakeListening();
  if (!hadRecorder) {
    stopInputAudioFramePump();
    updateMicUi();
    els.recordHint.textContent = hint;
    els.meterFill.style.width = "0%";
    return;
  }
  recording = false;
  // 麦克风都关了，人声计时也归零
  liveVoiceMs = 0;
  liveSilenceMs = 0;
  liveRmsHistory = [];
  els.recordHint.textContent = commit ? "正在提交音频" : hint;
  els.meterFill.style.width = "0%";
  stopInputAudioFramePump({clearBuffer: false});
  updateMicUi();
  if (sessionId) setHeroState("已连接", "ok");
  if (recorderNode) recorderNode.disconnect();
  if (recorderSource) recorderSource.disconnect();
  if (mediaStream) mediaStream.getTracks().forEach(track => track.stop());
  if (recorderContext) await recorderContext.close().catch(() => {});
  recorderNode = null;
  recorderSource = null;
  mediaStream = null;
  recorderContext = null;
  if (commit) {
    await forceCommitAudio("停止收音");
    els.recordHint.textContent = hint;
  } else {
    clearInputAudioBuffer();
  }
}

async function toggleMicrophone() {
  // 待机时没有 session，但麦克风还开着 —— 静音能顺带停掉唤醒监听
  if (!sessionId && !wakeListening) return;
  micMuted = !micMuted;
  updateMicUi();
  if (micMuted) {
    els.meterFill.style.width = "0%";
    clearInputAudioBuffer();
    startInputAudioFramePump();
    setHeroState("麦克风已关", "ok");
    addMessage("tool", "麦克风已关闭，客户端仍每 20ms 发送一包静音帧保持上行。");
    return;
  }
  clearInputAudioBuffer();
  startInputAudioFramePump();
  setHeroState("正在听...", "listening");
  if (!recording) await startRecording();
}

function base64ToBytes(b64) {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

class PcmStreamPlayer {
  constructor(sampleRate = 24000) {
    this.sampleRate = sampleRate;
    this.ctx = null;
    this.nextPlayTime = 0;
  }

  async start() {
    if (!this.ctx || this.ctx.state === "closed") {
      this.ctx = new AudioContext({sampleRate: this.sampleRate});
    }
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.nextPlayTime = Math.max(this.ctx.currentTime + 0.04, this.nextPlayTime || 0);
  }

  async enqueue(bytes) {
    if (!bytes || bytes.length < 2) return;
    await this.start();
    const samples = Math.floor(bytes.length / 2);
    const buffer = this.ctx.createBuffer(1, samples, this.sampleRate);
    const channel = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < samples; i += 1) {
      channel[i] = view.getInt16(i * 2, true) / 32768;
    }
    const sourceNode = this.ctx.createBufferSource();
    sourceNode.buffer = buffer;
    sourceNode.connect(this.ctx.destination);
    const startAt = Math.max(this.nextPlayTime, this.ctx.currentTime + 0.01);
    sourceNode.start(startAt);
    this.nextPlayTime = startAt + buffer.duration;
  }

  async stop() {
    if (!this.ctx || this.ctx.state === "closed") return;
    await this.ctx.close().catch(() => {});
    this.ctx = null;
    this.nextPlayTime = 0;
  }
}

class BufferedEncodedAudioPlayer {
  constructor(mimeType) {
    this.mimeType = mimeType;
    this.chunks = [];
    this.audio = null;
    this.objectUrl = "";
    this.stopped = false;
  }

  async enqueue(bytes) {
    if (!bytes || !bytes.length || this.stopped) return;
    this.chunks.push(bytes.slice());
  }

  async finish() {
    if (this.stopped || !this.chunks.length) return;
    const blob = new Blob(this.chunks, {type: this.mimeType});
    this.chunks = [];
    this.objectUrl = URL.createObjectURL(blob);
    this.audio = new Audio(this.objectUrl);
    await this.audio.play();
  }

  async stop() {
    this.stopped = true;
    this.chunks = [];
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
      this.audio = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = "";
    }
  }
}

class MediaSourceEncodedAudioPlayer {
  constructor(mimeType) {
    this.mimeType = mimeType;
    this.mediaSource = null;
    this.sourceBuffer = null;
    this.audio = null;
    this.objectUrl = "";
    this.queue = [];
    this.sourceOpenPromise = null;
    this.ending = false;
    this.stopped = false;
    this.fallback = new BufferedEncodedAudioPlayer(mimeType);
    this.fallbackOnly = false;
  }

  static isSupported(mimeType) {
    const Source = window.MediaSource || window.ManagedMediaSource;
    return Boolean(Source && typeof Source.isTypeSupported === "function" && Source.isTypeSupported(mimeType));
  }

  async start() {
    if (this.audio) {
      if (this.audio.paused) await this.audio.play().catch(() => {});
      return;
    }
    const Source = window.MediaSource || window.ManagedMediaSource;
    this.mediaSource = new Source();
    this.objectUrl = URL.createObjectURL(this.mediaSource);
    this.audio = new Audio();
    this.audio.src = this.objectUrl;
    this.audio.autoplay = true;
    this.sourceOpenPromise = new Promise((resolve, reject) => {
      const onOpen = () => {
        try {
          this.sourceBuffer = this.mediaSource.addSourceBuffer(this.mimeType);
          this.sourceBuffer.mode = "sequence";
          this.sourceBuffer.addEventListener("updateend", () => this.pump());
          resolve();
        } catch (err) {
          reject(err);
        }
      };
      this.mediaSource.addEventListener("sourceopen", onOpen, {once: true});
    });
    await this.audio.play().catch(() => {});
    await this.sourceOpenPromise;
  }

  async enqueue(bytes) {
    if (!bytes || !bytes.length || this.stopped) return;
    if (this.fallbackOnly) {
      await this.fallback.enqueue(bytes);
      return;
    }
    try {
      await this.start();
    } catch {
      this.fallbackOnly = true;
      await this.fallback.enqueue(bytes);
      return;
    }
    this.queue.push(bytes.slice());
    this.pump();
    if (this.audio && this.audio.paused) await this.audio.play().catch(() => {});
  }

  pump() {
    if (this.stopped || !this.sourceBuffer || this.sourceBuffer.updating) return;
    if (this.queue.length) {
      try {
        this.sourceBuffer.appendBuffer(this.queue.shift());
      } catch (err) {
        this.stopped = true;
        addMessage("tool", `ogg opus MediaSource stream failed: ${err.message || err}`);
      }
      return;
    }
    if (this.ending && this.mediaSource && this.mediaSource.readyState === "open") {
      try {
        this.mediaSource.endOfStream();
      } catch {}
    }
  }

  async finish() {
    if (this.fallbackOnly) {
      await this.fallback.finish();
      return;
    }
    this.ending = true;
    await this.sourceOpenPromise.catch(() => {});
    this.pump();
  }

  async stop() {
    this.stopped = true;
    this.queue = [];
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
      this.audio = null;
    }
    await this.fallback.stop();
    if (this.mediaSource && this.mediaSource.readyState === "open") {
      try {
        this.mediaSource.endOfStream();
      } catch {}
    }
    this.mediaSource = null;
    this.sourceBuffer = null;
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = "";
    }
  }
}

class OggOpusDemuxer {
  constructor() {
    this.buffer = new Uint8Array(0);
    this.packetParts = [];
  }

  push(bytes) {
    if (!bytes || !bytes.length) return [];
    this.buffer = concatUint8(this.buffer, bytes);
    const packets = [];
    let offset = 0;
    while (this.buffer.length - offset >= 27) {
      if (!matchesAscii(this.buffer, offset, "OggS")) {
        const next = indexOfAscii(this.buffer, "OggS", offset + 1);
        if (next < 0) break;
        offset = next;
      }
      if (this.buffer.length - offset < 27) break;
      const segmentCount = this.buffer[offset + 26];
      const headerBytes = 27 + segmentCount;
      if (this.buffer.length - offset < headerBytes) break;
      let pageDataBytes = 0;
      for (let i = 0; i < segmentCount; i += 1) pageDataBytes += this.buffer[offset + 27 + i];
      const pageBytes = headerBytes + pageDataBytes;
      if (this.buffer.length - offset < pageBytes) break;
      let dataOffset = offset + headerBytes;
      for (let i = 0; i < segmentCount; i += 1) {
        const segmentBytes = this.buffer[offset + 27 + i];
        if (segmentBytes) this.packetParts.push(this.buffer.slice(dataOffset, dataOffset + segmentBytes));
        dataOffset += segmentBytes;
        if (segmentBytes < 255) {
          packets.push(concatUint8(...this.packetParts));
          this.packetParts = [];
        }
      }
      offset += pageBytes;
    }
    if (offset > 0) this.buffer = this.buffer.slice(offset);
    return packets;
  }
}

class WebCodecsOggOpusPlayer {
  constructor() {
    this.ctx = null;
    this.nextPlayTime = 0;
    this.decoder = null;
    this.demuxer = new OggOpusDemuxer();
    this.fallback = new BufferedEncodedAudioPlayer("audio/ogg; codecs=opus");
    this.fallbackOnly = !("AudioDecoder" in window) || !("EncodedAudioChunk" in window);
    this.decoderReady = false;
    this.decoderInitPromise = null;
    this.timestampUs = 0;
    this.stopped = false;
  }

  async start() {
    if (!this.ctx || this.ctx.state === "closed") {
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.nextPlayTime = Math.max(this.ctx.currentTime + 0.04, this.nextPlayTime || 0);
  }

  async enqueue(bytes) {
    if (!bytes || !bytes.length || this.stopped) return;
    if (this.fallbackOnly) {
      await this.fallback.enqueue(bytes);
      return;
    }
    await this.start();
    await this.fallback.enqueue(bytes);
    for (const packet of this.demuxer.push(bytes)) {
      await this.handlePacket(packet);
    }
  }

  async handlePacket(packet) {
    if (!packet.length) return;
    if (matchesAscii(packet, 0, "OpusHead")) {
      await this.configureDecoder(packet);
      return;
    }
    if (matchesAscii(packet, 0, "OpusTags")) return;
    if (!this.decoderReady) {
      await this.configureDecoder(null);
    }
    if (!this.decoderReady || !this.decoder || this.decoder.state === "closed") return;
    const durationUs = opusPacketDurationUs(packet);
    const timestamp = this.timestampUs;
    this.timestampUs += durationUs;
    this.decoder.decode(new EncodedAudioChunk({
      type: "key",
      timestamp,
      duration: durationUs,
      data: packet,
    }));
  }

  async configureDecoder(opusHead) {
    if (this.decoderReady) return;
    if (this.decoderInitPromise) return this.decoderInitPromise;
    this.decoderInitPromise = this.createDecoder(opusHead).finally(() => {
      this.decoderInitPromise = null;
    });
    return this.decoderInitPromise;
  }

  async createDecoder(opusHead) {
    const channels = opusHead && opusHead.length > 9 ? Math.max(1, opusHead[9]) : 1;
    const configs = [
      opusHead ? {codec: "opus", sampleRate: 48000, numberOfChannels: channels, description: opusHead} : null,
      {codec: "opus", sampleRate: 48000, numberOfChannels: channels},
    ].filter(Boolean);
    for (const config of configs) {
      try {
        const support = typeof AudioDecoder.isConfigSupported === "function"
          ? await AudioDecoder.isConfigSupported(config)
          : {supported: true, config};
        if (!support.supported) continue;
        this.decoder = new AudioDecoder({
          output: audioData => this.enqueueAudioData(audioData),
          error: err => {
            this.fallbackOnly = true;
            addMessage("tool", `ogg opus stream decode failed: ${err.message || err}`);
          },
        });
        this.decoder.configure(support.config || config);
        this.decoderReady = true;
        this.fallback.chunks = [];
        return;
      } catch {
        continue;
      }
    }
    this.fallbackOnly = true;
    addMessage("tool", "当前浏览器不支持 WebCodecs Opus 流式解码，已退回整段播放。");
  }

  enqueueAudioData(audioData) {
    if (this.stopped) {
      audioData.close();
      return;
    }
    try {
      const buffer = audioDataToAudioBuffer(this.ctx, audioData);
      const sourceNode = this.ctx.createBufferSource();
      sourceNode.buffer = buffer;
      sourceNode.connect(this.ctx.destination);
      const startAt = Math.max(this.nextPlayTime, this.ctx.currentTime + 0.01);
      sourceNode.start(startAt);
      this.nextPlayTime = startAt + buffer.duration;
    } finally {
      audioData.close();
    }
  }

  async finish() {
    if (this.fallbackOnly) {
      await this.fallback.finish();
      return;
    }
    if (this.decoder && this.decoder.state !== "closed") {
      await this.decoder.flush().catch(() => {});
    }
  }

  async stop() {
    this.stopped = true;
    if (this.decoder && this.decoder.state !== "closed") {
      this.decoder.close();
    }
    this.decoder = null;
    await this.fallback.stop();
    if (this.ctx && this.ctx.state !== "closed") {
      await this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.nextPlayTime = 0;
  }
}

function concatUint8(...arrays) {
  const length = arrays.reduce((sum, item) => sum + item.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const item of arrays) {
    out.set(item, offset);
    offset += item.length;
  }
  return out;
}

function matchesAscii(bytes, offset, text) {
  if (!bytes || bytes.length - offset < text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function indexOfAscii(bytes, text, start = 0) {
  for (let i = start; i <= bytes.length - text.length; i += 1) {
    if (matchesAscii(bytes, i, text)) return i;
  }
  return -1;
}

function opusPacketDurationUs(packet) {
  if (!packet.length) return 20000;
  const config = packet[0] >> 3;
  const code = packet[0] & 0x03;
  let frameCount = 1;
  if (code === 1 || code === 2) frameCount = 2;
  if (code === 3) frameCount = packet.length > 1 ? Math.max(1, packet[1] & 0x3f) : 1;
  let frameSamples;
  if (config < 12) {
    frameSamples = [480, 960, 1920, 2880][config & 0x03];
  } else if (config < 16) {
    frameSamples = [480, 960][config & 0x01];
  } else {
    frameSamples = [120, 240, 480, 960][config & 0x03];
  }
  return Math.max(2500, Math.round(frameSamples * frameCount * 1000000 / 48000));
}

function audioDataToAudioBuffer(ctx, audioData) {
  const frames = audioData.numberOfFrames;
  const channels = audioData.numberOfChannels;
  const buffer = ctx.createBuffer(channels, frames, audioData.sampleRate);
  const format = audioData.format || "f32-planar";
  const planar = format.endsWith("-planar");
  const sampleFormat = planar ? format.slice(0, -7) : format;
  const ArrayType = sampleFormat === "f32" ? Float32Array
    : sampleFormat === "s16" ? Int16Array
    : sampleFormat === "s32" ? Int32Array
    : Uint8Array;

  if (planar) {
    for (let ch = 0; ch < channels; ch += 1) {
      const samples = new ArrayType(frames);
      audioData.copyTo(samples, {planeIndex: ch});
      buffer.copyToChannel(convertSamplesToFloat(samples, sampleFormat), ch);
    }
    return buffer;
  }

  const samples = new ArrayType(frames * channels);
  audioData.copyTo(samples, {planeIndex: 0});
  for (let ch = 0; ch < channels; ch += 1) {
    const channel = buffer.getChannelData(ch);
    for (let i = 0; i < frames; i += 1) {
      channel[i] = sampleToFloat(samples[i * channels + ch], sampleFormat);
    }
  }
  return buffer;
}

function convertSamplesToFloat(samples, format) {
  if (format === "f32") return samples;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = sampleToFloat(samples[i], format);
  return out;
}

function sampleToFloat(sample, format) {
  if (format === "f32") return sample;
  if (format === "s16") return Math.max(-1, sample / 32768);
  if (format === "s32") return Math.max(-1, sample / 2147483648);
  return (sample - 128) / 128;
}

function createOutputAudioPlayer() {
  if (DEFAULT_OUTPUT_FORMAT === "pcm_s16le") return new PcmStreamPlayer(24000);
  if (DEFAULT_OUTPUT_FORMAT === "ogg_opus" && MediaSourceEncodedAudioPlayer.isSupported("audio/ogg; codecs=opus")) {
    return new MediaSourceEncodedAudioPlayer("audio/ogg; codecs=opus");
  }
  if (DEFAULT_OUTPUT_FORMAT === "ogg_opus") return new WebCodecsOggOpusPlayer();
  return new BufferedEncodedAudioPlayer("audio/ogg; codecs=opus");
}

function enqueueOutputAudio(event) {
  // 刚打断过：上游还在把这一轮剩下的音频补过来，先丢掉，
  // 不然小满又会把半句话接着说出来。
  if (audioMuted) return;
  if (!pcmPlayer) pcmPlayer = createOutputAudioPlayer();
  const audio = event.audio || event.delta || "";
  if (!audio) return;
  aiSpeaking = true;
  pcmPlayer.enqueue(base64ToBytes(audio)).catch(err => {
    addMessage("tool", `audio playback failed: ${err.message}`);
    showErrorToast("音频播放失败", err);
  });
}

function handleUpstream(msg) {
  const event = msg.event || {};
  switch (event.type) {
    case "session.created": {
      // 上游会话建好了，现在才允许往上行推音频
      upstreamReady = true;
      aiSpeaking = false;
      audioMuted = false; // 新会话，一切恢复正常
      if (sessionId && !audioFrameTimer) startInputAudioFramePump();
      // 服务端返回的 session.id 就是 dialog.id，留着可以接续上下文
      const realId = String((event.session || {}).id || "");
      if (realId) {
        upstreamSessionId = realId;
        addMessage("tool", `服务端已建立会话：${realId}`);
      }
      // 新会话建好就让小满先开口打招呼。
      // 待机唤醒重连时不打招呼 —— 老人那句话已经补发过去了，
      // 这时候插一句寒暄会把话头打断。
      if (pendingGreeting) {
        pendingGreeting = false;
        window.setTimeout(() => {
          if (els.enableGreeting && !els.enableGreeting.checked) return;
          const text = els.greetingText ? els.greetingText.value.trim() : "";
          if (text && speakGreeting(text)) {
            setSubtitleBot(text);
          }
        }, 260);
      }
      break;
    }
    case "conversation.item.input_audio_transcription.started":
      // 只是「可能有人在开口」——先别打断 AI，等确认
      openBargeInWindow();
      break;
    case "conversation.item.input_audio_transcription.delta": {
      const text = extractEventText(event);
      if (!bargeIn) {
        setQuestion(text);
        break;
      }
      // 待确认：先把字攒着，够字数才算真人开口
      bargeIn.text += text;
      bargeIn.chars = bargeIn.text.replace(/\s+/g, "").length;
      if (shouldConfirmBargeIn(bargeIn.chars)) confirmBargeIn();
      break;
    }
    case "conversation.item.input_audio_transcription.completed": {
      const text = extractEventText(event);
      if (!bargeIn) {
        setQuestion(text);
        setThinking();
        break;
      }
      if (text) {
        bargeIn.text = text;
        bargeIn.chars = text.replace(/\s+/g, "").length;
      }
      if (shouldConfirmBargeIn(bargeIn.chars)) {
        confirmBargeIn();
      } else {
        // 噪声（或者只有一两个字）：AI 继续把话说完，
        // 但把听到的字显示出来，别让老人以为自己说的话丢了。
        clearBargeInWindow();
        if (text) setQuestion(text);
      }
      break;
    }
    case "conversation.item.input_audio_transcription.failed":
      if (bargeIn) {
        clearBargeInWindow();
        break;
      }
      setQuestion("语音识别失败");
      setHeroState(recording && !micMuted ? "正在听..." : "已连接", recording && !micMuted ? "listening" : "ok");
      break;
    case "response.output_text.delta":
      aiSpeaking = true;
      appendAnswer(extractEventText(event));
      break;
    case "response.output_text.done":
      finishAnswer(extractEventText(event));
      break;
    case "response.done":
      aiSpeaking = false;
      audioMuted = false; // 这一轮结束了，上游补发的残音也该放完了
      if (currentTurn && currentTurn.answer) finishAnswer("");
      appendResponseDoneDetails(event);
      break;
    case "response.output_audio.started":
      if (pcmPlayer) pcmPlayer.stop().catch(() => {});
      pcmPlayer = createOutputAudioPlayer();
      aiSpeaking = true;
      audioMuted = false; // 新一轮回答开始了，重新放音
      break;
    case "response.output_audio.delta":
      enqueueOutputAudio(event);
      break;
    case "response.output_audio.done":
      aiSpeaking = false;
      if (pcmPlayer && typeof pcmPlayer.finish === "function") {
        pcmPlayer.finish().catch(err => {
          addMessage("tool", `audio playback failed: ${err.message}`);
          showErrorToast("音频播放失败", err);
        });
      }
      break;
    case "error":
      addMessage("tool", `upstream error: ${JSON.stringify(event, null, 2)}`);
      // 不用永久模态框：它会盖住整个页面，老人既看不到内容也点不了按钮。
      // 错误详情留在对话记录里，页面上只给一条不挡屏的提示。
      showCallNotice(`小满这边出了点问题：${event.message || "连接异常"}`, 9000);
      break;
    default:
      break;
  }
}

els.cloneRecordBtn.addEventListener("click", evt => {
  evt.preventDefault();
  startCloneRecording().catch(err => {
    els.cloneRecordBtn.disabled = false;
    els.cloneStopRecordBtn.disabled = true;
    setCloneRecordingStatus("录音失败", "error");
    const message = microphoneErrorMessage(err);
    addMessage("tool", message);
    showErrorToast("复刻录音失败", message);
  });
});

els.cloneStopRecordBtn.addEventListener("click", evt => {
  evt.preventDefault();
  stopCloneRecording().catch(err => {
    setCloneRecordingStatus("录音停止失败", "error");
    addMessage("tool", `voice clone record stop failed: ${err.message}`);
    showErrorToast("复刻录音停止失败", err);
  });
});

els.cloneClearRecordingBtn.addEventListener("click", evt => {
  evt.preventDefault();
  clearCloneRecording();
});

els.trainCloneBtn.addEventListener("click", evt => {
  evt.preventDefault();
  trainCloneVoice().catch(err => {
    setCloneStatus("训练失败", "error");
    addMessage("tool", `voice clone train failed: ${err.message}`);
    showErrorToast("声音复刻训练失败", err);
  });
});

els.importCloneBtn.addEventListener("click", evt => {
  evt.preventDefault();
  try {
    importCloneVoice();
  } catch (err) {
    setCloneStatus("保存失败", "error");
    addMessage("tool", err.message);
    showErrorToast("保存声音复刻音色失败", err);
  }
});

els.queryCloneBtn.addEventListener("click", evt => {
  evt.preventDefault();
  queryCloneVoiceStatus().catch(err => {
    setCloneStatus("查询失败", "error");
    addMessage("tool", `voice clone status failed: ${err.message}`);
    showErrorToast("查询声音复刻状态失败", err);
  });
});

els.cloneCachedVoices.addEventListener("click", evt => {
  const button = evt.target.closest("button[data-action]");
  if (!button) return;
  const row = button.closest(".voice-clone-item");
  const voice = row ? cachedCloneVoices.find(item => item.id === row.dataset.voiceId) : null;
  if (!voice) return;
  const action = button.dataset.action;
  if (action === "select") {
    selectCloneVoice(voice.id);
    return;
  }
  if (action === "delete") {
    removeCloneVoice(voice.id);
    addMessage("tool", `已从浏览器缓存删除声音复刻音色：${voice.id}`);
    return;
  }
  if (action === "query") {
    queryCloneVoiceStatus({id: voice.id, mode: voice.mode}).catch(err => {
      setCloneStatus("查询失败", "error");
      addMessage("tool", `voice clone status failed: ${err.message}`);
      showErrorToast("查询声音复刻状态失败", err);
    });
  }
});

els.heroConnectBtn.addEventListener("click", evt => {
  evt.preventDefault();
  if (els.connectBtn.disabled) return;
  if (!requireApiKey()) return;
  window.clearTimeout(heroConnectTimer);
  els.heroConnectBtn.disabled = true;
  els.heroConnectBtn.classList.add("is-starting");
  els.heroConnectText.textContent = "接通中";
  heroConnectTimer = window.setTimeout(() => {
    els.heroConnectBtn.classList.remove("is-starting");
    els.connectBtn.click();
  }, 640);
});

// 建会话。resume = true 时把上一次的 session.id 带回去，接续上下文
async function startVoiceSession({resume = false} = {}) {
  pendingGreeting = !resume;
  // 新会话开始，清掉上一轮的「用户主动结束」标记。
  // 不清的话：挂断 → 退出 → 再连上 → 上游自然断开时会被误判成
  // 用户挂断，直接回主页 —— 正好是老���最烦的那个问题。
  userEndedCall = false;
  const tools = parseToolsJson();
  let createConfig;
  try {
    createConfig = currentCreateConfig();
  } catch (err) {
    // 手动发起时报错是对的（提示去填搜索 Key）；
    // 但待机唤醒是自动行为，不能因为少填一个搜索 Key 就接不回来 —— 那就先把联网关掉。
    if (!resume) throw err;
    createConfig = {...currentRuntimeConfig(), dialog_id: currentDialogId()};
    createConfig.enable_websearch = false;
    addMessage("tool", "自动接续时缺少搜索 API Key，本次先不开联网。");
  }
  if (resume && upstreamSessionId) {
    // 服务端默认保留最近 20 轮问答，带回 session.id 就能接上
    createConfig.dialog_id = upstreamSessionId;
    logEventLine("up", "session.create", `resume=${upstreamSessionId}`);
  }
  const toolNames = tools.map(tool => tool.name || (tool.function || {}).name).filter(Boolean).join(",");
  logEventLine("up", "session.create", `tools=${tools.length}${toolNames ? ` names=${toolNames}` : ""} websearch=${createConfig.enable_websearch ? createConfig.volc_websearch_type : "off"} music=${createConfig.enable_music ? "on" : "off"} proactive=${createConfig.enable_proactive_speak ? "on" : "off"} location=${createConfig.location ? "on" : "off"}`);
  currentLogid = "";
  currentTurn = null;
  lastTurn = null;
  els.recordHint.textContent = "连接中，成功后将自动请求麦克风权限";
  addMessage("tool", `dialog_id: ${createConfig.dialog_id || "(自动生成)"}\ntool_root: ${currentToolRoot() || "(未设置)"}\napi_key: ${maskKey(els.apiKey.value)}`);
  await connectVoice({
    api_key: els.apiKey.value.trim(),
    app_id: els.appId.value.trim(),
    ...createConfig,
    tool_root: currentToolRoot(),
    instructions: currentInstructions(),
    enable_tools: els.enableTools.checked,
    tools,
  });
}

// ── 正式使用模式（全屏极简通话页） ─────────────────────
//
// 管理台保留着，只是一键切过去：切过去之后整屏只有小满的头像、
// 字幕和几个大按钮，老人不用看见任何设置项。

function isImmersive() {
  return els.app.classList.contains("immersive");
}

function setImmersive(on, {persist = true} = {}) {
  const next = Boolean(on);
  els.app.classList.toggle("immersive", next);
  els.immersiveExitBtn.hidden = !next;
  els.enterImmersiveBtn.textContent = next ? "退出正式使用" : "进入正式使用";
  if (persist) storage.set(IMMERSIVE_STORAGE_KEY, next ? "1" : "0");
  if (!sessionId && !wakeListening) {
    // 没在通话：正式使用模式下也是全屏的「开始通话」页，
    // 不能停在一个什么都点不了的空白通话页上。
    showHomePage();
  }
}

els.enterImmersiveBtn.addEventListener("click", () => {
  setImmersive(!isImmersive());
});

if (els.resetGreetingBtn) {
  els.resetGreetingBtn.addEventListener("click", () => {
    els.greetingText.value = DEFAULT_GREETING;
    storage.set(GREETING_STORAGE_KEY, DEFAULT_GREETING);
  });
}

els.immersiveExitBtn.addEventListener("click", () => {
  setImmersive(false);
});

// 正式使用模式下想回看说过什么，可以临时把对话记录拉出来
if (els.immersiveRecordsBtn) {
  els.immersiveRecordsBtn.addEventListener("click", () => {
    const open = els.app.classList.toggle("show-records");
    els.immersiveRecordsBtn.textContent = open ? "收起记录" : "对话记录";
  });
}

// ── 直接进入「正式使用」并自动连上 ────────────────────────
//
// 用在微信里点外链、小程序原型里嵌网页的场景：
// 老人打开就是小满，不用再点一次「开始通话」。
//   ?mode=call   强制进正式使用并自动连接（忽略上次的选择）
// 不带参数时：上次选过「正式使用」就自动进，而且本地有 Key 就直接连上。
function callModeRequested() {
  const v = String(urlParams.get("mode") || "").toLowerCase();
  return v === "call" || v === "live" || v === "1" || v === "true";
}

// 先判断是不是要直接进通话，再从链接里取密钥，最后把密钥从地址栏擦掉
const wantsCallMode = callModeRequested();
readApiKeyFromUrl();
scrubKeyFromUrl();
listenApiKeyFromParent();

if (wantsCallMode || storage.get(IMMERSIVE_STORAGE_KEY) === "1") {
  // 带 ?mode=call 进来的：把这个选择记下来，刷新后还是直接通话
  setImmersive(true, {persist: wantsCallMode});
}

// 有 Key 就直接连上（不管 Key 是从哪来的）
function maybeAutoConnect() {
  if (!isImmersive()) return;
  if (sessionId) return;
  if (!els.apiKey.value.trim()) return;
  window.setTimeout(() => {
    if (!sessionId) els.connectBtn.click();
  }, 80);
}

async function bootCallMode() {
  if (!isImmersive()) return;
  // 等本地私有配置（本地才有），再给父页面一点时间把密钥发过来
  await localConfigReady;
  await new Promise(resolve => window.setTimeout(resolve, 500));
  if (els.apiKey.value.trim()) {
    maybeAutoConnect();
    return;
  }
  // 一次都没填过 Key：回到管理台填一次，之后每次进来都是直接通话
  setImmersive(false, {persist: false});
  showCallNotice("请先填一次火山引擎 API Key，之后打开就直接进入通话。", 9000);
  try {
    els.apiKey.focus();
  } catch {
    /* 忽略 */
  }
}
bootCallMode();
notifyParentReady();

// 存储被浏览器禁了（无痕模式、部分小程序 webview）：页面照常用，
// 但刷新后 Key 要重新填，先说清楚，别让人以为是自己记错了。
if (!storage.persistent) {
  window.setTimeout(() => {
    showCallNotice("这个浏览器不让保存密钥，刷新后需要重新填一次。", 7000);
  }, 1200);
}

els.connectBtn.addEventListener("click", async () => {
  if (!requireApiKey()) return;
  try {
    userEndedCall = false;
    keepCallPageOnDisconnect = false;
    exitWakeListening();
    await stopRecording({commit: false, hint: "准备连接，实时收音已停止"}).catch(() => {});
    if (pcmPlayer) pcmPlayer.stop().catch(() => {});
    closeVoiceSocket();
    sessionId = "";
    autoMicStarted = false;
    micMuted = false;
    stopSilentAudio();
    updateMicUi();
    setConnecting();
    await startVoiceSession();
  } catch (err) {
    await stopRecording({commit: false, hint: "连接失败，实时收音已停止"}).catch(() => {});
    if (pcmPlayer) pcmPlayer.stop().catch(() => {});
    closeVoiceSocket();
    sessionId = "";
    lastRuntimeConfigKey = "";
    keepCallPageOnDisconnect = false;
    setConnected(false);
    addMessage("tool", err.message);
    // 不用常驻模态框 —— 会把整个页面盖住。错误详情留在对话记录里，
    // 页面顶部给一条不挡屏的提示，老人还能看到界面。
    showCallNotice(`通话没能建立：${err && err.message ? err.message : err}`, 9000);
  }
});

els.closeBtn.addEventListener("click", async () => {
  if (!sessionId) return;
  rememberQaScroll();
  // 用户主动断开 = 真结束，回主页，不进待机
  userEndedCall = true;
  callPhase = "idle";
  hadLiveSession = false;
  exitWakeListening();
  keepCallPageOnDisconnect = false;
  stopSilentAudio();
  clearInputAudioBuffer();
  els.closeBtn.disabled = true;
  els.callCloseBtn.disabled = true;
  els.recordBtn.disabled = true;
  els.forceCommitBtn.disabled = true;
  setHeroState("正在关闭...", "connecting");
  logEventLine("up", "session.close", "");
  // 主动挂断：发 session.close 之后不要急着断链，等上游回 session.closed 再收尾
  requestVoiceClose();
  els.recordHint.textContent = "等待 session.closed ack";
  window.setTimeout(() => {
    if (sessionId) {
      addMessage("tool", "等待 session.closed 超时，本地直接断开");
      closeVoiceSocket();
      sessionId = "";
      lastRuntimeConfigKey = "";
      userEndedCall = false;
      if (callPhase === "standby") {
        // 待机中的唤醒重连超时 —— 继续留在这一页等下一声
        setConnected(false, {keepCallPage: true});
        enterWakeListening();
      } else {
        callPhase = "idle";
        setConnected(false, {keepCallPage: false});
      }
    }
  }, 4000);
});

// 挂断键 = 真的结束这次通话：关麦克风、停唤醒、回主页。
// 待机不是挂断出来的 —— 待机是「没挂断，只是长时间没声音」时自动进入的状态，
// 用户不点挂断就一直在这一页等着，听到声音自动接上。
els.callCloseBtn.addEventListener("click", evt => {
  evt.preventDefault();
  callPhase = "idle";
  hadLiveSession = false;
  // 标记为用户主动结束 —— 后面收到 local.closed 时不要又进待机
  userEndedCall = true;
  rememberQaScroll();
  exitWakeListening();
  stopRecording({commit: false}).catch(() => {});
  requestVoiceClose();
  window.setTimeout(closeVoiceSocket, 200);
  sessionId = "";
  lastRuntimeConfigKey = "";
  keepCallPageOnDisconnect = false;
  showCallNotice("");
  setConnected(false, {keepCallPage: false});
});

els.recordBtn.addEventListener("click", evt => {
  evt.preventDefault();
  toggleMicrophone().catch(err => {
    els.recordHint.textContent = "麦克风切换失败";
    setHeroState("麦克风切换失败", "error");
    const message = microphoneErrorMessage(err);
    addMessage("tool", message);
    showErrorToast("麦克风切换失败", message);
  });
});

els.forceCommitBtn.addEventListener("click", evt => {
  evt.preventDefault();
  forceCommitAudio("强制判停").catch(err => {
    addMessage("tool", `force commit failed: ${err.message}`);
    showErrorToast("强制判停失败", err);
  });
});

els.clearMessagesBtn.addEventListener("click", () => {
  els.messages.textContent = "";
  els.qaSearchInput.value = "";
  applyQaSearch();
  currentTurn = null;
  lastTurn = null;
});

els.qaSearchInput.addEventListener("input", () => {
  applyQaSearch({scrollToFirst: true});
});

els.clearEventsBtn.addEventListener("click", () => {
  eventLines = [];
  audioAppendCount = 0;
  audioAppendBytes = 0;
  responseTextDeltaCount = 0;
  responseTextDeltaChars = 0;
  lastResponseTextEventAt = 0;
  responseAudioDeltaCount = 0;
  responseAudioDeltaBytes = 0;
  lastResponseAudioEventAt = 0;
  els.events.textContent = "";
});

els.errorToastCloseBtn.addEventListener("click", closeErrorToast);
els.errorToast.addEventListener("click", evt => {
  if (evt.target === els.errorToast) closeErrorToast();
});
window.addEventListener("keydown", evt => {
  if (evt.key === "Escape" && !els.errorToast.hidden) closeErrorToast();
});

// 输入框固定用普通文本框（type=text）：手机上的“安全键盘”会把粘贴禁掉，
// type=password 必踩这个坑，长辈贴 Key 贴不进去。遮罩改用 CSS 做。
els.toggleApiKeyBtn.addEventListener("click", () => {
  const masked = els.apiKey.classList.toggle("is-masked");
  els.toggleApiKeyBtn.setAttribute("aria-label", masked ? "显示 API Key" : "隐藏 API Key");
  els.toggleApiKeyBtn.setAttribute("title", masked ? "显示 API Key" : "隐藏 API Key");
  els.toggleApiKeyBtn.classList.toggle("is-visible", !masked);
});

// 手机上很多输入法对密码框禁用粘贴，这里给一个「粘贴」按钮走剪贴板 API。
// 读不到剪贴板（系统没给权限）时，提示长按输入框粘贴。
if (els.pasteApiKeyBtn) {
  els.pasteApiKeyBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      const value = String(text || "").trim();
      if (!value) {
        showCallNotice("剪贴板里是空的。", 3000);
        return;
      }
      els.apiKey.value = value;
      els.apiKey.dispatchEvent(new Event("input", {bubbles: true}));
      showCallNotice("已经粘贴好了。", 2500);
    } catch (err) {
      showCallNotice("读不到剪贴板，请长按输入框选「粘贴」。", 6000);
    }
  });
}

// 验 Key：用 Worker 走真实的上游握手，几秒就知道这个 Key 行不行，
// 不用每次都试一整轮通话才知道是 Key 的问题
els.testApiKeyBtn.addEventListener("click", async () => {
  const apiKey = els.apiKey.value.trim();
  if (!apiKey) {
    els.apiKeyTestResult.textContent = "先填 API Key";
    els.apiKeyTestResult.className = "tools-json-status error";
    els.apiKey.focus();
    return;
  }
  els.testApiKeyBtn.disabled = true;
  els.apiKeyTestResult.textContent = "正在测试…";
  els.apiKeyTestResult.className = "tools-json-status";
  try {
    const resp = await fetch(apiPath("/api/check_key"), {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({api_key: apiKey, app_id: els.appId.value.trim()}),
    });
    const data = await resp.json();
    if (data.ok) {
      els.apiKeyTestResult.textContent = data.message || "Key 有效";
      els.apiKeyTestResult.className = "tools-json-status ready";
      addMessage("tool", `Key 测试通过：${data.message || "有效"}`);
    } else {
      const text = [data.error, data.hint].filter(Boolean).join("\n");
      els.apiKeyTestResult.textContent = text || "Key 无效";
      els.apiKeyTestResult.className = "tools-json-status error";
      addMessage("tool", `Key 测试失败：${text}`);
      showErrorToast("Key 测试失败", text);
    }
  } catch (err) {
    const text = err.message || String(err);
    els.apiKeyTestResult.textContent = text;
    els.apiKeyTestResult.className = "tools-json-status error";
    addMessage("tool", `Key 测试失败：${text}`);
    showErrorToast("Key 测试失败", text);
  } finally {
    els.testApiKeyBtn.disabled = false;
  }
});

els.generateDialogIdBtn.addEventListener("click", () => {
  setDialogId(generateDialogId());
  els.dialogId.focus();
  els.dialogId.select();
});

els.resetToolsBtn.addEventListener("click", resetToolsJson);
els.resetInstructionsBtn.addEventListener("click", resetInstructions);
els.validateToolsBtn.addEventListener("click", () => {
  try {
    validateToolsJson();
  } catch (err) {
    showErrorToast("FC Tools JSON 校验失败", err);
  }
});
els.formatToolsBtn.addEventListener("click", () => {
  try {
    validateToolsJson({format: true});
    scheduleSessionUpdate();
  } catch (err) {
    showErrorToast("FC Tools JSON 格式化失败", err);
  }
});
els.toolsJson.addEventListener("input", () => {
  setToolsJsonStatus("");
  scheduleSessionUpdate();
});

// ── 头像视频 ────────────────────────────────────────────────
// 有些手机浏览器（微信内置浏览器、低电量模式、iOS 的自动播放限制）会拦掉
// 自动播放，结果头像位置一片空白。这里做两件事：
//   1. 页面加载后先试着播一次；
//   2. 老人第一次碰屏幕时再试一次（被拦时这是唯一能解锁的办法）。
// 视频实在放不出来的话，poster 静态图会顶上，头像不会空着。
function ensureAvatarVideosPlay() {
  const videos = Array.from(document.querySelectorAll(".call-avatar-face video, .call-profile-avatar video"));
  if (!videos.length) return;
  const tryPlay = () => {
    videos.forEach(video => {
      if (video.paused && typeof video.play === "function") {
        const result = video.play();
        if (result && typeof result.catch === "function") result.catch(() => {});
      }
    });
  };
  tryPlay();
  ["pointerdown", "touchstart", "click"].forEach(type => {
    window.addEventListener(type, tryPlay, {once: true, passive: true});
  });
  videos.forEach(video => {
    video.addEventListener("error", () => {
      addMessage("tool", "头像视频加载失败，已改用静态头像图。");
    });
  });
}
ensureAvatarVideosPlay();
