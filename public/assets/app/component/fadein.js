/**
 * fadein —— 滚动入场动画
 *
 * 用法：给元素加 class="fadein"；页面在 features 里声明 fadein（不声明则整套逻辑不下载）。
 * 元素进入视窗后，从「指定方向 + 指定距离」处淡入到位；完全离开视窗后复位，
 * 再次进入可以重播（data-once 关掉重播）。判定逻辑与 loop-cards 的「离屏即停」
 * 共用一份实现（frame/visibility.js），两个组件对「算不算进了视窗」不会各说各话。
 *
 * 配置属性（全部可选）—— 写在元素自身或其**任意祖先**上都可以，就近生效：
 *   所以把 data-distance / data-stagger 写在外层容器上，里面的 .fadein 会一起继承。
 *
 *   data-from      "top" | "right" | "bottom" | "left"（缺省 bottom）
 *                  方向糖，等价于下面的角度 0 / 90 / 180 / 270；写了 data-angle 时以后者为准
 *
 *   data-angle     "0" ~ "359"（缺省 180 = 从下方升起）
 *                  元素的**来向**，顺时针递增：
 *                    0   = 从正上方落下      90  = 从正右方滑入
 *                    180 = 从正下方升起      270 = 从正左方滑入
 *                  小数、负数、≥360 都接受（自动取模），如 -90 → 270
 *
 *   data-distance  CSS 长度（缺省 2rem）
 *                  起始位移的长度（沿 data-angle 方向）。无单位按 px；
 *                  支持 px rem em % vw vh vmin vmax ch ex cm mm in pt pc q，
 *                  也接受 calc() / min() / max() / clamp() 表达式
 *
 *   data-duration  时长（缺省 0.6s）
 *                  纯数字按**秒**（0.6 = 600ms）；也可写 600ms / 1.2s
 *
 *   data-delay     延迟（缺省 0），规则同 data-duration，逐元素叠加在 stagger 之上
 *
 *   data-easing    缓动函数（缺省 cubic-bezier(0.22, 0.61, 0.36, 1)，即轻快的 ease-out）
 *                  任何合法的 CSS timing-function：ease / linear / cubic-bezier(…) / steps(…)
 *
 *   data-threshold "0" ~ "1"（缺省 0.2）
 *                  元素面积有 20% 进了视窗才播；0 = 露出一点就播。
 *                  比视口还大的元素退回「盖住视口多少」判定（见 frame/visibility.js）。
 *                  写 off / none / false = 关掉视窗判定 → 元素直接以最终态显示
 *
 *   data-once      "true" | "false"（缺省 false）
 *                  true = 第一次淡入之后不再复位（离屏后保持可见，也不再重播），
 *                         同时解除观察、彻底退出后续计算
 *
 *   data-stagger   毫秒（缺省 0）
 *                  分组错峰：声明它的元素（含自身）之下所有 .fadein 按文档序递增加延迟
 *                  第 n 个 = data-delay + n × data-stagger。纯数字按**毫秒**，
 *                  也可写 80ms / 0.08s
 *
 * 行为要点：
 *   · **JS 不跑 = 内容正常可见**。样式只在元素被写上 data-fadestatus 之后才生效，
 *     所以「没声明 features」「模块加载失败」「脚本被拦」都不会把正文永久藏起来
 *   · 首屏内的元素在初始化时**不写任何状态属性**（= 最终态：可见、无动画，不播也不闪），
 *     视窗外的元素先写 out 藏起来，滚进来才播 —— 初始化那一刻还没有任何观察回调，
 *     必须当场定初态，否则只能先隐藏再显示，必然闪
 *   · 「播」与「复位」用两套条件：达到 data-threshold 就播；**完全离开视窗**才复位。
 *     若拿阈值当复位条件，元素还剩 20% 露在外面时会啪地消失，很难看
 *   · 复位是瞬时的（CSS 里切到 out 就把动画整个摘掉），所以重播一定从初始位起步；
 *     动画本身用 @keyframes，见 fadein.css 顶部「为什么不用 transition」
 *   · 离屏元素即便保持 out 态也不占绘制开销（opacity:0 + translate3d 单独合成层）
 *   · window.streack.flag.noAnimation 为真、或系统开了「减少动态效果」时，
 *     元素一律直接显示，不观察也不播
 *   · 跳过 .loop-cards 容器内部的元素：卡片会被 loop-cards 克隆/搬运，
 *     克隆件会把当时的状态一起复制走（若正好是 out 就永远隐身），这种地方不该做入场动画
 *   · 样式由 component/fadein.css 自动注入，页面无需手写 <link>
 */

