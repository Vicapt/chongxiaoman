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

> ⚠️ **改完 worker.js 一定要重新 `wrangler deploy`。**
> 网页是 git push 立刻生效，Worker 不是 —— 漏部署的话线上跑的还是旧版。
> 踩过的坑：`audio.input.format` 的字段名要从 `sample_rate` 改成 `rate`，
> 这个修复当时只提交了代码、没部署 Worker，结果模型完全听不见老人说话
> （打招呼走的是文本通道，所以照样能听见，一度查不出问题）。
> 排查这类问题时，先去「对话记录」里看 `session.create` 的 JSON：
> 字段名不对，就说明线上 Worker 是旧版。

### 首次部署 / 换机器

```bash
npm install -g wrangler
wrangler login --device     # 国内网络用 --device，普通登录的 localhost 回调回不来
wrangler deploy
```

`--device` 会打印一个网址和一个验证码，去那个网址输码授权就行。

## 密钥怎么从「外面」传进来

嵌网页（比如小程序原型里用 iframe 开我们的页面）时，密钥写在宿主的 HTML 里，
两种方式都支持，**都不需要把密钥写进仓库**。

### 方式一：父页面 postMessage（推荐，密钥不出现在任何 URL 里）

我们的页面加载完会往父页面发一条 `{type:"chongxiaoman:ready"}`，
父页面收到后把密钥发回来即可：

```js
// 宿主页面的 HTML 里
<iframe id="f" src="https://vicapt.github.io/chongxiaoman/?mode=call"></iframe>
<script>
window.addEventListener("message", function (e) {
  if (e.data && e.data.type === "chongxiaoman:ready") {
    e.source.postMessage(
      {type: "chongxiaoman:set-key", key: "在这里写你的 API Key"},
      "*",
    );
  }
});
</script>
```

收到密钥后：填进输入框 → 存进本地 → 自动连上 → 直接进入通话页。

### 方式二：链接参数 `?key=`（兜底）

```
https://vicapt.github.io/chongxiaoman/?mode=call&key=你的APIKey
```

读取后**立刻把地址栏擦掉**（只保留 `?mode=call`），密钥不会留在浏览器历史记录里。

### 另外两种

- **本地私有配置**：`js/config.local.js`（在 `.gitignore` 里，只在这台机器上有），
  写 `window.CHONG_LOCAL_API_KEY = "..."`，本地开发时自动填好，不用手输。
- **浏览器 localStorage**：在页面上填一次就一直有效（跨站 iframe 按顶层站点分区）。

## 直接进「正式使用」并自动连上（\?mode=call）

老人不该每次都点「开始通话」。带这个参数打开，就是**直接进正式使用模式并自动连上**：

```
https://vicapt.github.io/chongxiaoman/?mode=call
```

- 本地有 Key → 直接进全屏通话页，自动连接、自动开麦；
- 本地没 Key → 回到管理台，提示「请先填一次火山引擎 API Key，之后打开就直接进入通话」，
  填完一次以后，每次进来都是直接通话（这个选择会记在本地）。

不带参数时：上次选过「正式使用」的，这次进来也会自动进，并且有 Key 就直接连上。

给小程序原型 / 微信里点外链用。iframe 记得加 `allow="microphone; autoplay"`。

## Key 存在哪、会不会丢

- **存在浏览器本地**（`localStorage`，键名 `seeduplex_demo_api_key`），
  输入框一有内容就写进去，刷新、关掉浏览器、重启手机都还在；页面里不用再填第二次。
- 所有本地存储访问都走了安全包装（`storage.get/set/remove`）：
  小程序 webview、跨站 iframe、无痕模式里 localStorage 可能被禁用（`SecurityError`），
  以前是裸调用，一抛异常整个页面就崩、Key 也存不住；
  现在自动退到内存，页面照常能用，并提示「这个浏览器不让保存密钥，刷新后需要重新填一次」。
- **注意分区**：跨站 iframe 里的 localStorage 按「顶层站点」分区 ——
  在微信里打开存的是微信那份，直接用浏览器打开存的是浏览器那份，两边不互通。
- Key 永远不写进 `js/config.js`、不提交仓库、不出现在页面上（输入框是遮罩显示）。

## 两种使用模式

