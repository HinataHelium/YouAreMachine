/**
 * 变换域：DFT、radix-2 FFT、IFFT、幅度谱、倒谱，以及蝶形网络的分级计划。
 *
 * 约定：
 *   - 正变换 X[k] = Σ x[n]·e^(−j2πkn/N)
 *   - 逆变换 x[n] = (1/N)·Σ X[k]·e^(+j2πkn/N)
 *   - FFT 采用 DIT（按时间抽取）+ 位反转输入，蝶形在原地覆盖
 *
 * 蝶形计划（butterflyPlan）是把"每一级、每一个蝶形"摊开给关卡用的：
 * 玩家在关卡里做的顺序，和这里给出的顺序必须是同一个。
 */

import { type Complex, cAdd, cMul, cSub, twiddle } from './complex'

/** 朴素 DFT（O(N²)），用来当 FFT 的裁判 */
export function dft(
  inputRe: readonly number[],
  inputIm: readonly number[],
): { re: number[]; im: number[] } {
  const n = inputRe.length
  const re = new Array<number>(n).fill(0)
  const im = new Array<number>(n).fill(0)
  for (let k = 0; k < n; k++) {
    let sumRe = 0
    let sumIm = 0
    for (let t = 0; t < n; t++) {
      const angle = (-2 * Math.PI * k * t) / n
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const xr = inputRe[t] as number
      const xi = inputIm[t] as number
      sumRe += xr * cos - xi * sin
      sumIm += xr * sin + xi * cos
    }
    re[k] = sumRe
    im[k] = sumIm
  }
  return { re, im }
}

/** 复数数组版 DFT */
export function dftComplex(values: readonly Complex[]): Complex[] {
  const { re, im } = dft(
    values.map((value) => value.re),
    values.map((value) => value.im),
  )
  return re.map((value, index) => ({ re: value, im: im[index] as number }))
}

/** 位反转：把 index 的 bits 位反过来 */
export function bitReverse(index: number, bits: number): number {
  let result = 0
  for (let i = 0; i < bits; i++) {
    result = (result << 1) | ((index >> i) & 1)
  }
  return result
}

/** FFT 的级数：log2(N) */
export function fftStages(n: number): number {
  return Math.log2(n)
}

export function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0
}

/** 迭代式 radix-2 FFT，长度必须是 2 的幂 */
export function fft(
  inputRe: readonly number[],
  inputIm: readonly number[],
): { re: number[]; im: number[] } {
  const n = inputRe.length
  if (!isPowerOfTwo(n)) {
    throw new Error('FFT 的长度必须是 2 的幂')
  }
  const re = [...inputRe]
  const im = [...inputIm]
  const bits = Math.log2(n)

  for (let i = 0; i < n; i++) {
    const j = bitReverse(i, bits)
    if (j > i) {
      const tr = re[i] as number
      re[i] = re[j] as number
      re[j] = tr
      const ti = im[i] as number
      im[i] = im[j] as number
      im[j] = ti
    }
  }

  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2
    const step = (-2 * Math.PI) / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const angle = step * k
        const wr = Math.cos(angle)
        const wi = Math.sin(angle)
        const i0 = start + k
        const i1 = start + k + half
        const tr = wr * (re[i1] as number) - wi * (im[i1] as number)
        const ti = wr * (im[i1] as number) + wi * (re[i1] as number)
        re[i1] = (re[i0] as number) - tr
        im[i1] = (im[i0] as number) - ti
        re[i0] = (re[i0] as number) + tr
        im[i0] = (im[i0] as number) + ti
      }
    }
  }

  return { re, im }
}

/** 复数数组版 FFT */
export function fftComplex(values: readonly Complex[]): Complex[] {
  const { re, im } = fft(
    values.map((value) => value.re),
    values.map((value) => value.im),
  )
  return re.map((value, index) => ({ re: value, im: im[index] as number }))
}

/** 逆 FFT：共轭 → FFT → 共轭 → 除以 N */
export function ifft(
  inputRe: readonly number[],
  inputIm: readonly number[],
): { re: number[]; im: number[] } {
  const n = inputRe.length
  const { re, im } = fft(
    inputRe.map((value) => value),
    inputIm.map((value) => -value),
  )
  return {
    re: re.map((value) => value / n),
    im: im.map((value) => -value / n),
  }
}

/** 复数数组版 IFFT */
export function ifftComplex(values: readonly Complex[]): Complex[] {
  const { re, im } = ifft(
    values.map((value) => value.re),
    values.map((value) => value.im),
  )
  return re.map((value, index) => ({ re: value, im: im[index] as number }))
}