import { INTERSECT_DEFAULT, isEntryVisible, isRectVisible, parseThreshold, thresholdList } from '../frame/visibility.js';

const STYLE_HREF = new URL('./fadein.css', import.meta.url).href;

/** 触发选择器；同时用作分组统计的查询串 */
const CLASS = 'fadein';

/** 方向糖 → 角度 */
const FROM_ANGLE = { top: 0, right: 90, bottom: 180, left: 270 };

/** 缺省值（距离 / 时长按 CSS 变量缺省写在 fadein.css 里，这里只管换算） */
const DEFAULTS = {
  angle: 180,
  distance: '2rem',
  durationMs: 600,
  delayMs: 0,
  easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
};

/** CSS 长度（单位可省 = px） */
const LENGTH_RE = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|%|vw|vh|vmin|vmax|ch|ex|cm|mm|in|pt|pc|q)?$/i;

/** 数学表达式：原样交给浏览器，别自己解析 */
const MATH_FN_RE = /^(calc|min|max|clamp)\([^;{}]*\)$/i;

/** 时间（单位可省，由 unitDefault 决定） */
const TIME_RE = /^(\d+\.?\d*|\.\d+)(ms|s)?$/i;

/** 缓动函数：只做「像不像个 timing-function」的粗筛，合法性交给浏览器 */
const EASING_RE = /^[a-z0-9.,%()\s-]+$/i;

/** 视为 true 的写法；空串也算（<div class="fadein" data-once>） */
const TRUE_RE = /^(|true|1|yes|on)$/i;

/**
 * 长度归一化：无单位补 px，非法回退
 * @param {string|undefined} raw
 * @param {string} fallback
 * @returns {string}
 */
export function toLength(raw, fallback) {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  if (MATH_FN_RE.test(s)) return s;
  const m = LENGTH_RE.exec(s);
  if (!m) return fallback;
  return m[2] ? s : `${m[1]}px`;
}

/**
 * 时间归一化为毫秒
 * @param {string|undefined} raw
 * @param {'s'|'ms'} unitDefault 纯数字的单位
 * @param {number} fallback 无法解析时的回退（毫秒）
 * @returns {number}
 */
export function toMs(raw, unitDefault, fallback) {
  const m = TIME_RE.exec(String(raw ?? '').trim());
  if (!m) return fallback;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return fallback;
  return (m[2] || unitDefault).toLowerCase() === 's' ? n * 1000 : n;
}

/**
 * 角度归一化到 [0, 360)
 * @param {string|undefined} angleRaw data-angle
 * @param {string|undefined} fromRaw  data-from（角度未给时的方向糖）
 * @returns {number}
 */
export function toAngle(angleRaw, fromRaw) {
  const n = parseFloat(String(angleRaw ?? '').trim());
  if (Number.isFinite(n)) return ((n % 360) + 360) % 360;
  const sugar = FROM_ANGLE[String(fromRaw ?? '').trim().toLowerCase()];
  return sugar === undefined ? DEFAULTS.angle : sugar;
}

/**
 * 角度 + 距离 → 起始位移（CSS 表达式）
 *
 * 约定 data-angle 是**来向**：0 = 从正上方来（起始在 +0/-d），90 = 从正右方来（+d/0）。
 * 于是 x = d·sin θ、y = -d·cos θ，正好让 0/90/180/270 落在四个正方向上。
 * @param {number} angle 0 ~ 360
 * @param {string} distance CSS 长度
 * @returns {{ x: string, y: string }}
 */
