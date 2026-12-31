/**
 * 伪随机数发生器家族。
 *
 * 这一章要讲清的核心区别：
 *   **看起来随机** ≠ **不可预测**
 *
 * 四个发生器，状态越来越大、输出函数越来越讲究：
 *   LCG      一个字的线性递推       —— 低位几乎是规律的
 *   Xorshift 一个字的移位异或       —— 快，但状态就一个字，周期上限 2³²−1
 *   PCG      LCG + 输出置换         —— 把"状态推进"和"输出"解耦
 *   MT19937  624 个字的状态         —— 统计性质极好，但整体是 GF(2) 线性的
 *
 * 最后一条是关键：MT 的 624 个输出足以恢复整个状态，所以它**不能**当密码学随机数。
 */

export const MASK32 = 0xffffffff

export function rotl32(value: number, shift: number): number {
  const v = value >>> 0
  const s = shift & 31
  if (s === 0) return v
  return ((v << s) | (v >>> (32 - s))) >>> 0
}

export function hex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0')
}

// ---------------------------------------------------------------------------
// LCG
// ---------------------------------------------------------------------------

/** Numerical Recipes 的参数：a = 1664525，c = 1013904223，m = 2³² */
export const LCG_A = 1664525
export const LCG_C = 1013904223

export function lcgNext(x: number): number {
  return (Math.imul(LCG_A, x >>> 0) + LCG_C) >>> 0
}

/** 连续 n 步 */
export function lcgSequence(x0: number, count: number): number[] {
  const out: number[] = []
  let value = x0 >>> 0
  for (let index = 0; index < count; index++) {
    value = lcgNext(value)
    out.push(value)
  }
  return out
}

/**
 * 最低位序列。
 * a 与 c 都是奇数 ⇒ 最低位每步必翻转 ⇒ 0,1,0,1,…
 */
export function lcgLowBitSequence(x0: number, count: number): number[] {
  return lcgSequence(x0, count).map((value) => value & 1)
}

export interface Lcg8Params {
  readonly a: number
  readonly c: number
}

/**
 * 8 位玩具 LCG 的暴力破解：给定至少 4 个连续输出，遍历 256×256 组 (a, c)。
 * 返回所有命中参数（通常唯一），用来把"32 位破解"的计算量摊开到能亲手看一遍的规模。
 */
export function lcgSolve8(outputs: readonly number[]): readonly Lcg8Params[] {
  if (outputs.length < 4) return []
  const hits: Lcg8Params[] = []
  for (let a = 0; a < 256; a++) {
    for (let c = 0; c < 256; c++) {
      let ok = true
      for (let i = 1; i < outputs.length; i++) {
        const expected = (a * (outputs[i - 1] as number) + c) & 0xff
        if (expected !== outputs[i]) {
          ok = false
          break
        }
      }
      if (ok) hits.push({ a, c })
    }
  }
  return hits
}

// ---------------------------------------------------------------------------
// Xorshift32（Marsaglia）
// ---------------------------------------------------------------------------

export function xorshift32(x: number): number {
  let v = x >>> 0
  v = (v ^ (v << 13)) >>> 0
  v = (v ^ (v >>> 17)) >>> 0
  v = (v ^ (v << 5)) >>> 0
  return v >>> 0
}

/** 逐步展开，供关卡逐步验证 */
export interface ShiftStep {
  readonly index: number
  readonly label: string
  readonly before: number
  readonly after: number
}

export function xorshiftSteps(x: number): ShiftStep[] {
  const steps: ShiftStep[] = []
  let v = x >>> 0

  const apply = (label: string, next: number) => {
    steps.push({ index: steps.length, label, before: v, after: next >>> 0 })
    v = next >>> 0
  }

  apply('x ^= x << 13', v ^ (v << 13))
  apply('x ^= x >>> 17', v ^ (v >>> 17))
  apply('x ^= x << 5', v ^ (v << 5))
  return steps
}

/**
 * 撤销 x ^= x << k：y[i] = x[i] ^ x[i−k]，从低位往高位解，
 * 已恢复的 x[i−k] 决定要不要把 y[i] 翻回来。
 */
export function undoShiftLeftXor(y: number, k: number): number {
  let v = y >>> 0
  for (let i = k; i < 32; i++) {
    if (((v >>> (i - k)) & 1) === 1) v = (v ^ (1 << i)) >>> 0
  }
  return v >>> 0
}

/** 撤销 x ^= x >>> k：y[i] = x[i] ^ x[i+k]，从高位往低位解 */
export function undoShiftRightXor(y: number, k: number): number {
  let v = y >>> 0
  for (let i = 31 - k; i >= 0; i--) {
    if (((v >>> (i + k)) & 1) === 1) v = (v ^ (1 << i)) >>> 0
  }
  return v >>> 0
}

/** 三步 xorshift 的逆，回到起点 */
export function xorshiftInverse(x: number): number {
  let v = undoShiftLeftXor(x, 5)
  v = undoShiftRightXor(v, 17)
  return undoShiftLeftXor(v, 13)
}

// ---------------------------------------------------------------------------
// PCG 的输出函数
// ---------------------------------------------------------------------------

