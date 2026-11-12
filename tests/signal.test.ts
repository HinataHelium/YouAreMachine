import { describe, expect, it } from 'vitest'
import {
  buildS0,
  buildS2,
  buildS3,
  buildS4,
  buildS6,
  s0Signal,
  s1Series,
  s2Alias,
  s3Quantize,
  s4Convolve,
  s6Fft,
  squareApprox,
} from '../src/chapters/signal-levels'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { Rng } from '../src/core/prng'
import { aliasFrequency, convolve, quantizeCode, sine } from '../src/domains/dsp'

const SEED = 'signal'

describe('S0 · 周期与采样率', () => {
  it('答案等于 fs / f', () => {
    const steps = buildS0(new Rng('s0:test'))
    const prompt = steps[0]?.prompt ?? ''
    const match = prompt.match(/([\d.]+) Hz 的正弦，采样率 ([\d.]+) Hz/)
    const freq = Number(match?.[1])
    const sampleRate = Number(match?.[2])
    expect(steps[0]?.answer).toBe(sampleRate / freq)
  })

  it('自动通关', () => {
    const run = runToEnd(s0Signal, s0Signal.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(3)
  })

  it('题干带了波形数据', () => {
    const steps = buildS0(new Rng('s0:test'))
    expect(steps[0]?.plot).toHaveLength(64)
  })
})

describe('S1 · 傅里叶级数', () => {
  it('方波近似带吉布斯过冲：峰值停在 1.18 附近，不会无限增大', () => {
    const single = Math.max(...squareApprox(64, 1, 1))
    const many = Math.max(...squareApprox(64, 1, 9))

    // 只有基频时峰值就是 4/π
    expect(single).toBeCloseTo(4 / Math.PI, 2)
    // 加更多谐波后峰值反而降下来，稳定在吉布斯过冲值附近
    expect(many).toBeLessThan(single)
    expect(many).toBeGreaterThan(1.1)
    expect(many).toBeLessThan(1.25)
  })

  it('自动通关，三题', () => {
    const run = runToEnd(s1Series, s1Series.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(3)
  })
})

describe('S2 · 采样与混叠', () => {
  it('表观频率与 aliasFrequency 一致', () => {
    const steps = buildS2(new Rng('s2:test'))
    const prompt = steps[0]?.prompt ?? ''
    const match = prompt.match(/([\d.]+) Hz 的信号用 ([\d.]+) Hz 采样/)
    const freq = Number(match?.[1])
    const sampleRate = Number(match?.[2])
    expect(steps[0]?.answer).toBe(aliasFrequency(freq, sampleRate))
  })

  it('镜像频率给出同一个表观频率', () => {
    const steps = buildS2(new Rng('s2:test'))
    expect(steps[0]?.answer).toBe(steps[1]?.answer)
  })

  it('自动通关，四题', () => {
    const run = runToEnd(s2Alias, s2Alias.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(4)
  })

  it('画出来的点是 40 个采样', () => {
    const steps = buildS2(new Rng('s2:test'))
    expect(steps[0]?.plot).toHaveLength(40)
  })
})

describe('S3 · 量化', () => {
  it('量化码与 quantizeCode 一致', () => {
    const steps = buildS3(new Rng('s3:test'))
    const prompt = steps[0]?.prompt ?? ''
    const match = prompt.match(/(\d+) bit 量化：把 ([\d.]+)/)
    const bits = Number(match?.[1])
    const value = Number(match?.[2])
    expect(steps[0]?.answer).toBe(quantizeCode(value, bits))
  })

  it('8 bit 的标准值', () => {
    const steps = buildS3(new Rng('s3:test'))
    expect(steps[1]?.answer).toBe(179)
  })

  it('自动通关，三题', () => {
    const run = runToEnd(s3Quantize, s3Quantize.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(3)
  })
})

describe('S4 · 卷积', () => {
  it('三个答案就是 convolve 的前几项', () => {
    const steps = buildS4(new Rng('s4:test'))
    const prompt = steps[0]?.prompt ?? ''
    const match = prompt.match(/x = \[([^\]]+)\]，h = \[([^\]]+)\]/)
    const signal = (match?.[1] ?? '').split(',').map((piece) => Number(piece.trim()))
    const kernel = (match?.[2] ?? '').split(',').map((piece) => Number(piece.trim()))
    const y = convolve(signal, kernel)
    expect(steps[0]?.answer).toBe(y[1])
    expect(steps[1]?.answer).toBe(y[2])
    expect(steps[2]?.answer).toBe(y[3])
  })

  it('自动通关，四题', () => {
    const run = runToEnd(s4Convolve, s4Convolve.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(4)
  })
})

describe('S6 · 蝶形与 FFT', () => {
  it('2 点 DFT 的加减', () => {
    const steps = buildS6(new Rng('s6:test'))
    expect(steps[0]?.answer).toBe(4)
    expect(steps[1]?.answer).toBe(2)
  })

  it('自动通关，五题', () => {
    const run = runToEnd(s6Fft, s6Fft.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(5)
  })
})

describe('信号世界的共同性质', () => {
  it('同 seed 同题', () => {
    for (const machine of [s0Signal, s1Series, s2Alias, s3Quantize, s4Convolve, s6Fft]) {
      expect(machine.init('x', ASSIST_GUIDED)).toEqual(machine.init('x', ASSIST_GUIDED))
    }
  })

  it('数值题都标了输入形式', () => {
    const steps = [
      ...buildS0(new Rng('a')),
      ...buildS2(new Rng('b')),
      ...buildS3(new Rng('c')),
      ...buildS4(new Rng('d')),
      ...buildS6(new Rng('e')),
    ]
    for (const step of steps) {
      if (step.kind === 'value') expect(step.input).toBe('int')
    }
  })

  it('正弦采样点在 [-1,1] 内', () => {
    for (const value of sine(3, 24, 48)) {
      expect(Math.abs(value)).toBeLessThanOrEqual(1)
    }
  })
})
