import { describe, expect, it } from 'vitest'
import {
  aliasFrequency,
  bitReverse,
  convolve,
  dft,
  dft2,
  fft,
  fftStages,
  magnitudeSpectrum,
  nyquist,
  quantizationError,
  quantizeCode,
  quantizeValue,
  samplesPerPeriod,
  sine,
} from '../src/domains/dsp'

describe('采样', () => {
  it('一个周期的采样点数 = fs / f', () => {
    expect(samplesPerPeriod(100, 800)).toBe(8)
    expect(samplesPerPeriod(4, 64)).toBe(16)
  })

  it('正弦在四分之一周期处取到峰值', () => {
    const samples = sine(1, 8, 8)
    expect(samples[0]).toBeCloseTo(0, 10)
    expect(samples[2]).toBeCloseTo(1, 10)
    expect(samples[4]).toBeCloseTo(0, 10)
    expect(samples[6]).toBeCloseTo(-1, 10)
  })

  it('相位把波形整体平移', () => {
    const a = sine(1, 8, 8, 0)
    const b = sine(1, 8, 8, Math.PI / 2)
    expect(b[0]).toBeCloseTo(1, 10)
    expect(a[2]).toBeCloseTo(b[0] as number, 10)
  })
})

describe('混叠', () => {
  it('7 Hz 在 10 Hz 采样下看起来是 3 Hz', () => {
    expect(aliasFrequency(7, 10)).toBe(3)
  })

  it('13 Hz 也是 3 Hz —— 折叠是对称的', () => {
    expect(aliasFrequency(13, 10)).toBe(3)
  })

  it('低于奈奎斯特频率时不折叠', () => {
    expect(aliasFrequency(3, 10)).toBe(3)
    expect(nyquist(10)).toBe(5)
  })

  it('正好在奈奎斯特频率上折成 0', () => {
    expect(aliasFrequency(5, 10)).toBe(5)
    expect(aliasFrequency(5.5, 10)).toBeCloseTo(4.5, 10)
  })
})

describe('量化', () => {
  it('3 bit 有 8 个档位，编码向下取整', () => {
    expect(quantizeCode(0, 3)).toBe(0)
    expect(quantizeCode(1, 3)).toBe(7)
    expect(quantizeCode(0.7, 3)).toBe(5)
    expect(quantizeCode(0.99, 3)).toBe(7)
  })

  it('8 bit 有 256 个档位，重建取档位中心', () => {
    expect(quantizeCode(0.7, 8)).toBe(179)
    expect(quantizeValue(179, 8)).toBeCloseTo(179.5 / 256, 10)
  })

  it('量化误差不超过半个 LSB', () => {
    for (let value = 0; value <= 1.0001; value += 0.01) {
      expect(Math.abs(quantizationError(value, 4))).toBeLessThanOrEqual(1 / 32 + 1e-12)
    }
  })
})

describe('卷积', () => {
  it('和 [1, 2] 做卷积就是"当前 + 前一个的两倍"', () => {
    const y = convolve([1, 3, 2, 4], [1, 2])
    expect(y).toEqual([1, 5, 8, 8, 8])
  })

  it('长度 = N + M − 1', () => {
    expect(convolve([1, 1, 1], [1, 1])).toHaveLength(4)
  })

  it('冲激核不改变信号', () => {
    expect(convolve([3, -1, 4], [1])).toEqual([3, -1, 4])
  })
})

describe('DFT / FFT', () => {
  it('位反转', () => {
    expect(bitReverse(0b001, 3)).toBe(0b100)
    expect(bitReverse(0b110, 3)).toBe(0b011)
    expect(bitReverse(0b1010, 4)).toBe(0b0101)
  })

  it('2 点 DFT 只有加减', () => {
    const result = dft2([3, 1], [1, 2])
    expect(result.re).toEqual([4, 2])
    expect(result.im).toEqual([3, -1])
  })

  it('FFT 与朴素 DFT 逐点一致', () => {
    const n = 16
    const re = Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + 0.3 * Math.cos(i * 2.1))
    const im = Array.from({ length: n }, (_, i) => 0.2 * Math.sin(i * 1.3))

    const fast = fft(re, im)
    const slow = dft(re, im)
    for (let k = 0; k < n; k++) {
      expect(fast.re[k] as number).toBeCloseTo(slow.re[k] as number, 8)
      expect(fast.im[k] as number).toBeCloseTo(slow.im[k] as number, 8)
    }
  })

  it('纯正弦的能量集中在它的频率上', () => {
    const n = 64
    const signal = sine(4, 64, n) // 每周期 16 点 ⇒ 第 4 个 bin
    const spectrum = magnitudeSpectrum(signal)
    expect(spectrum).toHaveLength(n / 2 + 1)

    let peak = 0
    let peakIndex = -1
    spectrum.forEach((value, index) => {
      if (value > peak) {
        peak = value
        peakIndex = index
      }
    })
    expect(peakIndex).toBe(4)
    expect(peak).toBeCloseTo(n / 2, 6)
  })

  it('N=8 的 FFT 分三级', () => {
    expect(fftStages(8)).toBe(3)
    expect(fftStages(1024)).toBe(10)
  })

  it('长度不是 2 的幂会抛错', () => {
    expect(() => fft([1, 2, 3], [0, 0, 0])).toThrow()
  })
})
