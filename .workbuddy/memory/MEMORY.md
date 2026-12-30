# Streack 项目长期记忆

## 项目与约定
- 栈流Streack：Minecraft 服务器网站，Astro 5.7 静态站，GitHub Pages（streack.top）；`dist/` 已 gitignore。
- UI：Sober UI（CDN Web Components）。布尔属性必须写 `attr="true"`（裸属性会被抹掉）；`s-page` 的 `dark` 例外。要涟漪反馈用 `<s-icon-button>`；单独 `<s-ripple>` 不会动。
- Git：身份用命令行 `git -c user.name="Neonai" -c user.email="neonai+coding@kdxiaoyi.top" commit`（不写配置）；Conventional Commits + 中文描述；只 add 本次任务文件；不做 push/pull/fetch 等远程操作。

## 代码结构
`public/assets/app/` 分层：
- `frame/`：entry.js / init.js（唯一两个组合根）、dom.js、utils.js、storage.js、fragments.js、init-hooks.js、commands.js、page-config.js、api.js、visibility.js、framework.css
- `component/`：toolbar/、search.js、popups.js、dialog.js、counting.js、video-bg.js、loop-cards.js、selector/
- `config/`：toolbar-presets.js；`page/`：home.js、doc.js、download.js、career.js
依赖方向 `page → component → frame`；旧 `framework.js`、`assets/code/` 已不存在。

## 页面配置与命令
- 唯一数据源是 `<streack>` 标签（Astro 由 FrameworkLayout props 生成，静态 HTML 手写）。`features` 按名动态 import，未声明不下载；`counting` 默认追加；`redirect` 早期跳转。toolbar 配置独立放在 `<template data-toolbar-nav …>`。
- `window.streack.*` 由 api.js 暴露，`window.CopyText` 是兼容别名。`data-cmd="type:param"` → executeCommand；`registerCommand` 可扩展。
- `bindCommandOn` 保留 `data-cmd` 并用 WeakSet 保证幂等；任何 cloneNode / innerHTML 注入后都要重绑，否则克隆件点不动。

## 布局与排版
- BaseLayout → FrameworkLayout → Download/Selector/DocLayout；`temple/` 不参与构建。
- `.content *` 用 `--fs`/`--fl` 调字号，`--fz` 硬覆盖；不要写死 font-size。
- 首栏标题 h1 + PageIcon.astro 图标（`--fs:24px;--fl:42px`）；图标不要塞进标题字符串；Selector 标题用 `set:html`。

## Toolbar
- 品牌 loc / loc-index；`fitToolbarBrand` 三级降级，宽度按全角估算；`setToolbarLoc` 必须 rAF 调度 `fitToolbarBrand`（否则 tooltip 未渲染、宽度误判）。
- 预设表 `config/toolbar-presets.js`，nav 按 id 合并覆写；断点 pc-only `max-width:833px` / mobile-only `min-width:834px`；抽屉用 `grid-template-rows: 0fr→1fr` + transitionend。

## 组件要点
- loop-cards：三段式轨道（前后各一圈克隆）；`cardOffsets` 必须实测；步进按行进方向过滤等价位移、跳转取最近；带过渡归位时先关 transition；进度条用宽度而非 scaleX；样式异步注入后等 `stylesReady()` 再测量；ResizeObserver 防抖重建。`data-speed="0"` = 永不自动滚。
  - 离屏暂停：IntersectionObserver 只当开关，位移与停留计时全在 rAF 内推进，停循环即冻结、回来接着走；阈值 `data-intersect-threshold`（缺省 0.2，写 off 关闭），容器比视口大时退回「盖住视口多少」判定。重建必须先 `disconnect()` 旧观察器 + 用 `_loopGeneration` 代号防止幽灵循环。
  - 停顿模式进度条与卡片同帧起步：`advance()` 里立刻 `stepIndex = nextIndex` + `resetHold()`，hold 计时与 MOVE_MS 滑入并行；切换动作仍只在 `phase==='hold'` 时发生。
  - 进度极小时填充宽度会短于圆角直径 → `.loop-cards-dot-fill` 用 `min-width: calc(var(--dot-min) * var(--loop-dot-size))` 保底一颗圆点；`--dot-min` 只对当前点置 1，否则未激活点里会多出白杠。
  - 视频兼容（仅 `data-type="pausing"`）：摘掉卡片内 `<video>` 的 autoplay、强制 playsinline；**不覆写 `preload`**（原实现强制 metadata，已按用户要求注释掉，沿用页面作者设置）；**只播中间一圈的原始卡片**，克隆件 `cloneCard()` 去 autoplay 且永不播；落地（`settleVideos()`：`normalize()` 之后）才 play，离开时 pause + `currentTime=0` 回 poster；`jumpTo` 也要走 `phase='move'` + 落地归位，保证落地后对齐的必是原始副本。
  - 视频卡片计时 `holdTotal = holdLead + videoMs + holdMs`：lead 阶段（滑入 MOVE_MS / 初始化 0）与 holdMs 走墙钟，**视频段进度由 `video.currentTime` 驱动**（`mediaElapsedMs()` 取各视频 currentTime 最大值、单调不减 `lastMediaMs`），弱网没起播/缓冲卡住时进度条原地等、不会按墙钟空跑把卡片切走；`lastMediaMs >= videoMs - 60` 才算视频段走完，之后才记 `afterStartWall` 按墙钟计 holdMs。时长未知先 `videoWait` 冻结计时，等 `loadedmetadata`/`durationchange` 补上；超时 `VIDEO_META_TIMEOUT`（2s）按无视频兜底。
  - 弱网重试/降级：`attemptPlay` 分类失败 —— `NotAllowedError`/`NotSupportedError` 永久（`blockedVideos` + `failRoundVideo`），AbortError 等瞬态 `scheduleRetry()` 指数退避（`VIDEO_RETRY_BASE_MS=500`~`MAX=4000`）；**play() resolve 不当成功**，由 tick 看到 currentTime 推进才清退避；`v.error` 每轮最多 `load()` 重载 1 次。卡顿检测只在 `armedIndex === stepIndex` 落地后：墙钟 1.2s 没推进且到 `nextRetryWall` → 再 `attemptPlay`；连续 6s（`VIDEO_PLAY_GIVEUP_MS`）没进展 → `dropRoundVideo()` **本轮**降级（保留已走进度 `min(now,holdLead)+min(videoMs,lastMediaMs)`，墙钟轴平移，只补剩余 holdMs，暂停视频；下一轮 `configureHold` 重置 `roundVideoDegraded` 重来）。`canplay`/`canplaythrough` 时停着也 `attemptPlay`，`error` 走 `failRoundVideo`；监听带 `generation` 守卫、`_loopMetaCleanup` 清理。
  - 事件细节：`configureHold` 里无视频卡片 `holdTotal = holdMs`（1s，**不含** lead），只有视频卡片才是 `holdMs+lead+videoMs`。页面启动约 200ms 后 ResizeObserver 首帧回调会触发一次 `initInstance` 重建（`_loopGeneration` +1），会复位进度与视频/重新 new `blockedVideos`；写浏览器测试要等 `_loopGeneration >= 2` 再采样，否则时间轴错位。
  - 视频播放随 `frozen()` 走（暂停按钮 / 切后台 / 出视窗 / noAnimation）→ `syncVideoPlayback()` 在 init、settle、toggle、visibilitychange、setInView 调用；恢复从暂停位置继续；`continuous` 模式完全不接管；内容不足一屏分支直接 play 所有原视频。
