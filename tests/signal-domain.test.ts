import { describe, expect, it } from 'vitest'
import {
  aliasFrequency,
  allWindowMetrics,
  amAt,
  amComponents,
  butterfly,
  butterflyPlan,
  carsonBandwidth,
  cepstrumPeak,
  coherentDetect,
  convolve,
  correlate,
  delayLine,
  dft,
  dftComplex,
  discriminator,
  envelopeDetect,
  fft,
  fftComplex,
  fftOpCount,
  firOutput,
  fitAtFrequency,
  fmAt,
  frequencyResponse,
  ifft,
  iirOutput,
  isStablePole,
  magnitudeSpectrum,
  quantizationError,
  quantizationSnrDb,
  quantizeCode,
  quantizeSample,
  quantizeValue,
  realCepstrum,
  sine,
  sineAt,
  theoreticalSnrDb,
  twiddle,
  windowMetrics,
} from '../src/domains/dsp'

describe('连续信号', () => {
  it('正弦在整周期处回到零', () => {
    expect(sineAt(0, 3)).toBeCloseTo(0)
    expect(sineAt(1 / 3, 3)).toBeCloseTo(0)
    expect(sineAt(1 / 12, 3)).toBeCloseTo(1)
  })

  it('A=2、f=1、φ=π/2 时 t=0 在峰值', () => {
    expect(sineAt(0, 1, Math.PI / 2, 2)).toBeCloseTo(2)
  })

  it('采样序列长度与频率一致', () => {
    const samples = sine(4, 64, 64)
    expect(samples).toHaveLength(64)
    expect(Math.max(...samples)).toBeCloseTo(1)
  })
})

describe('混叠与拟合', () => {
  it('13 Hz 在 10 Hz 采样下看起来是 3 Hz', () => {
    expect(aliasFrequency(13, 10)).toBeCloseTo(3)
    expect(aliasFrequency(3, 10)).toBeCloseTo(3)
    expect(aliasFrequency(7, 10)).toBeCloseTo(3)
  })

  it('同一组采样点可以被两个频率精确穿过', () => {
    const samples = Array.from(
      { length: 10 },
      (_, n) =>
        0.6 * Math.sin((2 * Math.PI * 3 * n) / 10) +
        0.4 * Math.sin((2 * Math.PI * 13 * n) / 10 + 0.7),
    )
    const at3 = fitAtFrequency(samples, 10, 3)
    const at13 = fitAtFrequency(samples, 10, 13)
    expect(at3.residualRms).toBeLessThan(1e-9)
    expect(at13.residualRms).toBeLessThan(1e-9)
    // 拟合不出"两个频率"，只能拟合出一个合成正弦
    expect(at3.amplitude).toBeGreaterThan(0.3)
    expect(at3.amplitude).toBeLessThan(1)
  })

  it('错得离谱的频率拟合残差很大', () => {
    const samples = sine(3, 10, 10)
    const wrong = fitAtFrequency(samples, 10, 1.5)
    expect(wrong.residualRms).toBeGreaterThan(0.1)
  })
})

