/**
 * 线性时不变系统：卷积、相关、延迟线、FIR / IIR、频率响应。
 *
 * 这一层刻意把"一次乘加"也拆出来（convolveAt / delayLine），
 * 因为关卡里玩家扮演的就是那条延迟线上的乘加器，而不是调用一个黑箱。
 */

/** 离散卷积（full 模式），长度 N+M−1 */
export function convolve(signal: readonly number[], kernel: readonly number[]): number[] {
  const out: number[] = []
  for (let n = 0; n < signal.length + kernel.length - 1; n++) {
    out.push(convolveAt(signal, kernel, n))
  }
  return out
}

/** 卷积的单个输出：y[n] = Σ x[n−k]·h[k] */
export function convolveAt(
  signal: readonly number[],
  kernel: readonly number[],
  n: number,
): number {
  let sum = 0
  for (let k = 0; k < kernel.length; k++) {
    const index = n - k
    if (index < 0 || index >= signal.length) continue
    sum += (signal[index] as number) * (kernel[k] as number)
  }
  return sum
}

/**
 * 互相关（不翻转），只返回完全重叠的位置：n = 0 .. N−M。
 * r[n] = Σ x[n+k]·h[k]
 */
export function correlate(signal: readonly number[], kernel: readonly number[]): number[] {
  if (kernel.length > signal.length) return []
  const count = signal.length - kernel.length + 1
  return Array.from({ length: count }, (_, n) => correlateAt(signal, kernel, n))
}

export function correlateAt(
  signal: readonly number[],
  kernel: readonly number[],
  n: number,
): number {
  let sum = 0
  for (let k = 0; k < kernel.length; k++) {
    sum += (signal[n + k] as number) * (kernel[k] as number)
  }
  return sum
}

/** 反转一个序列，卷积的"翻转 h"就是它 */
export function reverse<T>(values: readonly T[]): T[] {
  return [...values].reverse()
}

/**
 * 延迟线推进：新样本进最前面，旧的往右挤，长度固定。
 * history[0] 是 x[n]，history[1] 是 x[n−1]……
 */
export function delayLine(history: readonly number[], next: number, length: number): number[] {
  return [next, ...history].slice(0, Math.max(1, length))
}

/** 一条延迟线上所有抽头的乘积（不含求和） */
export function tapProducts(history: readonly number[], coefficients: readonly number[]): number[] {
  return coefficients.map((coefficient, index) => coefficient * (history[index] ?? 0))
}

/** FIR 的一次输出：y[n] = Σ b[k]·x[n−k] */
export function firOutput(coefficients: readonly number[], history: readonly number[]): number {
  let sum = 0
  for (let k = 0; k < coefficients.length; k++) {
    sum += (coefficients[k] as number) * (history[k] ?? 0)
  }
  return sum
}

/**
 * IIR 的一次输出：y[n] = Σ b[k]·x[n−k] + Σ fb[j]·y[n−j]
 * （fb[0] 对应 y[n−1]，不是 y[n] —— 因果系统不允许用本周期还没算出来的输出）
 */
export function iirOutput(
  coefficients: readonly number[],
  feedback: readonly number[],
  xHistory: readonly number[],
  yHistory: readonly number[],
): number {
  let sum = 0
  for (let k = 0; k < coefficients.length; k++) {
    sum += (coefficients[k] as number) * (xHistory[k] ?? 0)
  }
  for (let j = 0; j < feedback.length; j++) {
    sum += (feedback[j] as number) * (yHistory[j] ?? 0)
  }
  return sum
}

/** 一阶反馈的极点：y[n] = … + fb·y[n−1] 的极点在 z = fb */
export function firstOrderPole(feedback: number): number {
  return feedback
}

/** 极点是否在单位圆内（严格小于 1 才稳定） */
export function isStablePole(pole: number): boolean {
  return Math.abs(pole) < 1
}

/** H(e^{jω})：分子 Σ b[k]e^{−jωk}，分母 1 − Σ fb[j]e^{−jωj} */
export function frequencyResponse(
  coefficients: readonly number[],
  feedback: readonly number[],
  omega: number,
): { re: number; im: number; magnitude: number } {
  let numRe = 0
  let numIm = 0
  for (let k = 0; k < coefficients.length; k++) {
    const angle = -omega * k
    numRe += (coefficients[k] as number) * Math.cos(angle)
    numIm += (coefficients[k] as number) * Math.sin(angle)
  }
  let denRe = 1
  let denIm = 0
  for (let j = 0; j < feedback.length; j++) {
    const angle = -omega * (j + 1)
    denRe -= (feedback[j] as number) * Math.cos(angle)
    denIm -= (feedback[j] as number) * Math.sin(angle)
  }
  const denom = denRe * denRe + denIm * denIm
  const re = denom === 0 ? 0 : (numRe * denRe + numIm * denIm) / denom
  const im = denom === 0 ? 0 : (numIm * denRe - numRe * denIm) / denom
  return { re, im, magnitude: Math.hypot(re, im) }
}

/** 0..π 上的幅频响应曲线 */
export function responseCurve(
  coefficients: readonly number[],
  feedback: readonly number[],
  points = 128,
): { omega: number; magnitude: number; db: number }[] {
  return Array.from({ length: points }, (_, index) => {
    const omega = (Math.PI * index) / (points - 1)
    const { magnitude } = frequencyResponse(coefficients, feedback, omega)
    return { omega, magnitude, db: 20 * Math.log10(Math.max(magnitude, 1e-9)) }
  })
}

/** 一串输出里相邻样本的差，用来看 IIR 是否在发散 */
export function growthRatio(values: readonly number[]): number {
  for (let i = values.length - 1; i > 0; i--) {
    const previous = values[i - 1] as number
    const current = values[i] as number
    if (Math.abs(previous) > 1e-9) return Math.abs(current / previous)
  }
  return 0
}

/** 移动平均低通，用来做包络检波和"看一眼低频趋势" */
export function movingAverage(signal: readonly number[], width: number): number[] {
  const size = Math.max(1, Math.min(width, signal.length))
  const out: number[] = []
  for (let i = 0; i < signal.length; i++) {
    let sum = 0
    let count = 0
    for (let j = 0; j < size; j++) {
      const index = i - j
      if (index < 0) continue
      sum += signal[index] as number
      count++
    }
    out.push(count === 0 ? 0 : sum / count)
  }
  return out
}
