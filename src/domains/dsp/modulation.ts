/**
 * 调制与解调：AM、FM，以及用希尔伯特变换做的瞬时频率。
 *
 * 关卡里玩家要亲手把频谱搬到载波上，再用包络检波 / 鉴频器把它搬回来。
 * 这里的每个函数都能单独跑测试，不依赖 UI。
 */

import { fft, ifft } from './transform'

/** AM：x(t) = (1 + m·sin(2πfm t + φ))·sin(2πfc t) */
export function amAt(
  t: number,
  carrier: number,
  messageFreq: number,
  depth: number,
  messagePhase = 0,
): number {
  const envelope = 1 + depth * Math.sin(2 * Math.PI * messageFreq * t + messagePhase)
  return envelope * Math.sin(2 * Math.PI * carrier * t)
}

/** FM：x(t) = sin(2πfc t + β·sin(2πfm t + φ)) */
export function fmAt(
  t: number,
  carrier: number,
  messageFreq: number,
  beta: number,
  messagePhase = 0,
): number {
  return Math.sin(
    2 * Math.PI * carrier * t + beta * Math.sin(2 * Math.PI * messageFreq * t + messagePhase),
  )
}

/** 采样一段 AM */
export function amWave(
  count: number,
  sampleRate: number,
  carrier: number,
  messageFreq: number,
  depth: number,
  messagePhase = 0,
): number[] {
  return Array.from({ length: count }, (_, index) =>
    amAt(index / sampleRate, carrier, messageFreq, depth, messagePhase),
  )
}

/** 采样一段 FM */
export function fmWave(
  count: number,
  sampleRate: number,
  carrier: number,
  messageFreq: number,
  beta: number,
  messagePhase = 0,
): number[] {
  return Array.from({ length: count }, (_, index) =>
    fmAt(index / sampleRate, carrier, messageFreq, beta, messagePhase),
  )
}

/** AM 的频谱成分：载波 + 上下两个边带 */
export function amComponents(
  carrier: number,
  messageFreq: number,
  depth: number,
): { freq: number; amplitude: number; kind: 'carrier' | 'upper' | 'lower' }[] {
  return [
    { freq: carrier, amplitude: 1, kind: 'carrier' },
    { freq: carrier + messageFreq, amplitude: depth / 2, kind: 'upper' },
    { freq: carrier - messageFreq, amplitude: depth / 2, kind: 'lower' },
  ]
}

/** 卡森带宽：BW ≈ 2(β + 1)·fm */
export function carsonBandwidth(beta: number, messageFreq: number): number {
  return 2 * (beta + 1) * messageFreq
}

/**
 * 包络检波：取绝对值再低通。width 一般取一个载波周期。
 *
 * 全波整流的平均值是峰值的 2/π，所以最后乘 π/2 把包络还原回真实尺度，
 * 否则图上看起来"幅度掉了一半"，学生会以为是检波器坏了。
 */
export function envelopeDetect(signal: readonly number[], width: number): number[] {
  const rectified = signal.map((value) => Math.abs(value))
  const size = Math.max(1, Math.min(width, rectified.length))
  const out: number[] = []
  for (let i = 0; i < rectified.length; i++) {
    let sum = 0
    let count = 0
    for (let j = 0; j < size; j++) {
      const index = i - j
      if (index < 0) continue
      sum += rectified[index] as number
      count++
    }
    out.push(count === 0 ? 0 : (sum / count) * (Math.PI / 2))
  }
  return out
}

/** 相干解调：乘回载波再低通，得到基带（有 2 倍频分量，低通会滤掉） */
export function coherentDetect(
  signal: readonly number[],
  carrier: number,
  sampleRate: number,
  width: number,
): number[] {
  const mixed = signal.map(
    (value, index) => 2 * value * Math.sin((2 * Math.PI * carrier * index) / sampleRate),
  )
  const size = Math.max(1, Math.min(width, mixed.length))
  const out: number[] = []
  for (let i = 0; i < mixed.length; i++) {
    let sum = 0
    let count = 0
    for (let j = 0; j < size; j++) {
      const index = i - j
      if (index < 0) continue
      sum += mixed[index] as number
      count++
    }
    out.push(count === 0 ? 0 : sum / count)
  }
  return out
}

/**
 * 解析信号（希尔伯特变换）：把实信号变成复信号，负频率清零、正频率加倍。
 * 有了它才能量瞬时相位与瞬时频率 —— FM 鉴频器的核心。
 *
 * 走的是 radix-2 FFT，所以长度必须是 2 的幂（关卡里用 256 点）。
 */
export function analyticSignal(signal: readonly number[]): { re: number[]; im: number[] } {
  const n = signal.length
  const { re, im } = fft(signal, new Array<number>(n).fill(0))
  const half = n / 2
  for (let k = 1; k < half; k++) {
    re[k] = (re[k] as number) * 2
    im[k] = (im[k] as number) * 2
  }
  for (let k = half + 1; k < n; k++) {
    re[k] = 0
    im[k] = 0
  }
  return ifft(re, im)
}

/** 瞬时相位（弧度，已展开） */
export function instantaneousPhase(signal: readonly number[]): number[] {
  const analytic = analyticSignal(signal)
  const phase: number[] = []
  let previous = 0
  let offset = 0
  for (let i = 0; i < signal.length; i++) {
    let raw = Math.atan2(analytic.im[i] as number, analytic.re[i] as number)
    if (i > 0) {
      while (raw - previous > Math.PI) raw -= 2 * Math.PI
      while (raw - previous < -Math.PI) raw += 2 * Math.PI
      if (i === 1) offset = raw
    }
    phase.push(raw - offset)
    previous = raw
  }
  return phase
}

/** 瞬时频率：相位的差分 × fs / 2π */
export function instantaneousFrequency(signal: readonly number[], sampleRate: number): number[] {
  const phase = instantaneousPhase(signal)
  return phase.map((value, index) => {
    if (index === 0) return 0
    return ((value - (phase[index - 1] as number)) * sampleRate) / (2 * Math.PI)
  })
}

/** FM 鉴频：瞬时频率减去载波，剩下的就是解调出来的消息（乘上 fm/β 缩放） */
export function discriminator(
  signal: readonly number[],
  sampleRate: number,
  carrier: number,
  beta: number,
  messageFreq: number,
): number[] {
  return instantaneousFrequency(signal, sampleRate).map((value) => {
    const baseband = value - carrier
    return beta === 0 ? 0 : (baseband * messageFreq) / beta / (2 * Math.PI)
  })
}
