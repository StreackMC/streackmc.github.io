/**
 * loop-cards —— 卡片轮播 / 循环滚动组件
 *
 * 容器上的配置属性（全部可选，括号内为缺省）：
 *
 *   data-orientation   "horizontal" | "vertical" | "reverted-horizontal" | "reverted-vertical"
 *                      轮播方向（缺省 horizontal）；reverted-* 表示内容移动方向相反
 *
 *   data-type          "continuous" | "pausing"（缺省 continuous）
 *                      · continuous —— 连续无缝滚动，data-speed 为**速度倍率**（缺省 1，基准 1.2px/帧）
 *                      · pausing    —— 每切换一张后停顿片刻，data-speed 为**停顿秒数**
 *                                      （缺省 2 秒；支持小数，精度到毫秒，多余位数直接舍弃）
 *                      ⭐ 语法糖：data-speed="0" → **永不自动滚动**（两种模式通用），
 *                         此时「暂停 / 继续」按钮无意义、不予渲染；上一张 / 下一张与
 *                         进度点照常可用（即变成纯手动的轮播）
 *
 *   data-controller-type  "" | "step" | "progress" | "step-pause"（缺省空 = 不渲染控制器）
 *                      · step        上一张 / 下一张 两个玻璃按钮
 *                      · step-pause  在 step 基础上多一个暂停 / 继续按钮
 *                      · progress    胶囊进度条（对应各卡片的点，当前点展开为进度条）
 *                                    + 暂停 / 继续按钮
 *                      · ⚠️ data-type="continuous" 时没有「当前卡片」概念、进度条无意义，
 *                         因此**任何 controller-type 都只渲染暂停 / 继续按钮**
 *                         （若又关闭了自动滚动，则连它也不渲染 → 整个控制器不出现）
 *
 *   data-controller-pos    "left"|"center"|"right" + "top"|"bottom"（缺省 right-bottom）
 *                          （如 "left-top"、"center-bottom"、"right-top"）
 *
 *   data-controller-overlap "true" | "false"（缺省 false）
 *                          false —— 控制器参与布局、把容器撑开，不与卡片重叠
 *                          true  —— 控制器绝对定位于上表六方位之一，叠在卡片上
 *
 *   data-intersect-threshold  "0" ~ "1" | "off"（缺省 0.2）
 *                          「进视窗多少才算在播」——按容器的面积占比计（0.2 = 容器的
 *                          宽 / 高有 20% 进了视窗）。只有**自动**动作受它约束（连续滚动、
 *                          定时切换）；手动上一张 / 下一张 / 进度点任何时候都能用。
 *                          写 0 = 露出一点就播；写 off / none / false = 关掉这个机制（离屏照播）
 *
 * 初始化时生成的结构：
 *   .loop-cards[data-*]
 *     ├ .loop-cards-viewport > .loop-cards-track > 前导克隆 ×N + 卡片 ×N + 尾部克隆 ×N
 *     └ .loop-cards-controller > .loop-cards-btn ×N (+ .loop-cards-progress > .loop-cards-dot ×N)
 *
 * 其它行为：
 *   · 卡片内容不足一屏（含相等）时居中显示、不滚动，控制器也不渲染 ——
 *     判定用 轨道内容尺寸 vs 视口可用尺寸（+1px 容差），见 initInstance 内注释
 *   · 测量严格等到「样式表就绪 + 字体就绪」之后再做（stylesReady / document.fonts.ready）：
 *     否则量到的是**未套样式的裸 DOM**（卡片纵向堆叠），会被误判成「内容不足一屏」
 *     而静止不动 —— 表现为「要手动 resize 窗口才开始轮播」
 *   · 容器尺寸变化由 ResizeObserver 捕获并防抖重建：既覆盖不伴随 window resize 的
 *     布局变化，也覆盖容器从 display:none 变为可见（因此放进可折叠容器也能自动恢复）
 *   · 垂直轮播需调用方给容器限定高度，否则视口被卡片撑满、永远「不足一屏」而不滚动
 *   · 「上一张 / 下一张」跨过首尾时是**无缝**的（停顿模式）：轨道是三圈重叠，
 *     越界时照样滑动一张（前导 / 尾部克隆就在旁边接着），滑动结束后再把位移
 *     瞬间拉回规范值 —— 那一刻视口内画面与原来完全一致，所以看不见。
 *     ⚠️ 两个前提：① 这次归位必须**不带过渡**，否则会看见整条轨道倒着滑回开头；
 *     ② 越界那一步的落点必须按**行进方向**挑（directedStepOffset），只看距离的话
 *        「反向的等价落点」有时更近，会往回滑 —— 见该函数的说明。
 *   · 卡片宽度**不必相等**（宽度通常由内容决定）：所有对齐位置都用实测的卡片位置
 *     计算，不假设均匀步长
 *   · reverted-* 的语义是「卡片沿反向行进」：布局与阅读顺序不变，只是内容朝
 *     另一侧移动；因此「下一张」在 reverted 下对应索引递减（视觉与进度点始终一致）
 *   · window.streack.flag.noAnimation 为真时整体不动画
 *   · data-speed="0"（关闭自动滚动）时连 rAF 循环都不启动：位移只在手动操作时改变
 *   · 离屏即停：IntersectionObserver 只当「开关」，位移与停留计时一律在 rAF 里推进，
 *     停掉循环就等于冻结；重新进视窗后从冻结点接着走（进度不丢、也不补跳），
 *     判定阈值见 data-intersect-threshold。手动操作不受影响 —— 离屏时点进度点照样切
 *   · 停顿模式的进度条与卡片**同时**起步：切换一开始，当前点就挪到目标卡片并清零，
 *     停留计时与 MOVE_MS 的步进动画并行（旧行为是等动画落地才重新计时，观感很迟钝）
 *   · 进度条填充宽度小于自身高度时保底是一颗圆点（否则细条状根本没有圆角）
 *   · 视频兼容（仅 data-type="pausing"）：卡片里放 <video> 即可，组件接管播放 ——
 *       - 卡片滑到当前位置（步进动画落地后）才 play()，离开时 pause + 回到 0（回到 poster）；
 *         没轮到的一律停在 poster，不会自己播起来（写了 autoplay 也会被摘掉）
 *       - 轮到自己时这一轮的停留时长 = 原 data-speed 的等待时长 + 滑入 MOVE_MS + 视频时长；
 *         但**视频段的进度由媒体时间（currentTime）驱动**而不是墙钟：弱网没起播 / 缓冲卡住时
 *         进度条停在原地等（视频播完才开始按墙钟计原本的等待时长），不会空跑把卡片切走
 *       - 弱网重试：play() 失败分永久/瞬态（自动播放策略、源不支持 → 拉黑并本轮降级；
 *         AbortError 等 → 退避重试）；媒体时间 1.2s 没推进就重试 play()，数据到位
 *         （canplay / canplaythrough）也会再试；连续 6s 没进展则**本轮**降级为普通卡片
 *         （保留已走进度、补完剩余等待时长），下一轮轮回来重新尝试
 *       - 视频时长未知（metadata 未到）时先冻结进度等 loadedmetadata，2s 超时兜底；
 *         时长以 video.duration 为准，不依赖 'ended' 事件（写了 loop 也照样一轮切走）
 *       - 只播中间一圈的原始卡片；克隆件里的 <video> 去掉了 autoplay（不改写 preload，
 *         沿用页面自己的设置），永远不主动播放
 *       - 卡片里多个 <video> 会一起播，时长取其中最长的那个，进度取最靠前的那条
 *       - 连续滚动模式（continuous）没有「当前卡片」概念，不接管视频
 *       - 内容不足一屏（不轮播）时，停顿模式下卡片里的视频直接播放
 *   · 页面切到后台（document.hidden）暂停，回到前台继续
 *   · 视口带 pointer-events:none（卡片不拦截点击）；需要卡片可点就删掉该样式
 *   · 样式由 component/loop-cards.css 自动注入，页面无需手写 <link>
 */

