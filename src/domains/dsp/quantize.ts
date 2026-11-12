/**
 * 量化与编码。
 *
 * 规则卡采用的是真实 ADC 的约定，而不是"四舍五入到 0..1 的端点"：
 *   - b 位有 2^b 个档位（不是 2^b − 1 个间隔）
 *   - 编码：code = floor(value · 2^b)，夹到 [0, 2^b − 1]
 *   - 重建：value = (code + 0.5) / 2^b（取档位的中心）
 *   - 量化误差：重建值 − 真实值，范围 (−½, +½] LSB
 *
 * 之所以坚持这一套：编码与解码必须是同一个约定，否则误差会整体偏半个档。
 * 关卡里玩家如果按"四舍五入"选档，会被这条规则当场抓住。
 */

/** 档位数：b 位有 2^b 档 */
export function quantizeLevels(bits: number): number {
  return 2 ** bits
}

/** 一个 LSB 在 0..1 尺度上的大小 */
export function lsbSize(bits: number): number {
  return 1 / quantizeLevels(bits)
}

/** 连续值 → 整数码（向下取整到档位） */
export function quantizeCode(value: number, bits: number): number {
  const levels = quantizeLevels(bits)
  const code = Math.floor(value * levels)
  return Math.min(levels - 1, Math.max(0, code))
}

/** 整数码 → 重建值（档位中心） */
export function quantizeValue(code: number, bits: number): number {
  return (code + 0.5) / quantizeLevels(bits)
}

/** 量化误差 = 重建值 − 真实值；单位是 0..1 尺度 */
export function quantizationError(value: number, bits: number): number {
  return quantizeValue(quantizeCode(value, bits), bits) - value
}

/** 量化误差，以 LSB 为单位 */
export function quantizationErrorLsb(value: number, bits: number): number {
  return quantizationError(value, bits) / lsbSize(bits)
}

/** 单个样本的量化记录 */
export interface QuantizedSample {
  readonly value: number
  readonly code: number
  readonly reconstruction: number
  readonly error: number
  readonly errorLsb: number
  readonly binary: string
}

/** 量化一个样本，并把编码一起算出来 */
export function quantizeSample(value: number, bits: number): QuantizedSample {
  const code = quantizeCode(value, bits)
  const reconstruction = quantizeValue(code, bits)
  return {
    value,
    code,
    reconstruction,
    error: reconstruction - value,
    errorLsb: (reconstruction - value) / lsbSize(bits),
    binary: toBinary(code, bits),
  }
}

/** 整数码 → 定长二进制串（MSB 在左） */
export function toBinary(code: number, bits: number): string {
  return (code >>> 0).toString(2).padStart(bits, '0').slice(-bits)
}

/** 二进制串 → 整数码 */
export function fromBinary(bitsText: string): number {
  return Number.parseInt(bitsText, 2) || 0
}

/** 位数组 → 整数码；index 0 是 MSB */
export function bitsToCode(bits: readonly boolean[]): number {
  let code = 0
  for (const bit of bits) code = (code << 1) | (bit ? 1 : 0)
  return code
}

/** 整数码 → 位数组；index 0 是 MSB */
export function codeToBits(code: number, bits: number): boolean[] {
  return Array.from({ length: bits }, (_, index) => ((code >> (bits - 1 - index)) & 1) === 1)
}

/** 一整条序列的量化；画台阶图用 */
export function quantizeSequence(values: readonly number[], bits: number): QuantizedSample[] {
  return values.map((value) => quantizeSample(value, bits))
}

/** 用 b 位量化一条正弦，返回重建后的台阶值 */
export function quantizedSine(count: number, periods: number, bits: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const value = Math.sin((periods * 2 * Math.PI * index) / count) / 2 + 0.5
    return quantizeValue(quantizeCode(value, bits), bits)
  })
}

/** 量化噪声的均方值 */
export function quantizationNoisePower(values: readonly number[], bits: number): number {
  if (values.length === 0) return 0
  let sum = 0
  for (const value of values) sum += quantizationError(value, bits) ** 2
  return sum / values.length
}

/** 实测信噪比（dB）：信号功率 ÷ 量化噪声功率 */
export function quantizationSnrDb(values: readonly number[], bits: number): number {
  const noise = quantizationNoisePower(values, bits)
  if (noise === 0) return Number.POSITIVE_INFINITY
  let signal = 0
  for (const value of values) signal += value * value
  signal /= values.length
  if (signal === 0) return Number.NEGATIVE_INFINITY
  return 10 * Math.log10(signal / noise)
}

/** 满量程正弦的理论信噪比：6.02b + 1.76 dB */
export function theoreticalSnrDb(bits: number): number {
  return 6.02 * bits + 1.76
}
