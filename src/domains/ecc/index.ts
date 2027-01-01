/**
 * 椭圆曲线纯域函数。
 *
 * 教学用小素数曲线（F17：y² = x³ + 2x + 2），全部手工可算：
 * 反元素查 ROM 表，点加/倍点用斜率公式，标量乘是 double-and-add。
 */

export type Point = readonly [number, number]

export interface Curve {
  readonly p: number
  readonly a: number
  readonly b: number
}

/** 模 p 规范到 [0, p)。 */
export function mod(a: number, p: number): number {
  return ((a % p) + p) % p
}

/** 模 p 乘法逆元（Fermat 小定理：a^(p−2)）。 */
export function invMod(a: number, p: number): number {
  const x = mod(a, p)
  if (x === 0) throw new Error('0 没有逆元')
  let result = 1
  let base = x
  let exp = p - 2
  while (exp > 0) {
    if (exp & 1) result = (result * base) % p
    base = (base * base) % p
    exp >>= 1
  }
  return result
}

/** 点是否在曲线上（不含无穷远点）。 */
export function onCurve(point: Point, curve: Curve): boolean {
  const [x, y] = point
  const lhs = mod(y * y, curve.p)
  const rhs = mod(x * x * x + curve.a * x + curve.b, curve.p)
  return lhs === rhs
}

/**
 * 点加：P + Q。Q 为 null 表示无穷远点（群单位元）。
 * P + (−P) = 无穷远 → 返回 null。
 */
export function pointAdd(P: Point | null, Q: Point | null, curve: Curve): Point | null {
  if (P === null) return Q
  if (Q === null) return P
  const [x1, y1] = P
  const [x2, y2] = Q
  const { p } = curve
  let m: number
  if (x1 === x2 && y1 === y2) {
    // 倍点：切线斜率 (3x² + a) / 2y
    if (y1 === 0) return null
    m = mod((3 * x1 * x1 + curve.a) * invMod(2 * y1, p), p)
  } else if (x1 === x2) {
    // 同一 x、相反 y → 无穷远
    return null
  } else {
    m = mod((y2 - y1) * invMod(x2 - x1, p), p)
  }
  const x3 = mod(m * m - x1 - x2, p)
  const y3 = mod(m * (x1 - x3) - y1, p)
  return [x3, y3]
}

/** 标量乘：k·P（k ≥ 0，二进制 double-and-add）。 */
export function scalarMul(k: number, P: Point | null, curve: Curve): Point | null {
  let result: Point | null = null
  let addend: Point | null = P
  let n = k
  while (n > 0) {
    if (n & 1) result = pointAdd(result, addend, curve)
    addend = pointAdd(addend, addend, curve)
    n >>= 1
  }
  return result
}

/** 枚举 F_p 上仿射点（不含无穷远点），按 x 递增、y 递增。 */
export function curvePoints(curve: Curve): Point[] {
  const points: Point[] = []
  for (let x = 0; x < curve.p; x++) {
    const rhs = mod(x * x * x + curve.a * x + curve.b, curve.p)
    for (let y = 0; y < curve.p; y++) {
      if (mod(y * y, curve.p) === rhs) points.push([x, y])
    }
  }
  return points
}

/** 每个 x 对应的 y 解个数（0 / 1 / 2）。 */
export function yCounts(curve: Curve): number[] {
  const counts: number[] = []
  for (let x = 0; x < curve.p; x++) {
    const rhs = mod(x * x * x + curve.a * x + curve.b, curve.p)
    let c = 0
    for (let y = 0; y < curve.p; y++) {
      if (mod(y * y, curve.p) === rhs) c++
    }
    counts.push(c)
  }
  return counts
}

/** 点的阶：最小的 k ≥ 1 使 k·P = ∞。 */
export function pointOrder(P: Point, curve: Curve, limit = 200): number {
  let acc: Point | null = null
  for (let k = 1; k <= limit; k++) {
    acc = pointAdd(acc, P, curve)
    if (acc === null) return k
  }
  return -1
}

/** 实数曲线上的弦：给定 P、Q，斜率 m、第三交点 x3 与反射后的 y3（整数变体专用）。 */
export function realChord(
  P: Point,
  Q: Point,
): { readonly m: number; readonly x3: number; readonly yBefore: number; readonly y3: number } {
  const [x1, y1] = P
  const [x2, y2] = Q
  const m = (y2 - y1) / (x2 - x1)
  const x3 = m * m - x1 - x2
  const yBefore = y1 + m * (x3 - x1)
  return { m, x3, yBefore, y3: -yBefore }
}

/** ECDH 共享点：d·(e·G) 应等于 e·(d·G)。 */
export function ecdhShared(d: number, peerPublic: Point, curve: Curve): Point | null {
  return scalarMul(d, peerPublic, curve)
}

export interface EcdsaSig {
  readonly r: number
  readonly s: number
}

/** ECDSA 签名（n 为 G 的阶）：r = (kG).x mod n；s = k⁻¹(z + r·d) mod n。 */
export function ecdsaSign(
  z: number,
  d: number,
  k: number,
  G: Point,
  curve: Curve,
  n: number,
): EcdsaSig {
  const R = scalarMul(k, G, curve) as Point
  const r = mod(R[0], n)
  const s = mod(invMod(k, n) * (z + r * d), n)
  return { r, s }
}

/** ECDSA 验证：w = s⁻¹；u1 = z·w；u2 = r·w；检查 (u1·G + u2·Q).x ≡ r (mod n)。 */
export function ecdsaVerify(
  z: number,
  sig: EcdsaSig,
  Q: Point,
  G: Point,
  curve: Curve,
  n: number,
): boolean {
  const w = invMod(sig.s, n)
  const u1 = mod(z * w, n)
  const u2 = mod(sig.r * w, n)
  const P = pointAdd(scalarMul(u1, G, curve), scalarMul(u2, Q, curve), curve)
  if (P === null) return false
  return mod(P[0], n) === sig.r
}

/** nonce 重用恢复：同一 k 的两份签名（同 r）→ 反解 k 与私钥 d。 */
export function nonceReuseRecover(
  s1: number,
  s2: number,
  z1: number,
  z2: number,
  r: number,
  n: number,
): { readonly k: number; readonly d: number } {
  const k = mod((z1 - z2) * invMod(mod(s1 - s2, n), n), n)
  const d = mod((s1 * k - z1) * invMod(r, n), n)
  return { k, d }
}

/** 模 p 逆元 ROM 表（p 为素数）：下标 1..p−1。 */
export function inverseTable(p: number): readonly number[] {
  const table: number[] = [0]
  for (let i = 1; i < p; i++) table.push(invMod(i, p))
  return table
}
