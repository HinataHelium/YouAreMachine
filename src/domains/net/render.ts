/**
 * 网络域 · 浏览器渲染流水线需要的纯计算：
 *   - CSS 选择器特异性与级联胜者
 *   - 绘制顺序（z-index 只对定位元素生效）
 *   - 2D 变换矩阵合成（translate / scale / rotate）
 */

export interface Specificity {
  readonly id: number
  readonly cls: number
  readonly type: number
}

/** 只支持本关用到的简单选择器：元素名、.class、#id，可组合 */
export function specificity(selector: string): Specificity {
  let id = 0
  let cls = 0
  let type = 0
  for (const token of selector.trim().split(/\s+/)) {
    const parts = token.match(/^[a-zA-Z][\w-]*|[.#][\w-]+/g) ?? []
    for (const part of parts) {
      if (part.startsWith('#')) id += 1
      else if (part.startsWith('.')) cls += 1
      else type += 1
    }
  }
  return { id, cls, type }
}

/** a 比 b 更具体返回正数，b 更具体返回负数，平手返回 0 */
export function compareSpecificity(a: Specificity, b: Specificity): number {
  if (a.id !== b.id) return a.id - b.id
  if (a.cls !== b.cls) return a.cls - b.cls
  return a.type - b.type
}

export interface CascadeRule {
  readonly index: number
  readonly selector: string
  readonly width: number
}

/** 级联胜者：特异性高的赢；特异性相同取源码里靠后的 */
export function cascadeWinner(rules: readonly CascadeRule[]): CascadeRule {
  let winner = rules[0] as CascadeRule
  for (const rule of rules.slice(1)) {
    const diff = compareSpecificity(specificity(rule.selector), specificity(winner.selector))
    if (diff > 0 || (diff === 0 && rule.index > winner.index)) winner = rule
  }
  return winner
}

export interface PaintBox {
  readonly index: number
  readonly position: 'static' | 'relative'
  readonly zIndex: number | null
}

/**
 * 简化绘制顺序：
 *   - 负 z-index 的定位元素最先画（z 升序，同 z 按 DOM 顺序）
 *   - 普通流（static 与 z-index:auto 的定位元素）按 DOM 顺序
 *   - 正 z-index 的定位元素最后画（z 升序，同 z 按 DOM 顺序）
 */
export function paintOrder(boxes: readonly PaintBox[]): number[] {
  const effective = boxes.map((box) => ({
    index: box.index,
    z: box.position === 'relative' ? (box.zIndex ?? 0) : 0,
  }))
  const domIndex = (index: number) => boxes.findIndex((box) => box.index === index)
  const sortGroup = (group: typeof effective) =>
    group.sort((a, b) => a.z - b.z || domIndex(a.index) - domIndex(b.index))
  const negative = sortGroup(effective.filter((box) => box.z < 0))
  const normal = effective.filter((box) => box.z === 0)
  const positive = sortGroup(effective.filter((box) => box.z > 0))
  return [...negative, ...normal, ...positive].map((box) => box.index)
}

/** CSS matrix(a,b,c,d,e,f)：x' = a·x + c·y + e，y' = b·x + d·y + f */
export type Mat2D = readonly [number, number, number, number, number, number]

export function translate(tx: number, ty: number): Mat2D {
  return [1, 0, 0, 1, tx, ty]
}

export function scale(sx: number, sy = sx): Mat2D {
  return [sx, 0, 0, sy, 0, 0]
}

export function rotate(degrees: number): Mat2D {
  const rad = (degrees * Math.PI) / 180
  const cos = Math.round(Math.cos(rad) * 1e12) / 1e12
  const sin = Math.round(Math.sin(rad) * 1e12) / 1e12
  return [cos, sin, -sin, cos, 0, 0]
}

/** 矩阵乘法 m1 ∘ m2：先作用 m2，再作用 m1 */
export function mulMat(m1: Mat2D, m2: Mat2D): Mat2D {
  const [a1, b1, c1, d1, e1, f1] = m1
  const [a2, b2, c2, d2, e2, f2] = m2
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ]
}

export type TransformOp =
  | { readonly kind: 'translate'; readonly tx: number; readonly ty: number }
  | { readonly kind: 'scale'; readonly s: number }
  | { readonly kind: 'rotate'; readonly deg: number }

/** 变换列表按 CSS 的写法从左到右乘：右边的先作用在点上 */
export function composeTransforms(ops: readonly TransformOp[]): Mat2D {
  let matrix: Mat2D = [1, 0, 0, 1, 0, 0]
  for (const op of ops) {
    const next =
      op.kind === 'translate'
        ? translate(op.tx, op.ty)
        : op.kind === 'scale'
          ? scale(op.s)
          : rotate(op.deg)
    matrix = mulMat(matrix, next)
  }
  return matrix
}