import { bindCommandOn } from '../frame/commands.js';
import { isEntryVisible, parseThreshold, thresholdList } from '../frame/visibility.js';

const STYLE_HREF = new URL('./loop-cards.css', import.meta.url).href;

/** 图标路径（24×24 实心，颜色随 currentColor） */
const ICONS = {
  left: 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z',
  right: 'M8.6 16.6 10 18l6-6-6-6-1.4 1.4L13.2 12z',
  up: 'M7.4 15.4 6 14l6-6 6 6-1.4 1.4L12 10.8z',
  down: 'M16.6 8.6 18 10l-6 6-6-6 1.4-1.4L12 13.2z',
  pause: 'M8 5h3v14H8zM13 5h3v14h-3z',
  play: 'M8 5l11 7-11 7z',
};

/** 四种方向 → { 轴, 位移符号 }：dir=-1 表示内容向负方向移动（左/上） */
export const ORIENTATIONS = {
  'horizontal': { axis: 'x', dir: -1 },
  'reverted-horizontal': { axis: 'x', dir: 1 },
  'vertical': { axis: 'y', dir: -1 },
  'reverted-vertical': { axis: 'y', dir: 1 },
};

/** 步进动画时长（ms）—— 与 JS 写入的 CSS transition 共用此常量 */
const MOVE_MS = 520;

/** continuous 模式的速度基准（px/帧） */
const SPEED_BASE = 1.2;

/** 停顿模式的缺省停留时长（秒） */
const HOLD_DEFAULT_SEC = 2;

/** 等视频 metadata（时长）的最长时间（ms）；超时按「没有视频」处理，免得卡片永远不前进 */
const VIDEO_META_TIMEOUT = 2000;

/** 弱网重试：退避间隔的起点 / 上限（ms）；按重试次数翻倍 */
const VIDEO_RETRY_BASE_MS = 500;
const VIDEO_RETRY_MAX_MS = 4000;

/** 媒体时间多久没推进（墙钟，仅可见未冻结时累计）就触发一次重试（ms） */
const VIDEO_STALL_RETRY_MS = 1200;

/**
 * 媒体时间连续多久没推进就放弃本轮的视频段（ms）：
 * 按「已走进度 + 剩余 holdMs」继续走完并切下一张，免得弱网把轮播卡死。
 * 只在**本轮**降级 —— 下一轮轮回来会重新尝试播放
 */
const VIDEO_PLAY_GIVEUP_MS = 6000;

/** 生成卡片的克隆副本（停顿模式下不加载视频正文、不自动播 —— 克隆件永远只显示 poster） */
function cloneCard(card, isPausing) {
  const node = card.cloneNode(true);
  if (isPausing) {
    node.querySelectorAll('video').forEach((v) => {
      v.removeAttribute('autoplay');
      v.autoplay = false;
      // 保留 <source> + poster：视频元素的固有尺寸来自元数据 / poster，
      // 删掉源会让克隆件塌成默认的 300×150，跟原始卡片对不上就露馅了
      // 不改写 preload：沿用页面作者在 <video> 上自己写的值
      // if (v.preload !== 'none') v.preload = 'metadata';
    });
  }
  return node;
}

/**
 * 注入组件样式表，并返回「就绪」Promise（同一份只注入、只等一次）
 *
 * ⚠️ 必须等它就绪再测量：样式表是异步到达的，在此之前布局还是「裸 DOM」——
 * 轨道尚未成为 flex 行、卡片在纵向堆叠，测出的尺寸会被误判成
 * 「内容不足一屏」→ 组件静止不滚动，要手动 resize（触发的重建那时样式已就位）才恢复。
 */
let _stylesReady = null;
function stylesReady() {
  if (_stylesReady) return _stylesReady;
  _stylesReady = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = STYLE_HREF;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => {
      console.warn('[streack-app/plugins.loop-cards] 组件样式加载失败，将以裸 DOM 继续：', STYLE_HREF);
      resolve();
    }, { once: true });
    document.head.appendChild(link);
  });
  return _stylesReady;
}

/**
 * 秒 → 毫秒：精度到毫秒，多余位数直接舍弃（1.2345 → 1234）
 * @param {number|string} sec
 * @returns {number} 非法或 ≤0 时返回 0
 */
export function secondsToMs(sec) {
  const n = Number(sec);
  return Number.isFinite(n) && n > 0 ? Math.floor(n * 1000) : 0;
}

/**
 * 取「上一张 / 下一张」按钮的箭头方向
 * 正向模式（内容向左/上移动）时：上一张指反方向、下一张指正方向；reverted 时对调
 * @param {{axis: string, dir: number}} cfg
 * @param {boolean} forward 是否为「下一张」
 * @returns {string} ICONS 的键名
 */
export function resolveArrow(cfg, forward) {
  const positive = cfg.dir < 0 ? forward : !forward;
  if (cfg.axis === 'y') return positive ? 'down' : 'up';
  return positive ? 'right' : 'left';
}

/**
 * 决定控制器要渲染哪些部件
 * · 未设 controller-type → 完全不渲染
 * · data-type="continuous" → 没有「当前卡片」概念、进度条无意义，任何类型都只渲染暂停按钮
 * · data-type="pausing" → 按 controller-type 渲染（step / step-pause / progress）
 * · 关闭自动滚动（data-speed="0"）→ 「暂停 / 继续」没有可暂停的对象，不渲染；
 *   连续模式下它又是唯一的部件，于是整个控制器都不渲染
 * @param {boolean} isPausing
 * @param {string} ctrlType
 * @param {boolean} [autoScroll=true] 是否自动滚动
 * @returns {{ render: boolean, step: boolean, toggle: boolean, progress: boolean }}
 */
export function resolveController(isPausing, ctrlType, autoScroll = true) {
  const none = { render: false, step: false, toggle: false, progress: false };
  if (!ctrlType) return none;
  if (!isPausing) {
    return autoScroll
      ? { render: true, step: false, toggle: true, progress: false }
      : none;
  }
  return {
    render: true,
    step: ctrlType === 'step' || ctrlType === 'step-pause',
    toggle: autoScroll && (ctrlType === 'step-pause' || ctrlType === 'progress'),
    progress: ctrlType === 'progress',
  };
}

