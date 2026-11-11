/**
 * 把 GF(2⁸) 讲成代数，而不是"一堆查表技巧"。
 *
 * 这里只放"教学用的表示层"：多项式写法、幂循环、本原元判定。
 * 真正的运算仍然只来自 gf.ts 的 mul / xtime / inv，绝不另写一份。
 */

import { inv, mul, xtime } from './gf'

/** 乘法群的阶：2⁸ - 1 */
export const MULTIPLICATIVE_ORDER = 255

/** 多项式的次数；0 多项式记为 -1。接受任意非负整数，便于讲 m(x) 的次数 */
export function degree(value: number): number {
  let v = Math.max(0, Math.trunc(value))
  let d = -1
  while (v > 0) {
    d++
    v >>= 1
  }
  return d
}

/** 把字节写成 GF(2)[x] 里的多项式，例如 0x57 → x^6 + x^4 + x^2 + x + 1 */
export function polyString(value: number): string {
  const v = value & 0xff
  if (v === 0) return '0'
  const terms: string[] = []
  for (let i = 7; i >= 0; i--) {
    if (((v >> i) & 1) === 0) continue
    if (i === 0) terms.push('1')
    else if (i === 1) terms.push('x')
    else terms.push(`x^${i}`)
  }
  return terms.join(' + ')
}

/** 按从高位到低位给出 8 个比特 */
export function bitsOf(value: number): number[] {
  return Array.from({ length: 8 }, (_, index) => ((value & 0xff) >> (7 - index)) & 1)
}

/** base 的幂循环：1, base, base², ... 共 255 项 */
export function powerCycle(base: number): number[] {
  const out: number[] = []
  let value = 1
  for (let index = 0; index < MULTIPLICATIVE_ORDER; index++) {
    out.push(value)
    value = mul(value, base)
  }
  return out
}

/**
 * 是否为乘法群的生成元（本原元）。
 * 阶为 255 ⟺ 这 255 个幂恰好遍历所有非零元素。
 */
export function isPrimitive(base: number): boolean {
  if (base === 0) return false
  return multiplicativeOrder(base) === MULTIPLICATIVE_ORDER
}

/**
 * 元素的乘法阶：最小的 k 使 base^k = 1。
 *
 * AES 用的 m(x) = x^8+x^4+x^3+x+1 是**不可约但不本原**的：
 * ord(x) = 51（255 = 3·5·17，51 = 3·17），所以 x 只生成 51 个元素的子群。
 * 这意味着做对数表时不能拿 x 当底，必须用 x+1（即 0x03），它的阶才是 255。
 */
export function multiplicativeOrder(base: number): number {
  const b = base & 0xff
  if (b === 0) return 0
  let value = 1
  for (let k = 1; k <= MULTIPLICATIVE_ORDER; k++) {
    value = mul(value, b)
    if (value === 1) return k
  }
  return -1
}

/** 以 base 为生成元的离散对数表：值 → 指数 */
export function discreteLog(base: number): Map<number, number> {
  const table = new Map<number, number>()
  powerCycle(base).forEach((value, exponent) => {
    if (!table.has(value)) table.set(value, exponent)
  })
  return table
}

/**
 * 用对数表求逆：a⁻¹ = g^(255 - log_g a)。
 * 这是"乘法群是循环群"最直接的用处 —— 乘法变成指数加法。
 */
export function inverseViaLog(value: number, base = 0x03): number | null {
  if (value === 0) return null
  const exponent = discreteLog(base).get(value)
  if (exponent === undefined) return null
  const cycle = powerCycle(base)
  const target = (MULTIPLICATIVE_ORDER - exponent) % MULTIPLICATIVE_ORDER
  return cycle[target] ?? null
}

/** 一次乘法的逐轮过程，供"你是机器"面板逐行展示 */
export interface MulRound {
  readonly round: number
  /** 本轮开始时的被乘数 */
  readonly multiplicand: number
  /** 本轮开始时的乘数 */
  readonly multiplier: number
  /** 本轮开始时的累加器 */
  readonly accumulator: number
  /** 乘数最低位，决定本轮是否异或 */
  readonly take: boolean
  /** 本轮结束后的累加器 */
  readonly nextAccumulator: number
}

/** 展开一次 GF(2⁸) 乘法的 8 轮 shift-and-add 过程 */
export function mulRounds(a: number, b: number): MulRound[] {
  const rounds: MulRound[] = []
  let multiplicand = a & 0xff
  let multiplier = b & 0xff
  let accumulator = 0
  for (let round = 0; round < 8; round++) {
    const take = (multiplier & 1) === 1
    const nextAccumulator = take ? accumulator ^ multiplicand : accumulator
    rounds.push({ round, multiplicand, multiplier, accumulator, take, nextAccumulator })
    accumulator = nextAccumulator
    multiplicand = xtime(multiplicand)
    multiplier >>= 1
  }
  return rounds
}

/** 用 a^254 求逆，纯粹为了在界面上展示两种等价做法 */
export function inverseViaPower(value: number): number {
  return inv(value)
}