export function resolveOffset(angle, distance) {
  const rad = (angle * Math.PI) / 180;
  // 只保留 5 位小数：够精确，也避免样式里出现 1.2246467991473532e-16 这种噪声
  const fmt = (n) => (Math.abs(n) < 1e-6 ? '0' : String(Number(n.toFixed(5))));
  return {
    x: `calc(${distance} * ${fmt(Math.sin(rad))})`,
    y: `calc(${distance} * ${fmt(-Math.cos(rad))})`,
  };
}

/**
 * 沿祖先链找配置值：就近生效（元素自身优先，再逐级向上）
 * @param {Element} el
 * @param {string} name dataset 键名
 * @returns {{ value: string|undefined, owner: Element|null }} owner 是声明者，stagger 要用它分组
 */
function pick(el, name) {
  let node = el;
  while (node && node.nodeType === 1) {
    if (node.dataset && node.dataset[name] !== undefined) {
      return { value: node.dataset[name], owner: node };
    }
    node = node.parentElement;
  }
  return { value: undefined, owner: null };
}

/**
 * 读出某个 .fadein 的完整配置
 * @param {Element} el
 * @returns {object}
 */
function readConfig(el) {
  const angleSrc = pick(el, 'angle');
  const stagSrc = pick(el, 'stagger');
  const easingRaw = String(pick(el, 'easing').value ?? '').trim();

  return {
    angle: toAngle(angleSrc.value, pick(el, 'from').value),
    distance: toLength(pick(el, 'distance').value, DEFAULTS.distance),
    durationMs: toMs(pick(el, 'duration').value, 's', DEFAULTS.durationMs),
    delayMs: toMs(pick(el, 'delay').value, 's', DEFAULTS.delayMs),
    easing: EASING_RE.test(easingRaw) ? easingRaw : DEFAULTS.easing,
    threshold: parseThreshold(pick(el, 'threshold').value, INTERSECT_DEFAULT),
    once: TRUE_RE.test(String(pick(el, 'once').value ?? 'false').trim()),
    staggerMs: toMs(stagSrc.value, 'ms', 0),
    staggerScope: stagSrc.owner,
  };
}

/**
 * 同一 stagger 作用域内的文档序序号（第几个 .fadein）
 *
 * 一个作用域只扫一次 DOM，结果缓存下来：页面里通常有好几个分组容器，
 * 每个容器里几十个元素，逐个 querySelectorAll 会平白多出 O(n²)。
 * @param {Element} el
 * @param {Element} scope 声明 data-stagger 的元素（可能就是 el 自己）
 * @returns {number}
 */
const _scopeOrder = new WeakMap();
function staggerIndex(el, scope) {
  let map = _scopeOrder.get(scope);
  if (!map) {
    map = new Map();
    const self = scope.matches(`.${CLASS}`) ? [scope] : [];
    [...self, ...scope.querySelectorAll(`.${CLASS}`)].forEach((node, i) => map.set(node, i));
    _scopeOrder.set(scope, map);
  }
  return map.get(el) || 0;
}

/** 注入组件样式表（同一份只注入、只等一次） */
let _stylesReady = null;
function stylesReady() {
  if (_stylesReady) return _stylesReady;
  _stylesReady = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = STYLE_HREF;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => {
      console.warn('[streack-app/plugins.fadein] 组件样式加载失败，元素将保持可见：', STYLE_HREF);
      resolve();
    }, { once: true });
    document.head.appendChild(link);
  });
  return _stylesReady;
}

/** 系统「减少动态效果」—— 有就整组件退化成「直接显示」 */
function reducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    return false;
  }
}

/**
 * 初始化：给页面上所有 .fadein 定初态并接上观察
 * @returns {Promise<void>}
 */