describe('量化与编码', () => {
  it('3 bit 有 8 档，按向下取整编码', () => {
    expect(quantizeCode(0.62, 3)).toBe(4)
    expect(quantizeCode(0.99, 3)).toBe(7)
    expect(quantizeCode(0.0, 3)).toBe(0)
    expect(quantizeCode(1.0, 3)).toBe(7)
    expect(quantizeCode(0.999, 3)).toBe(7)
  })

  it('重建取档位中心，误差不超过半个 LSB', () => {
    const sample = quantizeSample(0.62, 3)
    expect(sample.code).toBe(4)
    expect(sample.reconstruction).toBeCloseTo(0.5625)
    expect(sample.error).toBeCloseTo(-0.0575)
    expect(Math.abs(sample.errorLsb)).toBeLessThanOrEqual(0.5 + 1e-9)
    expect(sample.binary).toBe('100')
  })

  it('码值与重建值一一对应', () => {
    for (let code = 0; code < 8; code++) {
      expect(quantizeCode(quantizeValue(code, 3), 3)).toBe(code)
    }
  })

  it('量化误差在 (−1/2, 1/2] LSB 内', () => {
    for (let i = 0; i <= 1000; i++) {
      const value = i / 1000
      expect(Math.abs(quantizationError(value, 4))).toBeLessThanOrEqual(1 / 32 + 1e-12)
    }
  })

  it('每多一位量化，信噪比大约多 6 dB', () => {
    // 纯正弦的量化误差会和信号相关，绝对值会偏离 6.02n+1.76 几个 dB；
    // 真正稳定的规律是"每多一位多 6 dB"，这也是关卡要玩家体感的那条。
    const values = sine(13.37, 1024, 1024).map((value) => value / 2 + 0.5)
    const snr4 = quantizationSnrDb(values, 4)
    const snr8 = quantizationSnrDb(values, 8)
    expect(snr8).toBeGreaterThan(45)
    expect(snr8 - snr4).toBeGreaterThan(20)
    expect(snr8 - snr4).toBeLessThan(28)
    expect(theoreticalSnrDb(8)).toBeCloseTo(49.92, 1)
  })
})

describe('DFT 与 FFT', () => {
  it('4 点 DFT 的手算例子', () => {
    const out = dft([1, 2, 3, 4], [0, 0, 0, 0])
    expect(out.re[0]).toBeCloseTo(10)
    expect(out.re[1]).toBeCloseTo(-2)
    expect(out.im[1]).toBeCloseTo(2)
    expect(out.re[2]).toBeCloseTo(-2)
    expect(out.im[2]).toBeCloseTo(0)
    expect(out.re[3]).toBeCloseTo(-2)
    expect(out.im[3]).toBeCloseTo(-2)
  })

  it('FFT 与 DFT 在 2/4/8/16/32 点上逐项一致', () => {
    for (const n of [2, 4, 8, 16, 32]) {
      const re = Array.from({ length: n }, (_, i) => Math.cos(i * 0.7) + i * 0.1)
      const im = Array.from({ length: n }, (_, i) => Math.sin(i * 0.3) - i * 0.05)
      const a = dft(re, im)
      const b = fft(re, im)
      for (let k = 0; k < n; k++) {
        expect(b.re[k]).toBeCloseTo(a.re[k] as number, 8)
        expect(b.im[k]).toBeCloseTo(a.im[k] as number, 8)
      }
    }
  })

  it('蝶形计划能重算出同一个 FFT', () => {
    const n = 8
    const input = [1, 2, 3, 4, 0, 0, 0, 0]
    const expected = fft(input, new Array<number>(n).fill(0))
    const bits = Math.log2(n)
    const re = new Array<number>(n)
    const im = new Array<number>(n)
    for (let i = 0; i < n; i++) {
      let reversed = 0
      for (let b = 0; b < bits; b++) reversed = (reversed << 1) | ((i >> b) & 1)
      re[reversed] = input[i] as number
      im[reversed] = 0
    }
    for (const step of butterflyPlan(n)) {
      const result = butterfly(
        { re: re[step.a] as number, im: im[step.a] as number },
        { re: re[step.b] as number, im: im[step.b] as number },
        step.w,
      )
      re[step.a] = result.sum.re
      im[step.a] = result.sum.im
      re[step.b] = result.diff.re
      im[step.b] = result.diff.im
    }
    for (let k = 0; k < n; k++) {
      expect(re[k]).toBeCloseTo(expected.re[k] as number, 8)
      expect(im[k]).toBeCloseTo(expected.im[k] as number, 8)
    }
  })

  it('IFFT 能还原输入', () => {
    const re = [1, -2, 3, 0.5]
    const im = [0, 1, -1, 2]
    const spectrum = dft(re, im)
    const back = ifft(spectrum.re, spectrum.im)
    for (let i = 0; i < re.length; i++) {
      expect(back.re[i]).toBeCloseTo(re[i] as number, 8)
      expect(back.im[i]).toBeCloseTo(im[i] as number, 8)
    }
  })

  it('4 点 FFT 的级数与旋转因子', () => {
    const plan = butterflyPlan(4)
    expect(plan).toHaveLength(4)
    expect(plan.map((step) => `${step.stage}:${step.wN}^${step.wK}`)).toEqual([
      '0:2^0',
      '0:2^0',
      '1:4^0',
      '1:4^1',
    ])
    expect(twiddle(4, 1).re).toBeCloseTo(0)
    expect(twiddle(4, 1).im).toBeCloseTo(-1)
  })

  it('运算量：DFT 16 次，FFT 4 次', () => {
    expect(fftOpCount(4)).toEqual({ directMults: 16, fftMults: 4, stages: 2 })
    expect(fftOpCount(8)).toEqual({ directMults: 64, fftMults: 12, stages: 3 })
  })

  it('幅度谱在主频处出现峰', () => {
    const signal = Array.from({ length: 64 }, (_, n) => Math.sin((2 * Math.PI * 8 * n) / 64))
    const mag = magnitudeSpectrum(signal)
    const peak = mag.indexOf(Math.max(...mag))
    expect(peak).toBe(8)
  })

  it('复数数组版与并行数组版一致', () => {
    const values = [1, 2, 3, 4].map((re, index) => ({ re, im: index }))
    const a = dftComplex(values)
    const b = fftComplex(values)
    for (let k = 0; k < values.length; k++) {
      expect(b[k]?.re).toBeCloseTo(a[k]?.re as number)
      expect(b[k]?.im).toBeCloseTo(a[k]?.im as number)
    }
  })
})

