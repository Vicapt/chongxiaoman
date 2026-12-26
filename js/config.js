// 崇小满 · 部署配置
//
// 把下面这一行改成你部署到 Cloudflare Workers 之后的地址，例如：
//
//   window.CHONG_WORKER_BASE = "https://chongxiaoman-voice.你的子域.workers.dev";
//
// 留空 = 与网页同源（本地 `wrangler dev` 时用）。
//
// ⚠️ 这里只放 Worker 地址。火山引擎 API Key 由用户在网页上手动填写，
//    永远不要写进这个文件、提交进仓库或贴进截图。

window.CHONG_WORKER_BASE = "https://chongxiaoman.vicapt.top";