- Selector：多实例；`renderLayer(…, autoScroll)` 控制滚动（初始化不滚，重新选择/面包屑回退也要显式 true）；URL 同步仅在设了 id 时启用，`data-selector-history="false"` 用 replaceState。
- 可见性判定统一走 `frame/visibility.js`（`parseThreshold` / `thresholdList` / `isEntryVisible` / `isRectVisible`）：loop-cards 与 fadein 共用，主判据是「目标面积占比进视窗」，目标比视口大时退回「盖住视口多少」。
- fadein：`.fadein` 元素级滚动入场；属性 `data-from`/`data-angle`(0-359，0=从上方来、顺时针)/`data-distance`(长度)/`data-duration`(纯数字按秒)/`data-delay`/`data-easing`/`data-threshold`/`data-once`/`data-stagger`(纯数字按毫秒)，**就近祖先继承**。CSS 只对 `data-fadestatus` 生效 → JS 不跑时内容正常可见（不能改成 `.fadein{opacity:0}`）。达阈值播、**完全离屏**才复位。用独立 `translate` 属性而非 transform，避免覆盖元素自带 transform。跳过 `.loop-cards` 内部元素（克隆件会复制状态）。
  - 动画用 `@keyframes fadein-in` + `animation: … backwards`，**不要改回 transition**：重播靠「摘掉 animation-name 再挂回来」确定性重启，transition 依赖前后计算值不同，值相等时就不动；`backwards` 让延迟期间保持起始态（stagger 才准）；out 态不写 animation 即瞬时落位，不必再靠 `transition: none` 禁过渡；不写 `forwards` → 播完不留动画值、不长期占合成层。
  - 状态三分：**无属性 = 最终态**（首屏元素与「关掉动画」的降级路径都停在这里）/ `out` = 起始位隐藏 / `in` = 播放。所以 JS 里必须有 `shown` WeakSet：观察器对每个目标都会立刻投递一次初始回调，只按属性判断会把首屏元素误当成「还没播」而写上 `in`，@keyframes 会当场重播一遍（transition 时代这步碰巧无害）。

## Markdown 管线
- `src/content/**.md` → catch-all `[...slug].astro` + DocLayout；`src/plugins/rehype-doc.mjs` 提供锚点、链接糖、代码复制、callout、复选框、注释合并。
- 改插件后必须 `rm -rf .astro node_modules/.astro node_modules/.vite` 再 build；标题 id 需插件自生成；模板内容用 raw 字符串节点；模板区注释写 `{/* */}`。

## 搜索 / Sitemap
- `summary.js` 扫 dist HTML 生成 `search-suggestion.json`（需先 build）；名单 `.summaryignore` 按网站路径匹配，`!` 排除。
- sitemap 分片，customPages 扫 public/ 下 HTML，排除 includes 与 archived。

## 构建
- 调试：`npm run build`（= astro build），public/ 资源原样复制，便于排查；`npm run dev` 同样不压缩。
- Release：`npm run build:release` = `npm run build && node tools/minify-public.mjs && node tools/insert-copyright.mjs`；CI 与 `.vscode/tasks.json` 的 summary 任务都用它，`Execute Astro Server` 仍走 dev。前者把 dist 中来自 public/ 的 JS/CSS 用 esbuild 压缩、移除全部原注释后只保留一行版权头；后者给 dist 下所有 HTML/CSS/JS 开头插入版权注释（覆盖 Astro 自己生成的 CSS）。版权文案统一在 `tools/license-header.mjs`；两个脚本的 `--check` 可校验产物是否最新。
- Astro 默认 `compressHTML: true`；src 打包的 CSS/JS 由 Vite/esbuild 压缩。public/ 图片/HTML/JSON 不在压缩脚本范围内。
- public/ 或外链 `<script>` 必须加 `is:inline`；slot 属性冲突用 `display:contents` 包裹；查产物前先 build（public 透传会留旧文件）。
