# 崇小满 · GitHub Pages 网页 + Cloudflare Worker 语音代理

整个项目只有两件事要做，跟 `project StILL` 的建构完全一样：

| 部件 | 放哪 | 干什么 |
| --- | --- | --- |
| `index.html` + `css/` + `js/` + `assets/` | **GitHub Pages** | 静态网页，直接用浏览器打开 |
| `worker.js` | **Cloudflare Workers** | 语音代理（顺便代理声音复刻接口） |

```
浏览器 ──wss──> Cloudflare Worker ──wss + X-Api-Key──> 火山引擎 Seeduplex
```

浏览器不能给 WebSocket 握手加自定义请求头，而火山引擎要求 `X-Api-Key`，
所以必须有 Worker 在中间补上这个头 —— 这是唯一不能省掉的一层。

## 一、部署 Worker（只做一次）

1. 注册 [Cloudflare](https://dash.cloudflare.com/) 账号。
2. 装 wrangler：`npm install -g wrangler`（或 `npx wrangler`）。
3. 在本目录登录并部署：

   ```bash
   npx wrangler login
   npx wrangler deploy
   ```

4. 记下终端输出的地址，例如 `https://chongxiaoman-voice.你的子域.workers.dev`。
5. 打开 `https://chongxiaoman-voice.你的子域.workers.dev/health`，
   应返回 `{"ok":true,"service":"chongxiaoman-voice-proxy"}`。

## 二、部署网页到 GitHub Pages

1. 把本文件夹里的内容推成一个 GitHub 仓库（`index.html` 必须在仓库根目录）。
2. 打开 `js/config.js`，把 Worker 地址填进去：

   ```js
   window.CHONG_WORKER_BASE = "https://chongxiaoman-voice.你的子域.workers.dev";
   ```

   地址末尾不要加 `/`。
3. 仓库 **Settings → Pages → Source** 选 `Deploy from a branch`，分支选 `main`（或 `master`），目录选 `/ (root)`。
4. 等一两分钟，访问 `https://你的用户名.github.io/仓库名/`。

## 三、用起来

1. 打开网页，在输入框里填自己的火山引擎 API Key，点「开始通话」。
2. 浏览器会请求麦克风权限，允许即可。
3. 挂断后 API Key 不留在页面里。

## 本地开发

```bash
npx wrangler dev
```

`js/config.js` 保持空字符串（= 与网页同源），然后用任意静态服务器打开 `index.html` 所在目录，例如：

```bash
npx serve .
```

## 网页 ↔ Worker 的协议

一条 WebSocket（`wss://<worker>/voice`），JSON 走控制，**二进制帧走 PCM 音频**。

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

## 当前范围

- 保留语音收发、字幕、打断、音频播放、事件面板、崇小满人设、人物循环视频。
- 声音复刻（训练 / 查询）已迁到 Worker 的 `/api/voice_clone/train` 和 `/api/voice_clone/status`。
- **本地文件 Function Calling 是关闭的**（`tools` 恒为空）：它要读用户电脑上的目录，
  云端 Worker 读不到。页面上的开关保留着，但不起作用。
- 本项目没有用真实火山引擎账号做过端到端验证，部署后请用自己的测试 Key 验证。

## 安全说明

- 火山引擎 API Key 由浏览器通过 HTTPS 发给 Worker，Worker 只在内存里用它连上游，不写文件、不写日志。
- **绝对不要**把 API Key 写进 `js/config.js`、提交进 Git 仓库或贴进截图。
- 建议用权限受限、可撤销的测试 Key。
- 公开演示时，可以在 `wrangler.jsonc` 里加上：

  ```jsonc
  "vars": { "ALLOWED_ORIGIN": "https://你的用户名.github.io" }
  ```

  只允许你的 GitHub Pages 域名调用，然后重新 `npx wrangler deploy`。
- 演示结束后撤销测试 Key。
