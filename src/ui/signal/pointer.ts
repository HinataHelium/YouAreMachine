/**
 * 指针 → 绘图区归一化坐标。
 *
 * 关键点：SVG 的 viewBox 不是数据范围。画布四周有坐标轴标签/标题占用的内边距，
 * 真正的绘图区是 [pad.left, viewW - pad.right] × [pad.top, viewH - pad.bottom]。
 * 如果直接拿整个 SVG 宽度去除，点选会稳定地往右下偏 —— 内边距越大偏得越多。
 *
 * 这个函数不碰 DOM，只吃 getBoundingClientRect 的数字，方便单元测试。
 */

export interface RectLike {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface BoxPadding {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export interface BoxPoint {
  /** 绘图区内的横向比例，0 = 左边界，1 = 右边界 */
  readonly u: number
  /** 绘图区内的纵向比例，0 = 上边界，1 = 下边界 */
  readonly v: number
  /** 点击是否落在绘图区内（坐标轴留白里为 false） */
  readonly inside: boolean
}

export function pointerToBox(
  clientX: number,
  clientY: number,
  rect: RectLike,
  viewWidth: number,
  viewHeight: number,
  pad: BoxPadding,
): BoxPoint {
  const width = rect.width || 1
  const height = rect.height || 1
  // 先换算到 SVG viewBox 坐标
  const svgX = ((clientX - rect.left) / width) * viewWidth
  const svgY = ((clientY - rect.top) / height) * viewHeight
  // 再扣掉绘图区内边距
  const innerW = viewWidth - pad.left - pad.right
  const innerH = viewHeight - pad.top - pad.bottom
  const rawU = innerW <= 0 ? 0 : (svgX - pad.left) / innerW
  const rawV = innerH <= 0 ? 0 : (svgY - pad.top) / innerH
  return {
    u: clamp01(rawU),
    v: clamp01(rawV),
    inside: rawU >= 0 && rawU <= 1 && rawV >= 0 && rawV <= 1,
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}