/**
 * 取「与当前位置最近的等价位移」—— 方向不限，用于点击进度点跳转（跳转只要最短动画）
 *
 * 轨道是三段式（前导克隆 + 原始卡片 + 尾部克隆），内容以 span 为周期重复，
 * 因此相差 span 整数倍的位移**画面完全相同**。
 * @param {number} current 当前位移
 * @param {number} target 目标卡片相对「中间一圈」的规范位移
 * @param {number} span 一个周期的跨度
 * @returns {number}
 */
export function nearestOffset(current, target, span) {
  let best = target;
  for (const cand of [target - span, target, target + span]) {
    if (Math.abs(cand - current) < Math.abs(best - current)) best = cand;
  }
  return best;
}

/**
 * 取「朝指定方向的那一个等价位移」—— 用于上一张 / 下一张
 *
 * ⚠️ 步进**必须**限定方向，不能只挑最近的：跨过首尾时，目标卡片在轨道上同时存在
 * 「向前一整圈的落点」与「倒退一整圈的落点」，两者画面相同，但只有一个是正常的
 * 续接方向。若只看距离，当「末张卡片的占位 < 整圈的一半」时，反向那个反而更近 ——
 * 于是「下一张」会朝反方向滑（表现为滚回开头）。卡片宽度不等时尤其容易踩到。
 * @param {number} current 当前位移
 * @param {number} target 目标卡片相对「中间一圈」的规范位移
 * @param {number} span 一个周期的跨度
 * @param {number} sign 期望的位移方向（+1 内容正向移动 / -1 反向）
 * @returns {number}
 */
export function directedStepOffset(current, target, span, sign) {
  let best = null;
  for (const cand of [target - span, target, target + span]) {
    const d = cand - current;
    if (d !== 0 && d * sign <= 0) continue;              // 方向不对的等价落点直接排除
    if (best === null || Math.abs(d) < Math.abs(best - current)) best = cand;
  }
  return best === null ? target : best;
}

/**
 * 生成按钮元素
 * 用 Sober 的 <s-icon-button>：其模板自带 `<s-ripple attached="true">`，
 * 因此天然具备涟漪点击反馈（自定义 <button> 需自行触发 ripple，见 Sober 源码）。
 * 图标颜色交给 Sober 的主题变量自动适配亮 / 暗。
 */
function makeButton(role, iconName, label) {
  const btn = document.createElement('s-icon-button');
  btn.className = 'loop-cards-btn glass';
  btn.dataset.role = role;
  btn.tabIndex = 0;
  btn.setAttribute('role', 'button');
  btn.setAttribute('aria-label', label);
  btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[iconName]}"/></svg>`;
  return btn;
}

/** 生成胶囊进度条（每个卡片一个点，第一个点先激活展开） */
function makeProgress(count) {
  const box = document.createElement('div');
  box.className = 'loop-cards-progress glass';
  for (let i = 0; i < count; i++) {
    const dot = document.createElement('span');
    dot.className = 'loop-cards-dot';
    if (i === 0) dot.dataset.active = 'true';
    dot.innerHTML = '<span class="loop-cards-dot-fill"></span>';
    box.appendChild(dot);
  }
  return box;
}

/** 初始化全部 .loop-cards 容器 */
export function initLoopCards() {
  document.querySelectorAll('.loop-cards').forEach((container) => {
    initInstance(container);
    observeResize(container);
  });
}

