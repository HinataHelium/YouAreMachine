/**
 * 语音处理域：Mel 刻度、声道共振器、倒谱包络、Mel 滤波器组、DCT-II。
 *
 * 和 DSP 域一样，这里的函数只做两件事：
 *   1. 关卡里展示的波形、频谱、倒谱、滤波器权重必须是真算出来的
 *   2. 每一关的终局都要和这里的纯函数逐项对拍
 */

import { convolve } from '../dsp/linear'
import { fft, realCepstrum } from '../dsp/transform'

/** Mel 刻度：mel(f) = 2595 · log10(1 + f / 700) */
export function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700)
}

/** Mel 刻度的反变换 */
export function melToHz(mel: number): number {
  return 700 * (10 ** (mel / 2595) - 1)
}

/** 周期脉冲串（声门激励）：每 period 个样本一个 1 */
export function pulseTrain(length: number, period: number): number[] {
  return Array.from({ length }, (_, index) => (index % period === 0 ? 1 : 0))
}

export function convolveTruncated(
  signal: readonly number[],
  kernel: readonly number[],
  length: number,
): number[] {
  return convolve(signal, kernel).slice(0, length)
}

/** 声道共振器：一对共轭极点 z = r·e^(±jθ) */
export interface ResonatorCoeffs {
  /** 差分方程 y[n] = x[n] + c1·y[n−1] + c2·y[n−2] 的一阶反馈系数 */
  readonly c1: number
  /** 二阶反馈系数，恒为 −r² */
  readonly c2: number
  readonly r: number
  /** 极点角，单位度 */
  readonly thetaDeg: number
}

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4
}

/**
 * 由极点半径与角度生成差分方程系数。
 * 系数保留 4 位小数：这是机器寄存器里真正装的值，玩家也要按它逐拍算。
 */
export function resonatorFromPole(r: number, thetaDeg: number): ResonatorCoeffs {
  const theta = (thetaDeg * Math.PI) / 180
  return {
    c1: round4(2 * r * Math.cos(theta)),
    c2: round4(-r * r),
    r,
    thetaDeg,
  }
}

/**
 * 共振器的冲激响应 / 任意输入响应：
 *   y[n] = x[n] + c1·y[n−1] + c2·y[n−2]，y[−1] = y[−2] = 0。
 */
export function resonatorResponse(
  coeffs: { readonly c1: number; readonly c2: number },
  length: number,
  input?: readonly number[],
): number[] {
  const y = new Array<number>(length).fill(0)
  for (let n = 0; n < length; n++) {
    const x = input ? (input[n] ?? 0) : n === 0 ? 1 : 0
    const prev1 = n >= 1 ? (y[n - 1] as number) : 0
    const prev2 = n >= 2 ? (y[n - 2] as number) : 0
    y[n] = x + coeffs.c1 * prev1 + coeffs.c2 * prev2
  }
  return y
}

/** 第 1..count 次谐波的频率：k·f0 */
export function harmonicFrequencies(f0: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => f0 * (index + 1))
}

/** 第 1..count 次谐波落在 N 点 FFT 的哪些 bin 上：k·f0·N / fs */
export function harmonicBins(f0: number, fs: number, n: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => ((index + 1) * f0 * n) / fs)
}

/** Nyquist 频率以下最多能放下多少次谐波 */
export function maxHarmonicBelowNyquist(f0: number, fs: number): number {
  return Math.floor(fs / 2 / f0)
}

/** 实信号的功率谱 |X[k]|²，只取 0..N/2 */
export function powerSpectrum(signal: readonly number[]): number[] {
  const n = signal.length
  const { re, im } = fft(signal, new Array<number>(n).fill(0))
  return Array.from({ length: n / 2 + 1 }, (_, k) => {
    const r = re[k] as number
    const i = im[k] as number
    return r * r + i * i
  })
}

/** 自然对数的幅度谱 ln|X[k]|（0..N/2） */
export function logMagnitudeNatural(signal: readonly number[], floor = 1e-9): number[] {
  return powerSpectrum(signal).map((value) => Math.log(Math.max(Math.sqrt(value), floor)))
}