/** 幅度谱（只取前 N/2+1 个点，实信号的负频率是镜像） */
export function magnitudeSpectrum(signal: readonly number[]): number[] {
  const n = signal.length
  const { re, im } = fft(signal, new Array<number>(n).fill(0))
  const half = n / 2 + 1
  return Array.from({ length: half }, (_, k) => Math.hypot(re[k] as number, im[k] as number))
}

/** 对数幅度谱：20·log10(|X|)，加 floor 避免 log(0) */
export function logMagnitudeSpectrum(signal: readonly number[], floor = 1e-9): number[] {
  return magnitudeSpectrum(signal).map((value) => 20 * Math.log10(Math.max(value, floor)))
}

/**
 * 实倒谱：c = IFFT(log|FFT(x)|)。
 *
 * 只保留幅度、丢掉相位，所以它是"部分可逆"的：能看出周期结构，
 * 但重建不出原始波形。
 */
export function realCepstrum(signal: readonly number[]): number[] {
  const n = signal.length
  const mag = magnitudeSpectrum(signal)
  const full = new Array<number>(n).fill(0)
  for (let k = 0; k < mag.length; k++) {
    const value = Math.max(mag[k] as number, 1e-9)
    full[k] = Math.log(value)
    if (k > 0 && k < n - k) full[n - k] = full[k]
  }
  const { re } = ifft(full, new Array<number>(n).fill(0))
  return re
}

/**
 * 倒谱峰：在 [min, N/2] 里找最大值的下标（quefrency）。
 * 跳过 0 是因为它对应频谱整体包络，不是周期结构。
 */
export function cepstrumPeak(signal: readonly number[], min = 1): number {
  const cepstrum = realCepstrum(signal)
  const half = Math.floor(signal.length / 2)
  let best = min
  let bestValue = Number.NEGATIVE_INFINITY
  for (let q = min; q <= half; q++) {
    const value = cepstrum[q] as number
    if (value > bestValue) {
      bestValue = value
      best = q
    }
  }
  return best
}

/** 单个蝶形的描述：输入位置 a/b，旋转因子 W_size^k */
export interface Butterfly {
  /** 第几级，从 0 开始 */
  readonly stage: number
  /** 这一级的块长（2、4、8…） */
  readonly size: number
  /** 上半支路的下标 */
  readonly a: number
  /** 下半支路的下标 */
  readonly b: number
  /** 旋转因子的分母：N = size */
  readonly wN: number
  /** 旋转因子的分子 */
  readonly wK: number
  readonly w: Complex
}

/**
 * 把 radix-2 DIT 的蝶形网络整张摊开。
 *
 * 顺序就是关卡里玩家要走的顺序：先位反转，再逐级、逐块、逐蝶形。
 * N = 4 时是 2 级 4 个蝶形；N = 8 时是 3 级 12 个蝶形。
 */
export function butterflyPlan(n: number): Butterfly[] {
  if (!isPowerOfTwo(n)) throw new Error('蝶形网络的长度必须是 2 的幂')
  const plan: Butterfly[] = []
  let stage = 0
  for (let size = 2; size <= n; size *= 2, stage++) {
    const half = size / 2
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        plan.push({
          stage,
          size,
          a: start + k,
          b: start + k + half,
          wN: size,
          wK: k,
          w: twiddle(size, k),
        })
      }
    }
  }
  return plan
}

/** 一次蝶形：t = W·b，输出 a+t 与 a−t */
export function butterfly(
  a: Complex,
  b: Complex,
  w: Complex,
): { product: Complex; sum: Complex; diff: Complex } {
  const product = cMul(w, b)
  return { product, sum: cAdd(a, product), diff: cSub(a, product) }
}

/** 按位反转重排输入，这是 FFT 的第一件事 */
export function bitReverseOrder(values: readonly Complex[]): Complex[] {
  const n = values.length
  const bits = Math.log2(n)
  const out = new Array<Complex>(n)
  for (let i = 0; i < n; i++) out[bitReverse(i, bits)] = values[i] as Complex
  return out
}

/** 运算量对比：直接 DFT 要 N² 次复数乘，radix-2 FFT 要 (N/2)·log2N 次 */
export function fftOpCount(n: number): { directMults: number; fftMults: number; stages: number } {
  const log = Math.log2(n)
  return { directMults: n * n, fftMults: (n / 2) * log, stages: log }
}

/** 2 点 DFT：只有加减，这是所有蝶形的原子操作 */
export function dft2(re: readonly number[], im: readonly number[]): { re: number[]; im: number[] } {
  const r0 = re[0] as number
  const i0 = im[0] as number
  const r1 = re[1] as number
  const i1 = im[1] as number
  return { re: [r0 + r1, r0 - r1], im: [i0 + i1, i0 - i1] }
}