/**
 * PCG 的核心思路：状态推进用 LCG（便宜），输出之前再过一道置换（修质量）。
 * 这样即使底层 LCG 的低位很糟，输出也看不出规律。
 */
export function pcgShift(state: number): number {
  const x = state >>> 0
  return (x ^ (x >>> 18)) >>> 0
}

export function pcgOutput(state: number): number {
  return rotl32(pcgShift(state), 27)
}

// ---------------------------------------------------------------------------
// MT19937
// ---------------------------------------------------------------------------

const N = 624
const M = 397
const MATRIX_A = 0x9908b0df
const UPPER = 0x80000000
const LOWER = 0x7fffffff

/** tempering 的四步（可逆，只是把位搅匀，不是加密） */
export interface TemperStep {
  readonly index: number
  readonly label: string
  readonly before: number
  readonly after: number
}

export function temper(state: number): number {
  let y = state >>> 0
  y = (y ^ (y >>> 11)) >>> 0
  y = (y ^ ((y << 7) & 0x9d2c5680)) >>> 0
  y = (y ^ ((y << 15) & 0xefc60000)) >>> 0
  y = (y ^ (y >>> 18)) >>> 0
  return y >>> 0
}

export function temperSteps(state: number): TemperStep[] {
  const steps: TemperStep[] = []
  let y = state >>> 0
  const apply = (label: string, next: number) => {
    steps.push({ index: steps.length, label, before: y, after: next >>> 0 })
    y = next >>> 0
  }
  apply('y ^= y >>> 11', y ^ (y >>> 11))
  apply('y ^= (y << 7) & 0x9d2c5680', y ^ ((y << 7) & 0x9d2c5680))
  apply('y ^= (y << 15) & 0xefc60000', y ^ ((y << 15) & 0xefc60000))
  apply('y ^= y >>> 18', y ^ (y >>> 18))
  return steps
}

/** 撤销最后一步 tempering：y ← y ⊕ (y >>> 18)，这一步自身就是逆 */
export function undoLastTemper(y: number): number {
  const v = y >>> 0
  return (v ^ (v >>> 18)) >>> 0
}

/** 撤销 y ^= (x << k) & mask：从左到右逐位恢复被移走的高位 */
export function undoShiftMaskedLeft(y: number, k: number, mask: number): number {
  let v = y >>> 0
  for (let i = k; i < 32; i++) {
    if (((mask >>> i) & 1) === 1 && ((v >>> (i - k)) & 1) === 1) {
      v = (v ^ (1 << i)) >>> 0
    }
  }
  return v >>> 0
}

/**
 * 完整逆 tempering：四步倒着解。
 * 左移掩码那两步的高位被截断，不能靠位移直接还原，只能逐位从低位往高位反推。
 */
export function untemper(y: number): number {
  let v = undoLastTemper(y)
  v = undoShiftMaskedLeft(v, 15, 0xefc60000)
  v = undoShiftMaskedLeft(v, 7, 0x9d2c5680)
  return undoShiftRightXor(v, 11)
}

/** N=8 的玩具 MT：状态只有 8 个字，让 624 字的状态恢复能在界面上亲手完成 */
export class Mt19937Small {
  readonly size: number
  private mt: Uint32Array
  private index: number

  constructor(seed: number, size = 8) {
    this.size = size
    this.mt = new Uint32Array(size)
    this.mt[0] = seed >>> 0
    for (let i = 1; i < size; i++) {
      const prev = this.mt[i - 1] as number
      this.mt[i] = (Math.imul(1812433253, prev ^ (prev >>> 30)) + i) >>> 0
    }
    this.index = size
  }

  private twist(): void {
    const n = this.size
    for (let i = 0; i < n; i++) {
      const y = ((this.mt[i] as number) & UPPER) | ((this.mt[(i + 1) % n] as number) & LOWER)
      this.mt[i] = ((this.mt[(i + 2) % n] as number) ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0
    }
    this.index = 0
  }

  nextU32(): number {
    if (this.index >= this.size) this.twist()
    const y = this.mt[this.index] as number
    this.index++
    return temper(y)
  }

  stateWord(index: number): number {
    return this.mt[index % this.size] as number
  }
}

export class Mt19937 {
  private mt = new Uint32Array(N)
  private index = N

  constructor(seed: number) {
    this.mt[0] = seed >>> 0
    for (let i = 1; i < N; i++) {
      const prev = this.mt[i - 1] as number
      this.mt[i] = (Math.imul(1812433253, prev ^ (prev >>> 30)) + i) >>> 0
    }
  }

  private twist(): void {
    for (let i = 0; i < N; i++) {
      const y = ((this.mt[i] as number) & UPPER) | ((this.mt[(i + 1) % N] as number) & LOWER)
      this.mt[i] = ((this.mt[(i + M) % N] as number) ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0)) >>> 0
    }
    this.index = 0
  }

  /** 取出一个 32 位输出（状态字已经过 tempering） */
  nextU32(): number {
    if (this.index >= N) this.twist()
    const y = this.mt[this.index] as number
    this.index++
    return temper(y)
  }

  /** 直接读第 i 个状态字（未 tempering），供教学展示 */
  stateWord(index: number): number {
    return this.mt[index % N] as number
  }
}