/** 实倒谱（自然对数版），长度 N */
export function cepstrum(signal: readonly number[]): number[] {
  return realCepstrum(signal)
}

/**
 * 低阶 lifter：只用倒谱的 c[0..lifter] 重建对数包络。
 *   logH[k] = c[0] + 2·Σ_{q=1..L} c[q]·cos(2πqk/N)
 */
export function lifterEnvelope(
  cepstrumValues: readonly number[],
  lifter: number,
  n: number,
): number[] {
  const half = n / 2
  const out = new Array<number>(half + 1).fill(0)
  for (let k = 0; k <= half; k++) {
    let sum = cepstrumValues[0] ?? 0
    for (let q = 1; q <= lifter; q++) {
      sum += 2 * (cepstrumValues[q] ?? 0) * Math.cos((2 * Math.PI * q * k) / n)
    }
    out[k] = sum
  }
  return out
}

/** Mel 滤波器组里的一个三角滤波器 */
export interface MelFilter {
  /** 滤波器序号：1..M */
  readonly index: number
  readonly left: number
  readonly center: number
  readonly right: number
  /** 每个 FFT bin（0..N/2）上的权重，0 表示不在通带内 */
  readonly weights: readonly number[]
}

export interface MelFilterbank {
  readonly melMin: number
  readonly melMax: number
  readonly melStep: number
  /** M + 2 个等 mel 间隔的边界频率（Hz） */
  readonly edgesHz: readonly number[]
  readonly filters: readonly MelFilter[]
}

/** 在 [0, fMax] 上按等 mel 间隔铺 M 个三角滤波器 */
export function melFilterbank(
  fs: number,
  n: number,
  filters: number,
  fMax = fs / 2,
): MelFilterbank {
  const melMin = hzToMel(0)
  const melMax = hzToMel(fMax)
  const melStep = (melMax - melMin) / (filters + 1)
  const edgesHz = Array.from({ length: filters + 2 }, (_, index) =>
    melToHz(melMin + melStep * index),
  )
  const half = n / 2
  const list: MelFilter[] = []
  for (let i = 1; i <= filters; i++) {
    const left = edgesHz[i - 1] as number
    const center = edgesHz[i] as number
    const right = edgesHz[i + 1] as number
    const weights = Array.from({ length: half + 1 }, (_, k) => {
      const f = (k * fs) / n
      if (f <= left || f >= right) return 0
      if (f <= center) return (f - left) / (center - left)
      return (right - f) / (right - center)
    })
    list.push({ index: i, left, center, right, weights })
  }
  return { melMin, melMax, melStep, edgesHz, filters: list }
}

/** 每个滤波器对功率谱加权求和得到的频带能量 */
export function filterbankEnergies(
  power: readonly number[],
  filters: readonly MelFilter[],
): number[] {
  return filters.map((filter) =>
    filter.weights.reduce((sum, weight, bin) => sum + weight * (power[bin] ?? 0), 0),
  )
}

/**
 * 未归一化的 DCT-II：
 *   c[m] = Σ_{k=0..M−1} x[k]·cos(π·m·(k+0.5)/M)
 */
export function dct2(values: readonly number[], count: number): number[] {
  const m = values.length
  return Array.from({ length: count }, (_, order) => {
    let sum = 0
    for (let k = 0; k < m; k++) {
      sum += (values[k] as number) * Math.cos((Math.PI * order * (k + 0.5)) / m)
    }
    return sum
  })
}

/** dct2 的逆：x[k] = c[0]/M + (2/M)·Σ_{m≥1} c[m]·cos(π·m·(k+0.5)/M) */
export function idct2(coeffs: readonly number[], length: number): number[] {
  const m = length
  return Array.from({ length }, (_, k) => {
    let sum = (coeffs[0] ?? 0) / m
    for (let order = 1; order < coeffs.length; order++) {
      sum += (2 / m) * (coeffs[order] as number) * Math.cos((Math.PI * order * (k + 0.5)) / m)
    }
    return sum
  })
}