describe('倒谱', () => {
  it('周期脉冲串的倒谱峰出现在周期处', () => {
    const n = 64
    const signal = Array.from({ length: n }, (_, index) => (index % 8 === 0 ? 1 : 0))
    expect(cepstrumPeak(signal)).toBe(8)
  })

  it('卷积上一个短声道之后，周期峰还在原处', () => {
    const n = 64
    const pulse = Array.from({ length: n }, (_, index) => (index % 8 === 0 ? 1 : 0))
    const channel = [1, 0.5, 0.25]
    const mixed = convolve(pulse, channel).slice(0, n)
    expect(cepstrumPeak(mixed)).toBe(8)
    // 倒谱把卷积变成加法：两个峰的 quefrency 不变
    expect(realCepstrum(mixed)).toHaveLength(n)
  })
})

describe('卷积与相关', () => {
  it('x=[1,2,3]、h=[1,2] 的卷积是 [1,4,7,6]', () => {
    expect(convolve([1, 2, 3], [1, 2])).toEqual([1, 4, 7, 6])
  })

  it('同一组数做相关得到不同的结果', () => {
    // 相关只算完全重叠的位置，所以比卷积短
    expect(correlate([1, 2, 3], [1, 2])).toEqual([5, 8])
  })

  it('卷积与逐点乘加一致', () => {
    const x = [1, 2, 3]
    const h = [1, -1]
    expect(convolve(x, h)).toEqual([1, 1, 1, -3])
  })
})

describe('滤波器', () => {
  it('FIR 阶跃响应收敛到系数和', () => {
    const b = [1, 2, 1]
    let history = [0, 0, 0]
    const outputs: number[] = []
    for (let n = 0; n < 6; n++) {
      history = delayLine(history, 1, 3)
      outputs.push(firOutput(b, history))
    }
    expect(outputs).toEqual([1, 3, 4, 4, 4, 4])
  })

  it('IIR 反馈系数 2 时冲激响应发散', () => {
    const outputs: number[] = []
    let xHistory = [0]
    let yHistory: number[] = [0]
    for (let n = 0; n < 6; n++) {
      xHistory = delayLine(xHistory, n === 0 ? 1 : 0, 1)
      const y = iirOutput([1], [2], xHistory, yHistory)
      outputs.push(y)
      yHistory = delayLine(yHistory, y, 1)
    }
    expect(outputs).toEqual([1, 2, 4, 8, 16, 32])
    expect(isStablePole(2)).toBe(false)
    expect(isStablePole(0.5)).toBe(true)
  })

  it('频率响应在 DC 处等于系数和', () => {
    const response = frequencyResponse([1, 2, 1], [], 0)
    expect(response.magnitude).toBeCloseTo(4)
  })

  it('b=[1,c,1] 在 fs/4 处的增益等于 c', () => {
    const response = frequencyResponse([1, 2, 1], [], Math.PI / 2)
    expect(response.magnitude).toBeCloseTo(2)
  })
})

