# 崇小满 · GitHub Pages 网页 + Cloudflare Worker 语音代理

整个项目只有两件事要做，跟 `project StILL` 的建构完全一样：

| 部件 | 放哪 | 干什么 | 线上地址 |
| --- | --- | --- | --- |
| `index.html` + `css/` + `js/` + `assets/` | **GitHub Pages** | 静态网页 | https://vicapt.github.io/chongxiaoman/ |
| `worker.js` | **Cloudflare Workers** | 语音代理 + 声音复刻接口 | https://chongxiaoman.vicapt.top |

```
浏览器 ──wss──> chongxiaoman.vicapt.top (Cloudflare Worker) ──wss + X-Api-Key──> 火山引擎 Seeduplex
```

浏览器不能给 WebSocket 握手加自定义请求头，而火山引擎要求 `X-Api-Key`，
所以必须有 Worker 在中间补上这个头 —— 这是唯一不能省掉的一层。

## 为什么不用免费的 xxx.workers.dev

Cloudflare 会自动分配一个 `chongxiaoman-voice.vicapt.workers.dev`，
但 **`workers.dev` 在国内被 DNS 污染**（解析到 Dropbox/Facebook 的 IP），根本连不上。

所以照 STILL 的 `api.vicapt.top` 那样，把 Worker 绑到自己的域名 `chongxiaoman.vicapt.top`：

```jsonc
"routes": [
  { "pattern": "chongxiaoman.vicapt.top", "custom_domain": true }
]
```

`wrangler deploy` 会自动把 CNAME 记录建好、并自动签发 TLS 证书，不用手动碰 DNS。

## 日常部署

### 改前端（js/、css/、index.html）

```bash
git add -A && git commit -m "..." && git push
```

GitHub Pages 自动重建，约 1 分钟生效。

### 改后端（worker.js）

```bash
npx wrangler deploy
```

Worker 部署完，前端不用动（`js/config.js` 里的地址不变）。

### 首次部署 / 换机器

```bash
npm install -g wrangler
wrangler login --device     # 国内网络用 --device，普通登录的 localhost 回调回不来
wrangler deploy
```

`--device` 会打印一个网址和一个验证码，去那个网址输码授权就行。

## 网页 ↔ Worker 的协议

一条 WebSocket（`wss://chongxiaoman.vicapt.top/voice`），JSON 走控制，**二进制帧走 PCM 音频**。

浏览器 → Worker：

| 消息 | 说明 |
| --- | --- |
| `{type:"start", api_key, config}` | 第一条，必须带 API Key |
| `{type:"update", config}` | 改配置（音色 / 语速 / 响度 / 位置…） |
| `{type:"text", text}` | 纯文本输入 |
| `{type:"commit"}` | 强制判停 |
| `{type:"close"}` | 结束通话 |
| 二进制帧 | 一包 PCM 音频（16kHz 单声道 s16le，20ms） |

Worker → 浏览器：

| 消息 | 说明 |
| --- | --- |
| `{type:"local.connected", session_id}` | 上游连上了 |
| `{type:"local.session_create", event}` | 发给上游的 `session.create` |
| `{type:"local.outgoing", event}` | 其它发给上游的报文（音频不回显） |
| `{type:"upstream.event", event}` | 上游下行报文 |
| `{type:"local.error", message}` | 出错 |
| `{type:"local.closed"}` | 通话结束 |

## 访问限制

`wrangler.jsonc` 里的 `ALLOWED_ORIGIN` 限制了哪些站点能连这个 Worker：

```jsonc
"vars": {
  "ALLOWED_ORIGIN": "https://vicapt.github.io,http://localhost:8787,http://localhost:3000"
}
```

不在名单里的 Origin 会被直接拒绝（WebSocket 返回 403，HTTP 不返回 CORS 头）。
要放开给别的人用，把它加进逗号列表，或整行删掉。

## 三个不同的 Key，别填混

| 填在哪 | 是什么 | 从哪拿 |
| --- | --- | --- |
| 页面顶部 **「火山引擎 API Key」** | Seeduplex 实时语音用的（请求头 `X-Api-Key`） | 火山引擎**语音技术**控制台 → API Key 管理 |
| 设置面板 **「搜索 API Key」** | 联网搜索用的 | 火山引擎**联网搜索**控制台 → https://console.volcengine.com/ask-echo/web-search （要单独开通、单独计费） |
| （本项目用不到） | 方舟大模型 Key（`ark-` 开头） | 火山方舟控制台 → API Key 管理 |

**方舟的 `ark-` 开头的 Key 连不上 Seeduplex**，会报
`Invalid X-Api-Key (45000010)` —— 这是最常见的一个坑。

「联网」开关**默认关闭**，因为联网搜索的 Key 要单独开通。不开联网不影响语音通话。

## 当前范围

- 保留语音收发、字幕、打断、音频播放、事件面板、崇小满人设、人物循环视频。
- 声音复刻（训练 / 查询）在 Worker 的 `/api/voice_clone/train` 和 `/api/voice_clone/status`。
- **本地文件 Function Calling 是关闭的**（`tools` 恒为空）：它要读用户电脑上的目录，
  云端 Worker 读不到。页面上的开关保留着，但不起作用。
- 本项目没有用真实火山引擎账号做过端到端验证，部署后请用自己的测试 Key 验证。

## 安全说明

- 火山引擎 API Key 由浏览器通过 HTTPS 发给 Worker，Worker 只在内存里用它连上游，不写文件、不写日志。
- **绝对不要**把 API Key 写进 `js/config.js`、提交进 Git 仓库或贴进截图。
- 建议用权限受限、可撤销的测试 Key。
- 演示结束后撤销测试 Key。