export function initFadein() {
  // 等样式与字体就绪再量尺寸：初态判定靠 getBoundingClientRect，
  // 字体没就位时文字宽度、行高都还没定型，量出来的位置会偏
  return Promise.all([
    stylesReady(),
    (document.fonts && document.fonts.ready) || Promise.resolve(),
  ]).then(() => initAll()).catch((e) => {
    console.error('[streack-app/plugins.fadein] 初始化失败：', e);
  });
}

/** 真正干活的部分 */
function initAll() {
  const els = [...document.querySelectorAll(`.${CLASS}`)].filter(
    (el) => !el.closest('.loop-cards'),   // 卡片会被克隆搬运，见文件头说明
  );
  if (!els.length) return;

  // 关掉动画的三种情形：全局开关、系统减少动态、环境不支持观察器
  const off = window?.streack?.flag?.noAnimation
    || reducedMotion()
    || typeof IntersectionObserver !== 'function';

  /** @type {Map<Element, object>} 元素 → 配置，回调里要用 */
  const configs = new Map();
  /**
   * @type {WeakSet<Element>} 当前处于「已显示」状态的元素
   *
   * 光看 data-fadestatus 分不清「首屏本来就可视」和「藏在外面等着播」——
   * 前者压根不写属性。可这个区分必须留住：观察器对每个目标都会立刻投递一次
   * 初始回调，若把首屏元素当成「还没播」而写上 in，@keyframes 会当场重播一遍
   * （transition 时代这一步碰巧无害 —— 前后计算值相同，什么都不会发生）。
   */
  const shown = new WeakSet();
  /** @type {Map<number, IntersectionObserver>} 阈值 → 观察器（阈值不同，阈值表就不同） */
  const observers = new Map();

  const onEntries = (entries, observer) => {
    for (const entry of entries) {
      const el = entry.target;
      const cfg = configs.get(el);
      if (!cfg) continue;             // 已退出计算（data-once 播完后 configs 就清了）

      if (isEntryVisible(entry, cfg.threshold)) {
        if (shown.has(el)) continue;  // 已是显示态：重复写 in 会让动画重播
        shown.add(el);
        el.dataset.fadestatus = 'in';
        if (cfg.once) {
          configs.delete(el);
          observer.unobserve(el);     // 只播一次 → 之后彻底退出计算
        }
        continue;
      }

      // 复位只在**完全离开视窗**时做：只是没到阈值就啪地消失会很难看
      if (entry.isIntersecting) continue;
      if (!shown.has(el)) continue;   // 本来就是 out，别白写一次属性
      shown.delete(el);
      el.dataset.fadestatus = 'out';
    }
  };

  for (const el of els) {
    const cfg = readConfig(el);

    // 1. 先把位移 / 时长 / 缓动写进 CSS 变量（与样式表是否就绪无关，写在元素上是即时的）
    const offset = resolveOffset(cfg.angle, cfg.distance);
    const delay = cfg.delayMs
      + (cfg.staggerMs > 0 && cfg.staggerScope ? staggerIndex(el, cfg.staggerScope) * cfg.staggerMs : 0);
    el.style.setProperty('--fadein-x', offset.x);
    el.style.setProperty('--fadein-y', offset.y);
    el.style.setProperty('--fadein-duration', `${cfg.durationMs}ms`);
    el.style.setProperty('--fadein-delay', `${delay}ms`);
    el.style.setProperty('--fadein-easing', cfg.easing);

    // 2. 再定初态
    if (off || cfg.threshold === null) {
      // 关掉：**不写状态属性** = 就停在最终态（可见、无动画），不藏也不观察
      continue;
    }

    configs.set(el, cfg);
    if (isRectVisible(el.getBoundingClientRect(), cfg.threshold)) {
      // 首屏内：当场就是最终态，不写属性也不播（登记进 shown，别被后续回调带上台）
      shown.add(el);
    } else {
      el.dataset.fadestatus = 'out';
    }

    // 3. 按阈值分组观察
    let observer = observers.get(cfg.threshold);
    if (!observer) {
      observer = new IntersectionObserver(onEntries, { threshold: thresholdList(cfg.threshold) });
      observers.set(cfg.threshold, observer);
    }
    observer.observe(el);
  }
}
