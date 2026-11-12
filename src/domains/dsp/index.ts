/**
 * DSP 基础：采样、量化、卷积、DFT / FFT。
 *
 * 和密码学那几章不同，这里的量是实数，没法"逐字节复现"。
 * 所以这一章的域实现主要用于两件事：
 *   1. 关卡里给玩家看的波形与频谱必须是真算出来的
 *   2. 用 DFT 当 FFT 的裁判（两个算法互相对拍）
 */

/** 采样一个正弦：返回 count 个采样点 */
export function sine(
  freq: number,
  sampleRate: number,
  count: number,
  phase = 0,
  amplitude = 1,
): number[] {
  return Array.from(
    { length: count },
    (_, index) => amplitude * Math.sin((2 * Math.PI * freq * index) / sampleRate + phase),
  )
}

/** 一个周期里有多少个采样点 */
export function samplesPerPeriod(freq: number, sampleRate: number): number {
  return sampleRate / freq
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

/** 奈奎斯特频率 */
export function nyquist(sampleRate: number): number {
  return sampleRate / 2
}

/** 把 0..1 的值量化成 bits 位的整数码 */
export function quantizeCode(value: number, bits: number): number {
  const levels = 2 ** bits - 1
  return Math.round(Math.max(0, Math.min(1, value)) * levels)
}

/** 整数码还原成 0..1 的值 */
export function quantizeValue(code: number, bits: number): number {
  return code / (2 ** bits - 1)
}

/** 量化误差（以 0..1 为尺度） */
export function quantizationError(value: number, bits: number): number {
  return quantizeValue(quantizeCode(value, bits), bits) - value
}

/** 离散卷积（full 模式） */
export function convolve(signal: readonly number[], kernel: readonly number[]): number[] {
  const out: number[] = []
  for (let n = 0; n < signal.length + kernel.length - 1; n++) {
    let sum = 0
    for (let k = 0; k < kernel.length; k++) {
      const index = n - k
      if (index < 0 || index >= signal.length) continue
      sum += (signal[index] as number) * (kernel[k] as number)
    }
    out.push(sum)
  }
  return out
}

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

/** 位反转：把 index 的 bits 位反过来 */
export function bitReverse(index: number, bits: number): number {
  let result = 0
  for (let i = 0; i < bits; i++) {
    result = (result << 1) | ((index >> i) & 1)
  }
  return result
}

/** 迭代式 radix-2 FFT，长度必须是 2 的幂 */
export function fft(
  inputRe: readonly number[],
  inputIm: readonly number[],
): { re: number[]; im: number[] } {
  const n = inputRe.length
  if (n === 0 || (n & (n - 1)) !== 0) {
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

/** 幅度谱（只取前 N/2+1 个点，实信号的负频率是镜像） */
export function magnitudeSpectrum(signal: readonly number[]): number[] {
  const n = signal.length
  const { re, im } = fft(signal, new Array<number>(n).fill(0))
  const half = n / 2 + 1
  return Array.from({ length: half }, (_, k) => Math.hypot(re[k] as number, im[k] as number))
}

/** 2 点 DFT：只有加减，这是所有蝶形的原子操作 */
export function dft2(re: readonly number[], im: readonly number[]): { re: number[]; im: number[] } {
  const r0 = re[0] as number
  const i0 = im[0] as number
  const r1 = re[1] as number
  const i1 = im[1] as number
  return { re: [r0 + r1, r0 - r1], im: [i0 + i1, i0 - i1] }
}

/** FFT 的级数：log2(N) */
export function fftStages(n: number): number {
  return Math.log2(n)
}