管理台右上角有一个 **「进入正式使用」** 按钮，一键切换：

- **管理台**：左边是参数设置，右边是通话页 + 对话记录，给调试和演示用。
- **正式使用**：整屏只有小满的头像、字幕和几个大按钮，没有设置项、没有对话记录，
  像视频通话一样。右上角有「退出正式使用」回到管理台。切换状态记在浏览器本地。

正式使用模式下 API Key 从本地缓存读回（管理台填过一次就不用再填）。

## 手机上踩过的两个坑

- **API Key 粘贴不了**：手机的「安全键盘」对密码框（`type=password`）一律禁掉粘贴，
  长辈贴不进去。输入框已改成普通文本框，遮罩交给 CSS，旁边加了「粘贴」按钮。
- **头像一片空白**：部分手机浏览器不让视频自动播放。现在视频带 `poster`，
  容器还有一层静态图兜底，视频放不出来也有头像（`assets/zhayanv2-poster.png`）。

## 待机唤醒（老人反应慢的解法）

老人说话慢、反应慢，通话一断就退回主界面等于把上下文丢了。所以整个通话分成三个阶段：

| 阶段 | 页面表现 | 麦克风 | 声音会不会触发 |
| --- | --- | --- | --- |
| **通话中**（live） | 通话页，头像 + 字幕 | 开 | 会（正常对话） |
| **待机**（standby） | 仍是通话页，显示「待机中 · 我在听」 | 开着，一直在听 | **会**，自动接回上一轮对话 |
| **已退出**（idle） | 回到主页 | 关 | **不会**，必须手点「开始通话」 |

具体做法：

1. 通话断开后**留在通话页**，不弹回主界面。麦克风继续开着，页面显示「待机中 · 我在听」。
2. 本地做能量检测（VAD），判断有没有人在说话。阈值按老人音量调低过
   （下限 0.006、噪声底 2.6 倍、连续 3 帧）。
3. 检测到人声就自动重连，并把 session.id 带回去 —— 服务端默认保留最近 20 轮问答，上下文接得上。
4. 唤醒那句话本身会先补发到新会话头部（最多留 1.5 秒），模型才知道老人到底说了什么，
   而不是只听见一段空白。
5. 待机期间所有提示都是不遮屏的轻提示，**不用模态弹窗** —— 弹窗会把老人的操作挡在门外。

### 挂断键就是退出键

只有一个挂断键（红色）。点它 = 真的结束这次通话：关麦克风、停掉唤醒监听、回主页。
退出之后即使有声音也**不会**自动触发，必须手点「开始通话」。

待机**不是**挂断出来的，而是「没挂断、只是长时间没声音」时自动进入的状态：

- 上游因为长时间没交互自己断开 → 进待机，留在这一页，麦克风继续开着等下一声。
- 待机期间再次断开 → 仍然待机，不回主页。
- 待机期间点挂断 → 真退出，回主页。

代码里用 `callPhase`（idle / live / standby）区分这三个阶段，
用 `userEndedCall` 区分「用户主动挂断」和「上游自然断开」——
只有后者才进待机。`enterWakeListening()` 只在 standby 阶段生效，
这就是「退出后声音不再触发」的实现方式。

## 网页 ↔ Worker 的协议

一条 WebSocket（`wss://chongxiaoman.vicapt.top/voice`），JSON 走控制，**二进制帧走 PCM 音频**。

浏览器 → Worker：

| 消息 | 说明 |
| --- | --- |
| `{type:"start", api_key, config}` | 第一条，必须带 API Key |
| `{type:"update", config}` | 改配置（音色 / 语速 / 响度 / 位置…） |
| `{type:"text", text}` | 打招呼事件（上游 `speech_text_buffer.commit`），小满开口用 |

### 打招呼为什么用 speech_text_buffer.commit

火山引擎有专门的「打招呼」事件（原 S2S 协议叫 SayHello）：文本直接送去做 TTS，
模型不用等老人先说话。所以新会话接通后小满会先开口说一句开场白（文案在设置面板里可改，
也可以用「接通时让小满先开口」开关关掉）。

注意这个事件是 TTS 直出，模型并不知道自己说过这句，所以系统提示词里写明了
「接通时系统已替你说过一句开场白，别再重复自我介绍」。
| `{type:"commit"}` | 强制判停 |
| `{type:"cancel"}` | 真人持续说话时，掐掉小满当前这一轮回答（转成上游 `response.cancel`） |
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

