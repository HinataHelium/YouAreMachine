/**
 * 窗函数与泄漏。
 *
 * 关卡里玩家选一个窗，然后看两件事：
 *   - 旁瓣压到多低（能不能盖住弱信号）
 *   - 主瓣宽了多少（还分不分得开近的两个频率）
 *
 * windowMetrics 是用真实 FFT 量出来的，不是查表写死的数字。
 */

import { magnitudeSpectrum } from './transform'

export type WindowName = 'rect' | 'hann' | 'hamming' | 'blackman'

export const WINDOW_NAMES: readonly WindowName[] = ['rect', 'hann', 'hamming', 'blackman']

export const WINDOW_TITLE: Record<WindowName, string> = {
  rect: '矩形窗',
  hann: 'Hann 窗',
  hamming: 'Hamming 窗',
  blackman: 'Blackman 窗',
}

/** 窗函数在位置 i（0..n−1）的值 */
export function windowValue(name: WindowName, index: number, n: number): number {
  const x = index / (n - 1)
  switch (name) {
    case 'rect':
      return 1
    case 'hann':
      return 0.5 - 0.5 * Math.cos(2 * Math.PI * x)
    case 'hamming':
      return 0.54 - 0.46 * Math.cos(2 * Math.PI * x)
    case 'blackman':
      return 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x)
  }
}

/** 给一段信号加窗 */
export function applyWindow(signal: readonly number[], name: WindowName): number[] {
  const n = signal.length
  return signal.map((value, index) => value * windowValue(name, index, n))
}

export interface WindowMetrics {
  readonly name: WindowName
  /** 最高旁瓣，dB（相对主瓣峰值，负数） */
  readonly sidelobeDb: number
  /** 主瓣宽度，单位是原始 N 点 DFT 的 bin（矩形窗是 2） */
  readonly mainLobeBins: number
  /** 等效噪声带宽，单位 bin */
  readonly enbwBins: number
}

/**
 * 用补零 FFT 量一个窗的真实指标。
 *
 * 补零不改变窗的形状，只是把频谱采样得更密，这样旁瓣峰值和零点位置都能量准。
 * 主瓣宽度按"第一对零点之间"算，换算回原始 N 点 DFT 的 bin。
 */
export function windowMetrics(name: WindowName, n: number, pad = 2048): WindowMetrics {
  const padded = new Array<number>(pad).fill(0)
  for (let i = 0; i < n; i++) padded[i] = windowValue(name, i, n)
  const mag = magnitudeSpectrum(padded)
  const peak = mag[0] as number
  const normalized = mag.map((value) => value / peak)

  let nullIndex = 1
  while (nullIndex < normalized.length - 1) {
    const current = normalized[nullIndex] as number
    const next = normalized[nullIndex + 1] as number
    if (next > current) break
    nullIndex++
  }

  let sidelobe = 0
  for (let k = nullIndex; k < normalized.length; k++) {
    const value = normalized[k] as number
    if (value > sidelobe) sidelobe = value
  }

  let sum = 0
  let sumSquares = 0
  for (let i = 0; i < n; i++) {
    const value = windowValue(name, i, n)
    sum += value
    sumSquares += value * value
  }
  const enbwBins = n * (sumSquares / (sum * sum))

  return {
    name,
    sidelobeDb: 20 * Math.log10(Math.max(sidelobe, 1e-12)),
    mainLobeBins: (2 * nullIndex * n) / pad,
    enbwBins,
  }
}

/** 四个窗的指标一次算齐，UI 直接拿来并列 */
export function allWindowMetrics(n: number): WindowMetrics[] {
  return WINDOW_NAMES.map((name) => windowMetrics(name, n))
}

/** 两音信号：用来考验主瓣宽度会不会把两个峰糊成一个 */
export function twoTone(
  count: number,
  binA: number,
  binB: number,
  amplitudeA = 1,
  amplitudeB = 0.7,
): number[] {
  return Array.from({ length: count }, (_, index) => {
    const t = (2 * Math.PI * index) / count
    return amplitudeA * Math.cos(binA * t) + amplitudeB * Math.cos(binB * t)
  })
}

/**
 * 在幅度谱里数局部峰。两音相隔很近时，窗太宽就只剩一个峰。
 * 只数前 N/2 个 bin，且要求峰高达到最大值的 35%。
 */
export function countPeaks(magnitudes: readonly number[], thresholdRatio = 0.35): number {
  const half = Math.floor(magnitudes.length)
  const peak = Math.max(...magnitudes)
  if (peak <= 0) return 0
  let count = 0
  for (let k = 1; k < half - 1; k++) {
    const left = magnitudes[k - 1] as number
    const current = magnitudes[k] as number
    const right = magnitudes[k + 1] as number
    if (current > left && current >= right && current >= peak * thresholdRatio) count++
  }
  return count
}
