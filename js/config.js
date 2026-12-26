// 崇小满 · 部署配置
//
// 语音代理（Cloudflare Worker）的地址。已部署在自定义域名上：
//
//   https://chongxiaoman.vicapt.top
//
// 为什么不用免费的 xxx.workers.dev：workers.dev 在国内被 DNS 污染，连不上。
//
// 留空 = 与网页同源（本地 `wrangler dev` 时用）。
//
// ⚠️ 这里只放 Worker 地址。火山引擎 API Key 由用户在网页上手动填写，
//    永远不要写进这个文件、提交进仓库或贴进截图。

window.CHONG_WORKER_BASE = "https://chongxiaoman.vicapt.top";