## 上行节奏：节拍器放在 Worker 这一侧

官方《接入必读》写得很死：

> 音频分片建议以 20 ms 为单位（16k/int16 格式下每包 640 字节），
> 并**严格按照实时音频流的节奏发送，发送速率偏离实际节奏（过快或过慢）都将触发服务端错误**。

浏览器里的 `setTimeout` 有几毫秒抖动，页面一卡（播音、opus 解码、刷新界面）
还会出现上百毫秒的空洞。实测发到上游的到达间隔：均值 20.09ms、
标准差 2.95ms、最小 17ms、偶尔一帧 106ms。

所以 `worker.js` 里加了一个节拍器：浏览器发来的 PCM 先在 Worker 攒着，
由 Worker 不早不晚、每 20ms 整整齐齐发一包 640 字节给上游；
落后了就重新对齐，绝不把积压的帧一次性灌出去（突发＝过快＝服务端报错）。

另外官方还要求「模型依赖上行音频流保活」：客户端不再发音频时要发
`input_audio_mute.commit`。我们改成**永远按 20ms 发包**（没有麦克风时发静音），
所以不用静音事件，上游也不会因为收不到音频而超时。

## 几个按官方文档对齐的地方

- **`extension` 的形状**：官方《接入必读》说 `extension` 里放 `asr / tts / dialog`，
  模型专属参数（联网搜索、音乐、主动开口）统一放 `extension.dialog.extra`。
  「主动开口」以前放在 `extension.extra`（老 S2S 的位置），现在挪到文档位置，
  旧位置也保留一份 —— 服务端不认识的字段会直接忽略，两边都放最稳。
- **上行节奏**：见下一节，节拍器放在 Worker。
- **麦克风电平**（官方参考值，页面上暂时没有 dBFS 指示）：
  人声 RMS 推荐 **-31.7 ~ -23.9 dBFS**（中心 -27.6，最低准入 -37），
  背景噪声 **≤ -50 dBFS、SNR 20~30 dB**。

## 断了不许把电话弄丢

### 血案：是我们自己把线剪了

以前 Worker 里给上游握手挂的是 `AbortSignal.timeout(20000)`，
本意是「握手别卡死」。但那个定时器在 20 秒后照样触发，
把**已经建立好的 WebSocket 一起掐掉**。

带时间戳的日志把这件事钉死了：

```
recv start        11:08:34.914
upstream closed   11:08:54.914   code=1006  没有 Close 帧
fetch 开始 → 连接被掐的间隔：20000, 20000, 20000, 20000, 20000 ms
```

所以每通电话每 20 秒必断一次，症状就是「小满话说到一半突然停住」，
而且服务端**一条 error 事件都不会给**（官方那些错误码一条都不沾边，
因为根本不是服务端的问题）。

修法：握手超时改成手动 `AbortController` —— 只有握手 20 秒还没完成才 abort，
握手成功就永远不中止。

### 现在的两层保险

1. **Worker 自己接回去**（`worker.js`）：万一上游真的断了（真·网络问题），
   代理立刻用同一把 Key 重连，并把上一次的 `session.id` 带回去
   （服务端保留最近 20 轮问答），所以对话能接着来；
   浏览器这一侧全程不感知，页面也不会重连。最多试 6 次，每次间隔递增。
2. **浏览器侧兜底**（`js/app.js`）：万一浏览器↔代理这条也断了，
   页面会自己重连（同样带 `session.id` 续上下文），连着三次都接不上
   才退回待机，等老人开口再唤醒。

打断时**不再给上游发 `response.cancel`** —— 上游对这个事件敏感，
有把整条会话带崩的风险。改成只在本地停止播报、丢掉上游补发的残音，
让上游把那句话自然说完。

## 打断策略：只有「真人在持续说话」才打断小满

以前只要上游说「检测到有人开口」（`conversation.item.input_audio_transcription.started`），
页面就立刻停掉小满的播报。电视声、咳嗽、门响都会触发，结果小满的回答常被半句掐掉。

现在的做法是**待确认窗口**（`js/app.js`）：