describe('加窗', () => {
  it('四个窗的旁瓣与主瓣量出来符合教科书', () => {
    const metrics = allWindowMetrics(64)
    const byName = Object.fromEntries(metrics.map((m) => [m.name, m]))
    expect(byName.rect?.sidelobeDb).toBeCloseTo(-13.3, 0)
    expect(byName.hann?.sidelobeDb).toBeCloseTo(-31.5, 0)
    expect(byName.hamming?.sidelobeDb).toBeCloseTo(-42.7, 0)
    expect(byName.blackman?.sidelobeDb).toBeCloseTo(-58, 0)
    expect(byName.rect?.mainLobeBins).toBeCloseTo(2, 0)
    expect(byName.hann?.mainLobeBins).toBeCloseTo(4, 0)
    expect(byName.blackman?.mainLobeBins).toBeCloseTo(6, 0)
  })

  it('Hamming 满足旁瓣 ≤ −40 dB 且主瓣 ≤ 4 bin', () => {
    const hamming = windowMetrics('hamming', 64)
    expect(hamming.sidelobeDb).toBeLessThan(-40)
    expect(hamming.mainLobeBins).toBeLessThanOrEqual(4.5)
  })
})

describe('调制与解调', () => {
  it('AM 的载波与边带幅度', () => {
    const components = amComponents(20, 2, 1)
    expect(components.map((c) => c.freq)).toEqual([20, 22, 18])
    expect(components[1]?.amplitude).toBeCloseTo(0.5)
  })

  it('m=0 时 AM 退化成纯载波', () => {
    expect(amAt(0.03, 20, 2, 0)).toBeCloseTo(Math.sin(2 * Math.PI * 20 * 0.03))
  })

  it('FM 的包络恒定，瞬时频率在载波附近摆动', () => {
    const fs = 400
    const wave = Array.from({ length: 256 }, (_, n) => fmAt(n / fs, 40, 2, 3))
    const envelope = wave.map((value) => Math.abs(value))
    expect(Math.min(...envelope)).toBeLessThan(0.2)
    const recovered = discriminator(wave, fs, 40, 3, 2)
    const tail = recovered.slice(20)
    expect(Math.max(...tail)).toBeGreaterThan(0.5)
    expect(Math.min(...tail)).toBeLessThan(-0.5)
  })

  it('包络检波能还原 AM 的包络', () => {
    const fs = 400
    const wave = Array.from({ length: 256 }, (_, n) => amAt(n / fs, 40, 2, 0.5))
    const envelope = envelopeDetect(wave, 20)
    const tail = envelope.slice(40)
    expect(Math.max(...tail)).toBeGreaterThan(1.2)
    expect(Math.min(...tail)).toBeLessThan(0.8)
  })

  it('相干解调也能量回基带（带直流分量）', () => {
    const fs = 400
    const wave = Array.from({ length: 256 }, (_, n) => amAt(n / fs, 40, 2, 0.6))
    const baseband = coherentDetect(wave, 40, fs, 20)
    const tail = baseband.slice(100)
    expect(Math.max(...tail)).toBeGreaterThan(1.4)
    expect(Math.min(...tail)).toBeLessThan(0.6)
  })

  it('卡森带宽', () => {
    expect(carsonBandwidth(2, 5)).toBe(30)
  })
})
