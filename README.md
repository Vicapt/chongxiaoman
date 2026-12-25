# 崇小满 · Seeduplex 静态网页 + Node.js 语音代理

本项目拆成两部分：

- `static/`：纯 HTML、CSS、JavaScript 和人物视频，是静态网站，可部署到 Netlify、GitHub Pages 等平台。
- `server.js`：轻量 Node.js 服务，只负责接收网页请求，并使用 `X-Api-Key` 请求头连接火山引擎 Seeduplex。

用户打开网站后，在页面输入自己的火山引擎 API Key。网页不会把语音 API Key 写入 localStorage；代理也不会把 Key 写入文件或日志。

## 一、部署 Node.js 代理（只需一次）

推荐使用 Render：

1. 把整个 `chongxiaoman_custom` 文件夹上传到自己的 GitHub 仓库。
2. 在 Render 选择 **New → Web Service**，连接该仓库。
3. 如果仓库根目录就是本文件夹，Build Command 填 `npm install`，Start Command 填 `npm start`；如果项目在子目录，设置 Root Directory 为 `chongxiaoman_custom`。
4. Node 版本使用 20 或更新版本。
5. 部署完成后，记下服务地址，例如 `https://chongxiaoman-voice-proxy.onrender.com`。
6. 在 Render 环境变量中设置 `FRONTEND_ORIGIN` 为之后静态网站的完整网址，例如 `https://chongxiaoman-demo.netlify.app`。首次部署时可以先暂时留空或设为 `*`，网站部署完成后再改成确切域名并重新部署。

也可以用项目自带的 `render.yaml` 创建服务。

## 二、部署静态网页

1. 打开 `static/config.js`。
2. 把 `window.CHONG_API_BASE = '';` 改成刚才的 Node 服务网址，例如：

   `window.CHONG_API_BASE = 'https://chongxiaoman-voice-proxy.onrender.com';`

   不要在网址末尾添加 `/`。
3. 把 `static` 文件夹作为静态站点发布目录。Netlify 可直接导入仓库，项目里的 `netlify.toml` 已将发布目录设为 `static`。
4. 发布完成后，把静态网站域名填入 Render 的 `FRONTEND_ORIGIN` 环境变量。

## 三、测试

- 先打开 `https://你的代理域名/health`，应看到 `{"ok":true,"service":"chongxiaoman-voice-proxy"}`。
- 再打开静态网站，输入火山引擎 API Key，点击开始通话。
- 浏览器必须允许网站使用麦克风，并使用 HTTPS 域名访问（localhost 除外）。

## 本地开发

需要 Node.js 20 或更新版本：

```bash
npm install
npm start
```

浏览器访问 `http://localhost:8787`。本地 `static/config.js` 保持空字符串即可。

## 当前范围

- 保留原版语音收发、字幕、打断、音频播放和事件显示链路。
- 保留崇小满默认人设与人物循环视频。
- 本部署版关闭了依赖用户本机文件系统的本地文件 Function Calling，因为云端代理无法读取用户电脑文件。
- 声音复刻相关接口未迁移到 Node 代理；当前页面主链路是实时语音对话。
- 本项目没有进行真实火山引擎账号/API Key 的端到端连接测试；部署后需用自己的测试 Key 验证。

## 安全说明

API Key 由浏览器通过 HTTPS 发给代理，代理仅在内存中使用它建立上游连接，不保存到文件或数据库。不要把 API Key 放进 `config.js`、Git 仓库或截图。建议使用权限受限、可撤销的测试 Key。公开演示时应限制静态站点来源，并在测试结束后撤销测试 Key。