/** 初始化单个容器 */
function initInstance(container) {
  // 重复初始化（resize）前先停掉上一轮的循环与计时
  if (container._loopRaf) cancelAnimationFrame(container._loopRaf);
  if (container._loopTimer) clearTimeout(container._loopTimer);
  container._loopRaf = 0;
  container._loopTimer = 0;
  // 上一轮的可见性观察器必须立刻断开：它的闭包攥着上一轮的 track 与运行状态，
  // 在本次测量完成前若它回调，会把上一轮的 rAF 循环重新拉起来（幽灵循环）
  if (container._loopIntersectObs) {
    container._loopIntersectObs.disconnect();
    container._loopIntersectObs = null;
  }
  // 上一轮绑在视频上的「时长就绪」监听也摘掉（回调闭包攥着上一轮的运行状态）
  if (container._loopMetaCleanup) {
    container._loopMetaCleanup();
    container._loopMetaCleanup = null;
  }
  // 换代号：测量是异步的（等样式表 + 字体），这期间可能又发起一次初始化 ——
  // 过期的那一轮看到代号变了就直接收手，避免两个循环 / 两个观察器并存
  const generation = (container._loopGeneration = (container._loopGeneration || 0) + 1);

  const orientation = container.dataset.orientation || 'horizontal';
  const cfg = ORIENTATIONS[orientation] || ORIENTATIONS.horizontal;

  const isPausing = container.dataset.type === 'pausing';
  const ctrlType = container.dataset.controllerType || '';
  const ctrlPos = container.dataset.controllerPos || 'right-bottom';
  const ctrlOverlap = container.dataset.controllerOverlap === 'true';

  // data-speed 的语法糖：**0 = 永不自动滚动**（两种模式皆然）。
  // 与「没写 / 值非法」不同 —— 后者取缺省（continuous 1 倍、pausing 2 秒）。
  const speedRaw = parseFloat(container.dataset.speed);
  const autoScroll = !(Number.isFinite(speedRaw) && speedRaw === 0);
  const speed = Number.isFinite(speedRaw) && speedRaw > 0 ? speedRaw : null;

  /** 连续模式：每帧位移像素（关闭自动滚动时为 0） */
  const pxPerFrame = autoScroll ? SPEED_BASE * (speed ?? 1) : 0;
  /** 停顿模式：每张停留毫秒（关闭自动滚动时为 0；非法或 ≤0 时用缺省 2 秒） */
  const holdMs = autoScroll
    ? (secondsToMs(speed ?? HOLD_DEFAULT_SEC) || HOLD_DEFAULT_SEC * 1000)
    : 0;

  // 进入视窗的播放阈值（容器面积占比）：缺省 0.2，可被 data-intersect-threshold 覆写。
  // 写 off / none / false 时得到 null = 关闭「离屏暂停」，离屏照播。
  // 判定语义与 fadein 共用一份实现（frame/visibility.js），两处不会各说各话
  const intersectThreshold = parseThreshold(container.dataset.intersectThreshold);

  // 卡片列表（重复初始化时保留首轮的引用）
  if (!container._loopCards) container._loopCards = [...container.children];
  const cards = container._loopCards;
  if (cards.length === 0) return;

  // 停顿模式接管卡片里的视频：不让它自己播（由「轮到自己」决定）、内联播放（避免移动端被
  // 系统播放器接管）；不改写 preload，沿用页面作者自己的设置
  if (isPausing) {
    for (const card of cards) {
      for (const v of card.querySelectorAll('video')) {
        v.removeAttribute('autoplay');
        v.autoplay = false;
        v.playsInline = true;
        if (!v.hasAttribute('playsinline')) v.setAttribute('playsinline', '');
        // if (v.preload === 'none') v.preload = 'metadata';
        try { v.pause(); } catch (e) { /* 忽略已卸载等异常 */ }
      }
    }
  }

  // 重建结构：视口 + 轨道（卡片被搬进轨道）
  container.innerHTML = '';
  const viewport = document.createElement('div');
  viewport.className = 'loop-cards-viewport';
  const track = document.createElement('div');
  track.className = 'loop-cards-track';
  viewport.appendChild(track);
  cards.forEach((c) => track.appendChild(c));
  container.appendChild(viewport);

  // 测量与启动（须等样式表 + 字体就绪，见文件尾部的 Promise.all）
  const measure = () => requestAnimationFrame(() => {
    if (generation !== container._loopGeneration) return;   // 已有更新的一轮接管了
    const posOf = (el) => (cfg.axis === 'x' ? el.offsetLeft : el.offsetTop);
    const viewportSize = cfg.axis === 'x' ? viewport.clientWidth : viewport.clientHeight;
    const stripSize = cfg.axis === 'x' ? track.scrollWidth : track.scrollHeight;

    // 内容不足一屏：居中展示，不滚动也不渲染控制器
    if (stripSize <= viewportSize + 1) {
      track.style.width = '100%';
      track.style.justifyContent = 'center';
      // 不轮播 = 没有「轮到哪一张」，停顿模式下把卡片里的视频直接播起来
      if (isPausing) {
        for (const card of cards) {
          for (const v of card.querySelectorAll('video')) {
            if (v.paused) {
              const p = v.play();
              if (p && typeof p.catch === 'function') p.catch(() => {});
            }
          }
        }
      }
      return;
    }

    // 三段式轨道：前导克隆 + 原始卡片（此时在轨道里）+ 尾部克隆
    // —— 前导克隆是「上一张」在首卡处能补进画面的前提；
    //    尾部克隆让「下一张」越过末卡时直接滑进下一轮的首卡（不必倒着滑回去）
    const lead = document.createDocumentFragment();
    cards.forEach((c) => lead.appendChild(cloneCard(c, isPausing)));
    track.insertBefore(lead, track.firstChild);
    cards.forEach((c) => track.appendChild(cloneCard(c, isPausing)));
    // ⚠️ cloneNode 只复制属性、**不复制事件监听**：卡片上若写有 data-cmd，
    //    克隆出来的副本需要重新绑定，否则它们只是「长得一样」的死元素
    bindCommandOn(track);

    // 回绕跨度 = 后一圈第一张相对前一圈第一张的位移（即一整圈的宽度）
    const span = (posOf(track.children[cards.length]) - posOf(track.children[0])) || stripSize;

    // 各卡片相对「本圈第一张」的**实测**位置。
    // ⚠️ 不能假设卡片等宽（卡片宽度由内容决定）：均匀步长会把后续卡片错位，
    //    出界时更会让「等价位移」的取舍算错 —— 见 directedStepOffset 的说明。
    const cycleBase = posOf(track.children[cards.length]);
    const cardOffsets = cards.map((_, m) => posOf(track.children[cards.length + m]) - cycleBase);

    // ---------- 控制器 ----------
    const plan = resolveController(isPausing, ctrlType, autoScroll);
    let dots = [];
    let toggleBtn = null;

    if (plan.render) {
      const controller = document.createElement('div');
      controller.className = 'loop-cards-controller';
      controller.dataset.pos = ctrlPos;
      controller.dataset.overlap = String(ctrlOverlap);

      if (plan.progress) {
        const progress = makeProgress(cards.length);
        dots = [...progress.children];
        controller.appendChild(progress);
      }
      if (plan.step) {
        controller.appendChild(makeButton('prev', resolveArrow(cfg, false), '上一张'));
        controller.appendChild(makeButton('next', resolveArrow(cfg, true), '下一张'));
      }
      if (plan.toggle) {
        toggleBtn = makeButton('toggle', 'pause', '暂停');
        controller.appendChild(toggleBtn);
      }

      if (ctrlPos.endsWith('-top')) container.insertBefore(controller, viewport);
      else container.appendChild(controller);
    }

    // ---------- 运行状态 ----------
    /**
     * 逻辑卡片 m 的**规范位移**：把该卡片对齐到视口起点。
     * 锚定在「中间一圈」的原始卡片上（前导克隆占 [0, span)，原始卡片占 [span, 2span)），
     * 因此位移始终落在 [-2span, -span] 这一段里，视口两侧都有克隆垫着。
     * 用实测的 cardOffsets[m] 而非 m·步长 —— 卡片宽度由内容决定，不必相等。
     */
    const canonicalOffset = (m) => -(span + cardOffsets[m]);

    let stepIndex = Number.isInteger(container._loopStep)
      ? ((container._loopStep % cards.length) + cards.length) % cards.length
      : 0;
    let offset = canonicalOffset(stepIndex);
    let paused = false;
    let hidden = document.hidden === true;
    // 是否在视窗内 —— 由 IntersectionObserver 维持（跨重建保留上次结论，避免闪一下再停）
    let inView = container._loopInView !== false;
    let phase = 'hold';      // 仅停顿模式：'hold' 停留 | 'move' 步进动画中
    let holdStart = 0;       // 当前计时段起点（0 = 未开始 / 已结算）
    let holdElapsed = 0;     // 已累计的停留毫秒数（暂停、切后台时保留，进度不丢）
    let lastTs = 0;          // 最近一帧时间戳（结算时用）
    /** 当前卡片这一轮停留总时长（ms）= holdLead + videoMs + holdMs（见 configureHold） */
    let holdTotal = holdMs;
    /** lead 阶段（墙钟）：本轮开始到视频真正开播之间固有耗时：滑入 MOVE_MS / 初始化 0 */
    let holdLead = 0;
    /**
     * 视频阶段时长（ms）。这一段的进度**由媒体时间（video.currentTime）驱动**而不是墙钟：
     * 弱网下没起播 / 缓冲卡住时进度条就停在原地等，不会按墙钟空跑把卡片切走。
     * 0 = 无视频 / 本轮已降级
     */
    let videoMs = 0;
    /** 视频阶段走完那一刻的墙钟读数（0 = 尚未走完）：之后才开始计 holdMs 墙钟等待 */
    let afterStartWall = 0;
    /** 本轮是否已放弃视频段（降级为普通卡片：只按墙钟走完） */
    let roundVideoDegraded = false;
    /** 最近一帧的媒体进度（ms），单调不减 —— 视频播完 / 写了 loop 回绕后都不回退 */
    let lastMediaMs = 0;
    /** 最近一次看到媒体进度推进的墙钟读数（-1 = 还没开始算卡顿） */
    let lastProgressWall = -1;
    /** 本轮连续重试次数（决定退避间隔） */
    let retryCount = 0;
    /** 下一次允许重试的墙钟读数（0 = 暂无待重试） */
    let nextRetryWall = 0;
    /** 本轮因媒体出错重载过几次（每轮最多 1 次，避免死循环） */
    let reloadCount = 0;
    /** 在等当前卡片视频的时长（metadata 未到）：计时先冻结，免得进度条倒走 */
    let videoWait = false;
    /** 本轮「等待时长」的起点（0 = 未开始）：只在看得见、在计时时累计，用于超时兜底 */
    let videoWaitStart = 0;

    /** 步进动画的过渡（normalize 归位后要原样恢复它） */
    const moveTransition = `transform ${MOVE_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`;

    const apply = () => {
      track.style.transform = cfg.axis === 'x'
        ? `translateX(${offset}px)`
        : `translateY(${offset}px)`;
    };

    /** 连续模式：位移漂出一圈就整体挪回一圈（画面完全相同，故不可见） */
    const wrapContinuous = () => {
      if (offset <= -2 * span) offset += span;
      else if (offset > -span) offset -= span;
    };

    /**
     * 把位移瞬间拉回当前卡片的规范值。
     * 只在「已经滑到等价位置」之后调用 —— 那一刻视口内画面与规范值完全一致，
     * 所以这次赋值看不见；但**必须关掉过渡**，否则浏览器会把这段 span 距离
     * 演成一整圈倒着滑回去的动画（这正是「下一张到末尾跳回开头」的成因）。
     */
    const normalize = () => {
      const target = canonicalOffset(stepIndex);
      if (Math.abs(target - offset) < 0.5) return;
      offset = target;
      if (!isPausing) { apply(); return; }
      track.style.transition = 'none';
      apply();
      void track.offsetWidth;            // 强制重排，让浏览器记下「无过渡」的这次赋值
      track.style.transition = moveTransition;
    };

    /** 把当前计时段结算进 holdElapsed（暂停 / 切后台时调用）—— 恢复后接着走，不清零 */
    const freezeHold = () => {
      if (holdStart) {
        holdElapsed += Math.max(0, (lastTs || holdStart) - holdStart);
        holdStart = 0;
      }
    };

    /** 本轮已过去的墙钟（不含冻结时间，ms）；ts 缺省取最近一帧的时间戳 */
    const wallMs = (ts) => holdElapsed + (holdStart ? Math.max(0, (ts ?? lastTs ?? holdStart) - holdStart) : 0);

    /** 进度归零（点击当前点重置、跳转后、一轮结束时） */
    const resetHold = () => {
      holdElapsed = 0;
      holdStart = 0;
      renderDots(0);
    };

    /** 更新进度点：仅当前卡片的点展开并填充，其余点回到纯底色（避免与当前项混淆） */
    const renderDots = (p) => {
      if (!dots.length) return;
      dots.forEach((d, i) => {
        const active = i === stepIndex;
        d.dataset.active = String(active);
        const fill = d.firstElementChild;
        if (!fill) return;
        fill.style.setProperty('--p', active ? String(p) : '0');
        // 进度很小时填充宽度会短于圆角直径（0.45rem 高），细条状根本看不出圆角 ——
        // 给当前点的填充一个「至少一颗圆点」的最小宽度。--dot-min 只对当前点置 1：
        // 其余点的填充必须保持宽度 0，否则每个小圆点里都会多出一条白杠。
        // 这条底线在 p 上不产生跳变（宽度到 min-width 那段斜率变平而已），
        // 视觉上就是「先一颗圆点，再长成胶囊」
        fill.style.setProperty('--dot-min', active && p > 0 ? '1' : '0');
      });
    };

    const frozen = () => hidden || paused || !inView || window?.streack?.flag?.noAnimation;

    // ---------- 视频 ----------
    // 仅停顿模式接管卡片里的视频。规则：
    //   1. 只有「轮到」的那张卡才播 —— 落地（步进动画结束、normalize 归位）之后才开始 play()；
    //      离开时 pause + 回到 0，于是又回到 poster
    //   2. 只播中间一圈的**原始卡片**：克隆件里的 <video> 去掉了 autoplay 且永不主动播
    //      （不改写 preload，沿用页面自己的设置），
    //      永远只显示 poster（同一段视频不会被加载 / 解码三份）。每一步落地后 normalize()
    //      都会把视口对齐回原始副本，所以画面顺序里临时出现的克隆件换成原始件是无缝的
    //   3. 停留时长 = holdLead（滑入）+ 视频时长 + holdMs（见 configureHold）；但**视频那一段的
    //      进度由媒体时间 video.currentTime 驱动而不是墙钟**：
    //        - 还没起播 / 弱网缓冲卡住 → 进度条停在原地等（不再按墙钟空跑把卡片切走）
    //        - 真正播起来 → 进度跟着 currentTime 走（倍速 / 卡顿都如实反映）
    //        - 播完（或达到 duration）→ 才开始按墙钟计 holdMs
    //   4. 弱网重试：play() 被拒要分「永久」与「瞬态」（见 attemptPlay）；媒体时间长时间没推进
    //      就按退避重试 play()（数据到位时 canplay / canplaythrough 也会再试一次）；
    //      连续 VIDEO_PLAY_GIVEUP_MS 没进展 → 本轮降级为普通卡片继续轮播，下一轮回来再试
    const blockedVideos = new WeakSet();   // 永久不可播的（自动播放策略 / 源不支持），不再计入时长

    const cardVideos = (card) => [...card.querySelectorAll('video')];

    /** 卡片里是否还有「可播」的视频（没被永久拉黑的） */
    const cardHasPlayableVideo = (card) => cardVideos(card).some((v) => !blockedVideos.has(v));

    /** 卡片内可播视频的最长时长（ms）；时长未知（metadata 未到）或没有可播视频 → 0 */
    const plannedVideoMs = (card) => {
      let max = 0;
      for (const v of cardVideos(card)) {
        if (blockedVideos.has(v)) continue;
        const d = v.duration;
        if (Number.isFinite(d) && d > 0) max = Math.max(max, d * 1000);
      }
      return max;
    };

    /** 当前卡片视频阶段已经播到的媒体时间（ms，0 ~ videoMs）：取各视频 currentTime 的最大值 */
    const mediaElapsedMs = () => {
      if (!(videoMs > 0)) return 0;
      let max = 0;
      for (const v of cardVideos(cards[stepIndex])) {
        if (blockedVideos.has(v)) continue;
        const t = Number.isFinite(v.currentTime) ? v.currentTime * 1000 : 0;
        if (t > max) max = t;
      }
      return Math.min(videoMs, max);
    };

    /** 当前已落地的卡片索引（-1 = 没有：滑入动画中 / 初始化前） */
    let armedIndex = -1;

    /** 把某张卡片的视频复位回初始态（暂停 + 回到 0 → poster） */
    const resetVideosOf = (index) => {
      for (const v of cardVideos(cards[index])) {
        try {
          if (!v.paused) v.pause();
          if (v.currentTime !== 0) v.currentTime = 0;
        } catch (e) { /* 元素已卸载等极端情况，忽略 */ }
      }
    };

    /** 本轮视频追踪状态复位（换卡片 / 重开一轮时调用；不动 videoMs） */
    const resetVideoTracking = () => {
      afterStartWall = 0;
      lastMediaMs = 0;
      lastProgressWall = -1;
      retryCount = 0;
      nextRetryWall = 0;
    };

    /** 排一次重试：连续失败越多次，下次重试越晚（退避，上限 VIDEO_RETRY_MAX_MS） */
    const scheduleRetry = () => {
      retryCount += 1;
      const wait = Math.min(VIDEO_RETRY_MAX_MS, VIDEO_RETRY_BASE_MS * (2 ** Math.min(retryCount - 1, 4)));
      nextRetryWall = Math.max(nextRetryWall, wallMs() + wait);
    };

    /**
     * 本轮放弃视频段（降级为普通卡片）：
     * 保留已走进度（lead + 已播的媒体时间）作为新的墙钟起点，只补上剩余 holdMs 后结束本轮。
     * 这样进度条既不会倒走、也不会瞬跳满；下一轮轮到这张卡时会重新尝试播放。
     */
    const dropRoundVideo = () => {
      if (!(videoMs > 0) || roundVideoDegraded) return;
      const now = wallMs();
      const elapsedNow = Math.min(holdTotal, Math.min(now, holdLead) + Math.min(videoMs, lastMediaMs));
      videoMs = 0;
      roundVideoDegraded = true;
      afterStartWall = 0;
      holdTotal = elapsedNow + holdMs;
      holdElapsed = elapsedNow;   // 墙钟轴平移到当前进度，未播的视频段不再计入
      holdStart = 0;
      for (const v of cardVideos(cards[stepIndex])) {
        try { if (!v.paused) v.pause(); } catch (e) { /* 忽略 */ }
      }
    };

    /** 当前卡片的视频本轮出问题（错源 / 播放被拒 / 断流）：视频段作废，本轮按普通卡片走完 */
    const failRoundVideo = (idx) => {
      if (!isPausing || idx !== stepIndex) return;
      if (videoWait) {
        videoWait = false;
        videoWaitStart = 0;
        holdTotal = holdMs + holdLead;
        holdElapsed = Math.max(holdElapsed, holdLead);
        holdStart = 0;
        return;
      }
      if (idx !== armedIndex) return;
      dropRoundVideo();
    };

    /** metadata 到了：把视频时长补进本轮计时，同时解除「等待」冻结 */
    const resolveVideoDuration = (idx) => {
      if (!videoWait || stepIndex !== idx) return;
      const ms = plannedVideoMs(cards[idx]);
      if (!(ms > 0)) return;
      videoWait = false;
      videoWaitStart = 0;
      videoMs = ms;
      holdTotal = holdMs + holdLead + ms;
      holdElapsed = Math.max(holdElapsed, holdLead);
      holdStart = 0;
      resetVideoTracking();
    };

    /**
     * 尝试让一个视频播起来（带错误分类，弱网可重试）
     * - 永久失败：NotAllowedError（自动播放策略）/ NotSupportedError（源不支持）→ 拉黑 + 本轮降级
     * - 瞬态失败：AbortError 等 → 不拉黑，排一次带退避的重试（视频仍停顿的话 tick 里也会再试）
     * - 元素带着媒体错误（弱网断流）：先 load() 重新拉取（每轮最多 1 次）再播
     */
    const attemptPlay = (v, idx) => {
      if (blockedVideos.has(v)) return;
      if (v.error) {
        if (reloadCount >= 1) {
          blockedVideos.add(v);
          failRoundVideo(idx);
          return;
        }
        reloadCount += 1;
        try { v.load(); } catch (e) { /* 忽略 */ }
      }
      let p;
      try { p = v.play(); } catch (e) { scheduleRetry(); return; }
      if (!p || typeof p.catch !== 'function') return;
      // 成功不当场清退避：等 tickPausing 真正看到 currentTime 推进才算「开播」，
      // 否则 play() 立即 resolve（但根本没出画面）时会被当成成功而不断重试
      p.catch((err) => {
        if (generation !== container._loopGeneration) return;
        const name = err && err.name;
        if (name === 'NotAllowedError' || name === 'NotSupportedError') {
          blockedVideos.add(v);
          failRoundVideo(idx);
          return;
        }
        if (isPausing && idx === stepIndex && idx === armedIndex && !roundVideoDegraded) scheduleRetry();
      });
    };

    /**
     * 让已落地卡片的视频跟随「应不应该播」：frozen() 为真（暂停 / 切后台 / 出视窗 /
     * 全局 noAnimation）就暂停，恢复后接着播（不从头开始）
     */
    const syncVideoPlayback = () => {
      if (!isPausing || armedIndex < 0) return;
      const idx = armedIndex;
      const frozenNow = frozen();
      for (const v of cardVideos(cards[idx])) {
        if (frozenNow) {
          if (!v.paused) v.pause();
          continue;
        }
        if (roundVideoDegraded || blockedVideos.has(v)) continue;
        if (!v.paused) continue;
        // 已经播到头了（或上一轮没复位干净）→ 从头来
        if (v.ended || (Number.isFinite(v.duration) && v.duration > 0 && v.currentTime >= v.duration - 0.05)) {
          try { v.currentTime = 0; } catch (e) { /* 忽略 */ }
        }
        attemptPlay(v, idx);
      }
    };

    /**
     * 设定当前卡片这一轮的总时长
     * @param {number} index 当前卡片
     * @param {number} lead 本轮开始到视频真正开播之间固有耗时（滑入 MOVE_MS；初始化 0）
     *
     * 有视频：holdMs + lead + 视频时长；无视频：就是原来的 holdMs。
     * 视频时长未知时先冻结计时（videoWait），等 loadedmetadata 补上；
     * 等的太久（VIDEO_META_TIMEOUT，只在看得见、在计时时累计）按没有视频处理，
     * 免得一张坏卡把轮播卡死 —— 见 tickPausing 的兜底。
     */
    const configureHold = (index, lead) => {
      holdLead = lead;
      videoMs = 0;
      roundVideoDegraded = false;
      reloadCount = 0;
      resetVideoTracking();
      videoWait = false;
      videoWaitStart = 0;
      holdTotal = holdMs;
      if (!isPausing || !autoScroll) return;
      if (!cardHasPlayableVideo(cards[index])) return;
      const ms = plannedVideoMs(cards[index]);
      if (ms > 0) { videoMs = ms; holdTotal = holdMs + lead + ms; return; }
      holdTotal = holdMs + lead;
      videoWait = true;
    };

    /** 滑入落地（位移已归位到原始副本）：上一张的视频复位成 poster，开始播当前卡片 */
    const settleVideos = () => {
      if (!isPausing) return;
      const prev = armedIndex;
      armedIndex = stepIndex;
      if (prev >= 0 && prev !== stepIndex) resetVideosOf(prev);
      syncVideoPlayback();
    };

    /**
     * 步进一张（forward=false 为上一张）；仅停顿模式使用
     *
     * 位移只走「正常的一步」（相邻卡片的实测间距），跨越首尾时落在前导 / 尾部克隆上 ——
     * 因此滑动方向始终正确，动画结束后再由 normalize() 无声归位。
     * 注意「下一张」的**索引**方向：内容朝哪边移动由 cfg.dir 决定，
     * 而索引必须跟着**画面**走（reverted 下下一张是索引递减），否则进度点会与画面相反。
     *
     * 进度条与卡片**同时**起步：这里立刻把当前项挪到目标卡片并清零，
     * 之后再切时 hold 计时在 tickPausing 里与那段步进动画并行推进 ——
     * 旧实现等到 MOVE_MS 之后才重新计时，观感上「卡片先切完，进度条才动」。
     */
    const advance = (forward) => {
      if (phase === 'move') return;
      const sign = forward ? 1 : -1;
      const nextIndex = ((stepIndex + sign * -cfg.dir) % cards.length + cards.length) % cards.length;
      phase = 'move';
      // 位移方向必须与行进方向一致（sign × cfg.dir）：出界那一步要落在克隆上继续走，
      // 不能因为「反向等价落点更近」而往回滑 —— 见 directedStepOffset 的说明
      offset = directedStepOffset(offset, canonicalOffset(nextIndex), span, sign * cfg.dir);
      apply();
      // 立刻切到目标卡片：当前点展开 + 填充归零，与下方的滑入动画同一帧起步
      stepIndex = nextIndex;
      container._loopStep = stepIndex;
      configureHold(stepIndex, MOVE_MS);
      resetHold();
      container._loopTimer = setTimeout(() => {
        phase = 'hold';
        normalize();           // 与刚才落点画面相同 → 瞬间归位，肉眼不可见
        settleVideos();        // 归位后对齐的必是原始副本 → 在这里才开始播目标卡片的视频
        container._loopTimer = 0;
      }, MOVE_MS);
    };

    /** 直接跳到第 index 张（点击进度点时）；位移取与当前位置最近的一个等价位置 */
    const jumpTo = (index) => {
      if (phase === 'move') return;
      stepIndex = index;
      container._loopStep = index;
      offset = nearestOffset(offset, canonicalOffset(index), span);
      phase = 'move';
      apply();
      configureHold(index, MOVE_MS);
      resetHold();
      // 与步进一样有待落地时刻：最近等价落点可能是克隆位，落地后 normalize() 归位到原始副本
      container._loopTimer = setTimeout(() => {
        phase = 'hold';
        normalize();
        settleVideos();
        container._loopTimer = 0;
      }, MOVE_MS);
    };

    /** 连续模式：每帧位移 */
    const tickContinuous = () => {
      container._loopRaf = requestAnimationFrame(tickContinuous);
      if (frozen()) return;
      offset += cfg.dir * pxPerFrame;
      wrapContinuous();
      apply();
    };

    /**
     * 停顿模式：停留计时 → 满了就步进。暂停 / 失焦 / 出视窗时结算进度，恢复后接着走
     *
     * 计时不再等步进动画结束才重新开始：advance() 已经把当前项切到目标卡片并清零，
     * 这里照常累加 —— 进度条因此与滑入动画同步长，不再「迟钝」。
     * 但**切换动作**依然只能发生在 phase==='hold' 时：动画期间进度冲满就地等它落地。
     *
     * 视频卡片（videoMs > 0）的进度分三段：
     *   lead（墙钟，滑入 MOVE_MS）→ 视频段（**媒体时间驱动**）→ holdMs（墙钟）
     * 视频段跟着 video.currentTime 走：弱网没起播 / 缓冲卡住时进度条原地等，
     * 同时做卡顿检测：到点重试 play()，长时间没进展则本轮降级为普通卡片。
     * 时长还没拿到（videoWait）时整体冻结，等 metadata 到了再走。
     */
    const tickPausing = (ts) => {
      container._loopRaf = requestAnimationFrame(tickPausing);
      lastTs = ts;
      if (frozen()) { freezeHold(); return; }
      if (videoWait) {
        freezeHold();
        if (!videoWaitStart) videoWaitStart = ts;
        // 等 metadata 超时（只在看得见时累计）：按没有视频处理，免得坏卡卡住轮播
        if (ts - videoWaitStart >= VIDEO_META_TIMEOUT) {
          videoWait = false;
          videoWaitStart = 0;
          holdTotal = holdMs + holdLead;
          holdElapsed = Math.max(holdElapsed, holdLead);
          holdStart = 0;
        }
        return;
      }
      if (!holdStart) holdStart = ts;
      const wall = holdElapsed + (ts - holdStart);

      let elapsed = wall;   // 无视频（或本轮已降级）：纯墙钟，与旧行为一致
      if (videoMs > 0) {
        const media = mediaElapsedMs();
        const progressed = media > lastMediaMs + 0.5;
        if (media > lastMediaMs) lastMediaMs = media;   // 单调不减：loop 回绕也不倒退

        if (lastMediaMs >= videoMs - 60) {
          // 视频阶段走完 → 剩下 holdMs 按墙钟计
          if (!afterStartWall) afterStartWall = wall;
          elapsed = Math.min(wall, holdLead) + videoMs + Math.min(holdMs, Math.max(0, wall - afterStartWall));
        } else if (progressed) {
          // 媒体在推进：进度跟着媒体时间走，并清掉卡顿 / 退避状态
          lastProgressWall = wall;
          retryCount = 0;
          nextRetryWall = 0;
          elapsed = Math.min(wall, holdLead) + lastMediaMs;
        } else {
          elapsed = Math.min(wall, holdLead) + lastMediaMs;
          // 卡顿检测只在落地之后（滑入那 520ms 不算卡顿）
          if (armedIndex === stepIndex) {
            if (lastProgressWall < 0) lastProgressWall = wall;
            const stalled = wall - lastProgressWall;
            if (stalled >= VIDEO_PLAY_GIVEUP_MS) {
              // 弱网一直起不来：本轮降级（已走进度保留，再补 holdMs），下一轮再试
              dropRoundVideo();
              elapsed = holdElapsed;
            } else if (stalled >= VIDEO_STALL_RETRY_MS && wall >= nextRetryWall) {
              // 还停着就再叫一次 play()（比如上一次 play 被 AbortError 打断）
              scheduleRetry();
              for (const v of cardVideos(cards[stepIndex])) {
                if (!blockedVideos.has(v) && v.paused) attemptPlay(v, stepIndex);
              }
            }
          }
        }
      }

      const p = holdTotal > 0 ? Math.min(1, elapsed / holdTotal) : 1;
      renderDots(p);
      if (p >= 1 && phase === 'hold') advance(true);   // 归零在 advance 里一并做掉
    };

    // ---------- 事件 ----------
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        if (paused) {
          paused = false;        // 恢复：保留已走过的进度，接着计时
        } else {
          freezeHold();          // 暂停：先结算当前段，避免进度被清零
          paused = true;
        }
        toggleBtn.dataset.paused = String(paused);
        const path = toggleBtn.querySelector('svg path');
        if (path) path.setAttribute('d', ICONS[paused ? 'play' : 'pause']);  // 只换路径，保留 ripple
        toggleBtn.setAttribute('aria-label', paused ? '继续' : '暂停');
        syncVideoPlayback();   // 暂停 / 继续 一并管上当前卡片的视频
      });
    }
    const prevBtn = container.querySelector('.loop-cards-btn[data-role="prev"]');
    const nextBtn = container.querySelector('.loop-cards-btn[data-role="next"]');
    if (prevBtn) prevBtn.addEventListener('click', () => advance(false));
    if (nextBtn) nextBtn.addEventListener('click', () => advance(true));

    // 进度点：点其他点 → 立即切到该卡片；点当前（已展开的进度条）→ 重置进度
    dots.forEach((dot, i) => {
      dot.addEventListener('click', () => {
        if (i === stepIndex) {
          // 当前卡片重置：视频卡片把视频也拉回 0 重播，让媒体进度与进度条重新对齐
          if (isPausing && videoMs > 0) {
            resetVideosOf(i);
            resetVideoTracking();
            syncVideoPlayback();
          }
          resetHold();
        } else {
          jumpTo(i);
        }
      });
    });

    // 页面切到后台时暂停（省电），回到前台继续
    if (container._loopVisHandler) {
      document.removeEventListener('visibilitychange', container._loopVisHandler);
    }
    container._loopVisHandler = () => {
      hidden = document.hidden;
      if (hidden) freezeHold();   // 结算进度，回前台接着走
      syncVideoPlayback();        // 切后台时别让视频在后台还在响
    };
    document.addEventListener('visibilitychange', container._loopVisHandler);

    // ---------- 启动 ----------
    /**
     * 开 / 关 rAF 循环 —— 位移与停留计时**只**在循环里推进，所以停掉循环就等于冻结，
     * 不存在「停了还在算」的空转；重新进入视窗后从冻结点接着走（不补跳、不清进度）。
     * 关闭自动滚动（data-speed="0"）时永远不起循环：位移只在手动操作时改变。
     */
    const startLoop = () => {
      if (!autoScroll || !inView || container._loopRaf) return;
      container._loopRaf = requestAnimationFrame(isPausing ? tickPausing : tickContinuous);
    };

    const stopLoop = () => {
      if (container._loopRaf) cancelAnimationFrame(container._loopRaf);
      container._loopRaf = 0;
      freezeHold();   // 结算已走过的停留时间，回来接着走
    };

    const setInView = (v) => {
      if (v === inView) return;
      inView = v;
      container._loopInView = v;
      if (v) startLoop();
      else stopLoop();
      syncVideoPlayback();    // 进出视窗同样管上视频（离屏不播、省资源）
    };

    apply();
    if (isPausing) {
      container._loopStep = stepIndex;
      configureHold(stepIndex, 0);
      renderDots(0);
      // 步进动画用 CSS transition 完成（时长与 MOVE_MS 一致）
      track.style.transition = moveTransition;

      // 监听原始卡片里视频的事件（均带代号守卫，重建后旧监听自动失效）
      const videoCleanups = [];
      cards.forEach((card, idx) => {
        for (const v of cardVideos(card)) {
          const onMeta = () => {
            if (generation !== container._loopGeneration) return;
            resolveVideoDuration(idx);
          };
          // 数据到位但还停着（之前的 play 被拒绝 / 被打断）→ 立刻再试一次
          const onCanPlay = () => {
            if (generation !== container._loopGeneration) return;
            if (!isPausing || frozen() || roundVideoDegraded) return;
            if (idx !== stepIndex || idx !== armedIndex) return;
            if (blockedVideos.has(v) || !v.paused) return;
            attemptPlay(v, idx);
          };
          // 媒体出错（断流 / 坏源）：当前卡片的视频段本轮作废；下一轮回来再审错重载
          const onError = () => {
            if (generation !== container._loopGeneration) return;
            failRoundVideo(idx);
          };
          v.addEventListener('loadedmetadata', onMeta);
          v.addEventListener('durationchange', onMeta);
          v.addEventListener('canplay', onCanPlay);
          v.addEventListener('canplaythrough', onCanPlay);
          v.addEventListener('error', onError);
          videoCleanups.push(() => {
            v.removeEventListener('loadedmetadata', onMeta);
            v.removeEventListener('durationchange', onMeta);
            v.removeEventListener('canplay', onCanPlay);
            v.removeEventListener('canplaythrough', onCanPlay);
            v.removeEventListener('error', onError);
          });
        }
      });
      container._loopMetaCleanup = () => videoCleanups.forEach((fn) => fn());

      // 重建可能发生在视频播到一半时：先把全部原始视频复位回 0，再把当前卡片武装起来
      for (let i = 0; i < cards.length; i++) resetVideosOf(i);
      armedIndex = stepIndex;
    }

    if (autoScroll) {
      if (intersectThreshold !== null && typeof IntersectionObserver === 'function') {
        // 观察器只当开关：够了阈值就起循环，掉出去就停（阈值语义见 frame/visibility.js）
        container._loopIntersectObs = new IntersectionObserver((entries) => {
          const last = entries[entries.length - 1];
          if (last) setInView(isEntryVisible(last, intersectThreshold));
        }, { threshold: thresholdList(intersectThreshold) });
        container._loopIntersectObs.observe(container);
      } else {
        inView = true;   // 不支持或不启用 → 退回「一直在播」
      }
      // 乐观启动：首帧就转起来；若此刻其实在视窗外，观察器下一次回调立刻把它停下
      // （跨重建保留的 inView=false 会在这里直接拦住，等观察器说进视窗了再说）
      startLoop();
    }
    syncVideoPlayback();   // 初始卡片若带视频，此刻开播（离屏 / 暂停 / 降级时为空操作）
  });

  // 等样式表与字体就绪再测量：两者都会改变布局尺寸（字体就绪后文字宽度会变），
  // 过早测量会得到「裸 DOM」的尺寸 → 误判为内容不足一屏（详见 stylesReady 注释）
  Promise.all([
    stylesReady(),
    (document.fonts && document.fonts.ready) || Promise.resolve(),
  ]).then(measure);
}

/**
 * 容器尺寸变化时重建（防抖 200ms）
 * 比监听 window resize 更准：容器自身被布局改变（不伴随窗口变化）时同样能响应；
 * 也顺带解决了「容器从 display:none 变为可见时不会恢复轮播」的问题。
 * 重建后短暂忽略回调，避免「重建 → 尺寸再变 → 再重建」的自激。
 */
function observeResize(container) {
  if (typeof ResizeObserver !== 'function' || container._loopResizeObs) return;
  let last = null;
  let timer = 0;
  container._loopResizeObs = new ResizeObserver((entries) => {
    const rect = entries[0] && entries[0].contentRect;
    if (!rect) return;
    if (Date.now() < (container._loopIgnoreUntil || 0)) return;   // 刚重建过，忽略
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    const changed = !last || Math.abs(w - last.w) > 1 || Math.abs(h - last.h) > 1;
    last = { w, h };
    if (!changed) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      container._loopIgnoreUntil = Date.now() + 400;
      initInstance(container);
    }, 200);
  });
  container._loopResizeObs.observe(container);
}
