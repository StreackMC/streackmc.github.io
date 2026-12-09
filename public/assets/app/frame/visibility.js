/**
 * Streack Framework · 可见性判定（IntersectionObserver 的公共语义）
 *
 * 两个组件共用同一套「够不够算在视窗里」的判据，免得各自实现出细微差异：
 *   · loop-cards —— 离屏即停：不满阈值就掐掉动画循环
 *   · fadein     —— 进视窗才播：满阈值就播入场动画
 *
 * 判据本身是「目标被看到的部分占它自身的比例」，默认 0.2。
 * 但容器比视口还大时这个比例的上限够不到阈值（10 屏高的容器永远 ≤ 0.1），
 * 于是退回看「它盖住了视口多少」——否则一个占满屏的元素明明在眼前却永远不触发。
 */

/** 缺省阈值：目标面积有 20% 进了视窗 */
export const INTERSECT_DEFAULT = 0.2;

/** 视为「关闭该机制」的字符串写法 */
const OFF_RE = /^(off|none|false|never)$/i;

/**
 * 解析阈值属性
 * @param {string|null|undefined} raw 属性原文
 * @param {number} [fallback=INTERSECT_DEFAULT] 无法解析时的回退值
 * @returns {number|null} 0 ~ 1；写 off / none / false / never 时返回 null（= 关闭该机制）
 */
export function parseThreshold(raw, fallback = INTERSECT_DEFAULT) {
  const s = String(raw ?? '').trim();
  if (OFF_RE.test(s)) return null;
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}

/**
 * 生成 IntersectionObserver 的阈值列表
 *
 * 0 必留（完全离开 / 重新进入各来一次回调）；再按 0.05 的步长铺到目标阈值。
 * 铺细步长不是为了精度，而是为了「目标比视口还大」的情形：这时 intersectionRatio
 * 的上限本身就可能低于目标阈值（见文件头说明），只有中间那些阈值才会给出回调，
 * isEntryVisible 才有机会改用「盖住视口多少」来判断。
 * @param {number} t 目标阈值 0 ~ 1
 * @returns {number[]} 递增的阈值数组
 */
export function thresholdList(t) {
  const list = [0];
  if (!(t > 0)) return list;
  for (let v = 0.05; v < t - 0.001; v += 0.05) list.push(Math.round(v * 100) / 100);
  list.push(t);
  return list;
}

/**
 * 这条交叉记录算不算「已经进视窗、可以动」
 *
 * 主判据是目标被看到的部分占它自身的比例；目标比视口大时退回「盖住视口多少」。
 * @param {IntersectionObserverEntry} entry
 * @param {number} threshold 0 ~ 1（0 = 露出一点就算）
 * @returns {boolean}
 */
export function isEntryVisible(entry, threshold) {
  if (!entry.isIntersecting) return false;
  if (entry.intersectionRatio + 0.001 >= threshold) return true;
  const root = entry.rootBounds;
  const rect = entry.intersectionRect;
  if (!root || !rect) return false;
  const rootArea = root.width * root.height;
  if (!(rootArea > 0)) return false;
  return (rect.width * rect.height) / rootArea + 0.001 >= threshold;
}

/**
 * isEntryVisible 的同步版本：拿 getBoundingClientRect 直接判
 *
 * 用途是「初始化时给元素定初态」—— 那一刻还没有任何 IO 回调，
 * 必须当场决定它是直接显示还是先藏着等滚进来，否则首屏内容会闪一下。
 * 注意它按**视口**裁剪，不追内部的滚动容器：只作初值，随后第一次 IO 回调就会纠正。
 * @param {DOMRect} rect
 * @param {number} threshold 0 ~ 1
 * @returns {boolean}
 */
export function isRectVisible(rect, threshold) {
  const vw = window.innerWidth || 0;
  const vh = window.innerHeight || 0;
  if (!(vw > 0) || !(vh > 0) || !rect) return false;
  if (!(rect.width > 0) || !(rect.height > 0)) return false;

  const seenW = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
  const seenH = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
  if (!(seenW > 0) || !(seenH > 0)) return false;

  const seen = seenW * seenH;
  if (seen / (rect.width * rect.height) + 0.001 >= threshold) return true;
  return seen / (vw * vh) + 0.001 >= threshold;
}
