/**
 * 连续时间一侧：正弦、谐波叠加、混叠折叠、按频率做最小二乘拟合。
 *
 * 这一层的所有函数都只吃数字，不碰 DOM、不碰时钟，所以可以在 Node 里逐条对拍。
 */

/** 连续正弦在某一时刻的值：A·sin(2πft + φ) */
export function sineAt(t: number, freq: number, phase = 0, amplitude = 1): number {
  return amplitude * Math.sin(2 * Math.PI * freq * t + phase)
}

/** 采样一个正弦：返回 count 个采样点 */
export function sine(
  freq: number,
  sampleRate: number,
  count: number,
  phase = 0,
  amplitude = 1,
): number[] {
  return Array.from({ length: count }, (_, index) =>
    sineAt(index / sampleRate, freq, phase, amplitude),
  )
}

/** 多个正弦叠加在某一时刻的值 */
export function toneSum(
  t: number,
  tones: readonly { readonly freq: number; readonly amplitude: number; readonly phase?: number }[],
): number {
  let sum = 0
  for (const tone of tones) sum += sineAt(t, tone.freq, tone.phase ?? 0, tone.amplitude)
  return sum
}

/** 一个周期里有多少个采样点 */
export function samplesPerPeriod(freq: number, sampleRate: number): number {
  return sampleRate / freq
}

/** 奈奎斯特频率 */
export function nyquist(sampleRate: number): number {
  return sampleRate / 2
}

/**
 * 采样后的表观频率（混叠）。
 *
 * 超过奈奎斯特频率的部分会"折"回来，落在 [0, fs/2] 之间。
 * 公式：|f − round(f/fs)·fs|
 */
export function aliasFrequency(freq: number, sampleRate: number): number {
  const folded = freq - Math.round(freq / sampleRate) * sampleRate
  return Math.abs(folded)
}

/** 两个频率在给定采样率下是否不可区分 */
export function aliasesTo(freq: number, other: number, sampleRate: number): boolean {
  return Math.abs(aliasFrequency(freq, sampleRate) - aliasFrequency(other, sampleRate)) < 1e-9
}

export interface Tone {
  readonly freq: number
  readonly amplitude: number
  readonly phase?: number
}

/**
 * 最小二乘拟合：给定采样点，问"如果它是一条 freq 的正弦，振幅和相位是多少"。
 *
 * 解 y[n] ≈ a·cos(ωn) + b·sin(ωn)，返回残差。混叠关用它证明：
 * 同一组采样点可以被不止一个频率精确穿过 —— 残差都接近 0。
 */
export function fitAtFrequency(
  samples: readonly number[],
  sampleRate: number,
  freq: number,
): { amplitude: number; phase: number; residualRms: number; re: number; im: number } {
  const omega = (2 * Math.PI * freq) / sampleRate
  let cc = 0
  let ss = 0
  let cs = 0
  let yc = 0
  let ys = 0
  for (let n = 0; n < samples.length; n++) {
    const c = Math.cos(omega * n)
    const s = Math.sin(omega * n)
    const y = samples[n] as number
    cc += c * c
    ss += s * s
    cs += c * s
    yc += y * c
    ys += y * s
  }
  const det = cc * ss - cs * cs
  if (Math.abs(det) < 1e-12) {
    return { amplitude: 0, phase: 0, residualRms: 0, re: 0, im: 0 }
  }
  const a = (yc * ss - ys * cs) / det
  const b = (ys * cc - yc * cs) / det
  let noise = 0
  for (let n = 0; n < samples.length; n++) {
    const model = a * Math.cos(omega * n) + b * Math.sin(omega * n)
    const error = (samples[n] as number) - model
    noise += error * error
  }
  return {
    amplitude: Math.hypot(a, b),
    phase: Math.atan2(a, b),
    residualRms: Math.sqrt(noise / Math.max(1, samples.length)),
    re: a,
    im: b,
  }
}

/** 方波的前若干奇次谐波叠加：只取 k = 1..harmonics 里的奇数项 */
export function squareApprox(count: number, periods: number, harmonics: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const t = (periods * 2 * Math.PI * index) / count
    let sum = 0
    for (let k = 1; k <= harmonics; k += 2) sum += Math.sin(k * t) / k
    return (sum * 4) / Math.PI
  })
}

/** 按给定的谐波表叠加，每一项是 (k, 幅度) */
export function harmonicSum(
  count: number,
  periods: number,
  terms: readonly { readonly k: number; readonly amplitude: number }[],
): number[] {
  return Array.from({ length: count }, (_, index) => {
    const t = (periods * 2 * Math.PI * index) / count
    let sum = 0
    for (const term of terms) sum += term.amplitude * Math.sin(term.k * t)
    return sum
  })
}

/** 一条曲线上的 count 个等距点，区间 [t0, t1] */
export function curve(
  count: number,
  t0: number,
  t1: number,
  fn: (t: number) => number,
): { t: number; v: number }[] {
  return Array.from({ length: count }, (_, index) => {
    const t = count === 1 ? t0 : t0 + ((t1 - t0) * index) / (count - 1)
    return { t, v: fn(t) }
  })
}

/** 均方根 */
export function rms(values: readonly number[]): number {
  if (values.length === 0) return 0
  let sum = 0
  for (const value of values) sum += value * value
  return Math.sqrt(sum / values.length)
}

/** 峰峰值 */
export function peakToPeak(values: readonly number[]): number {
  if (values.length === 0) return 0
  return Math.max(...values) - Math.min(...values)
}

/** 把一个数夹在 [min, max] */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 四舍五入到 step 的整数倍，用于把手点的坐标对齐到网格 */
export function snap(value: number, step: number): number {
  return Math.round(value / step) * step
}