1. 上游报「有人开口」→ 先开一个 1.8 秒的窗口，**不停播**；
2. 两条证据要**同时**成立才算真人在说话：
   - 上游转写出了字（≥ 3 个字）；
   - 本地麦克风这边，同一句话里的人声累计 ≥ 600 毫秒（允许句中停顿，
     安静超过 800 毫秒才算这句话说完、重新计时）；
3. 两条都成立 → 停播、丢掉上游还在补发的音频，并给上游发 `response.cancel`；
4. 窗口期内没确认 → 当作噪声放过：小满把话说完，用户说的话照样显示在字幕和问答卡片里。

本地的「人声」判定用自适应噪声底：取最近一秒多里比较安静的那一截（20% 分位）当门槛，
所以电视底噪、风扇、街上车声会把门槛抬起来挡掉自己，而说话声不会把自己的门槛顶高。
另外，上游没报「语音起点」时，本地再吵也不会打断 —— 孤立噪声永远停不掉小满。

阈值都在 `js/app.js` 顶部：`BARGE_IN_MIN_CHARS`（默认 5 个字）/
`BARGE_IN_SPEECH_MS`（默认 900 毫秒）/ `BARGE_IN_GRACE_MS`（1800 毫秒）。
嫌太灵敏就往大调，嫌抢不到话就往小调。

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

## 崇小满的人设

系统提示词在设置面板的 **「崇小满对话设定」** 里，可以直接改，改完存本地（刷新不丢，
默认提示词有版本号，更新后老用户会自动换新）。

当前默认提示词约 600 字 —— 提示词每次建连和每次改配置都要重发一遍，写长了就是白烧额度。要点：

- **闲聊拉家常**：亲切温暖，像家里人，可用「呀」「呢」「咱们」，但不撒娇、不叠词。
- **给建议做分析**：专业严谨，先把问题说清再给可执行方案，不说「多沟通」这类空话。
- 祖孙沟通问题按四步法（说事实不批评 → 谈感受不埋怨 → 讲需要不指责 → 提请求不命令）给话术。
- 课程口径按十节课（总览 / 手机风波 / 催吃饭 / 催作业 / 做家务 / 摔碎碗 / 报兴趣班 /
  当众才艺 / 整理书包 / 毕业典礼），主持人小龚老师（1—5 课）、小裴老师（6—10 课），
  数字人专家崇媛媛老师。

**开场白**单独配在「小满开场白」里，用的是上游的打招呼事件，所以小满接通就会先开口，
不用等老人先说话。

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


## 排查记录：模型听不见声音的几个坑

音频上行这条链路断过一次，表现是「打招呼能听见，但说什么都没反应」。三个原因叠在一起：

1. **节拍器回调写错**：`scheduleNextInputAudioFrame()` 里把 `setTimeout` 的回调写成了自己，
   结果整通电话只发出去了**一帧** 20ms 音频。回调必须是 `sendNextInputAudioFrame`。
2. **配置没送到 Worker**：前端把配置平铺在 `start` 报文顶层，Worker 按 `msg.config` 取，
   拿到的是空对象 —— 人设（instructions）、`session.id`（接续上下文）、音色语速全丢。
3. **音频发早了**：上游要求收到 `session.created` 之后才能上传音频，
   早到的 `input_audio_buffer.append` 会被丢掉。现在用 `upstreamReady` 拦着。

排查这类问题最快的办法：管理台「交互事件」里看 `↑ input_audio_buffer.append` 的
`chunk_nums` —— 正常是每秒 50 帧上下；一直停在 1 就是节拍器没在跑。
页面上也加了看门狗：连上 3 秒内一帧都没发出去会直接提示。

## 本地怎么验证整条链路（不用真实 Key）

这条链路可以完全离线验：用一个假上游 WebSocket 服务顶替火山引擎，
再用 Chrome 的 `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=xx.wav`
喂一段假麦克风音频，然后断言：

- 假上游收到的 `input_audio_buffer.append` 帧数与浏览器发出的相等（音频没在路上丢）；
- 解出来的 PCM 的 RMS 不为 0（麦克风真的在出声）；
- 音频第一帧的时间晚于 `session.created`（没抢跑）；
- `session.create` 里的 `instructions` 非空、`session.id` 按预期带上；
- 页面上出现 Q/A 卡片和字幕。
