/**
 * 复数的最小实现。
 *
 * 信号世界后半段全在复数上跑：旋转因子、蝶形、频谱、倒谱。
 * 这里只保留加、减、乘、共轭、取模、取角 —— 够用，而且每一项都能被测试对拍。
 */

export interface Complex {
  readonly re: number
  readonly im: number
}

export function cx(re: number, im = 0): Complex {
  return { re, im }
}

export const ZERO: Complex = { re: 0, im: 0 }

export function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im }
}

export function cSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im }
}

export function cMul(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }
}

export function cScale(a: Complex, s: number): Complex {
  return { re: a.re * s, im: a.im * s }
}

export function cConj(a: Complex): Complex {
  return { re: a.re, im: -a.im }
}

export function cAbs(a: Complex): number {
  return Math.hypot(a.re, a.im)
}

/** 辐角，弧度，范围 (−π, π] */
export function cArg(a: Complex): number {
  return Math.atan2(a.im, a.re)
}

/** 旋转因子 W_n^k = e^(−j2πk/n) */
export function twiddle(n: number, k: number): Complex {
  const angle = (-2 * Math.PI * (k % n)) / n
  return { re: Math.cos(angle), im: Math.sin(angle) }
}

/** 把极小的浮点噪声收掉，方便在表里显示 −0、1e−16 这种值 */
export function cClean(a: Complex, epsilon = 1e-10): Complex {
  return {
    re: Math.abs(a.re) < epsilon ? 0 : a.re,
    im: Math.abs(a.im) < epsilon ? 0 : a.im,
  }
}

/** 复数显示：3 − 2j / −j / 0 */
export function formatComplex(a: Complex, digits = 2): string {
  const round = (value: number) => Number(value.toFixed(digits))
  const re = round(a.re)
  const im = round(a.im)
  if (re === 0 && im === 0) return '0'
  if (re === 0) return `${im === 1 ? '' : im === -1 ? '−' : im}j`
  if (im === 0) return String(re)
  const sign = im < 0 ? '−' : '+'
  const mag = Math.abs(im)
  return `${re} ${sign} ${mag === 1 ? '' : mag}j`
}
