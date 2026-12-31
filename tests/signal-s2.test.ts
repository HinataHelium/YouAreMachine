import { describe, expect, it } from 'vitest'
import { S2_REDUCED_BITS, s2Quantize } from '../src/chapters/signal/s2-quantize'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { quantizationErrorLsb, quantizeCode } from '../src/domains/dsp'

const SEED = 's2-test'

describe('S2 · 量化与编码', () => {
  it('自动通关：4 个 3 bit 样本 + 1 个 2 bit 样本 + 逆回放实验', () => {
    const run = runToEnd(s2Quantize, s2Quantize.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.committed).toHaveLength(5)
    expect(end?.committed.filter((item) => item.bits === 3)).toHaveLength(4)
    expect(end?.committed.filter((item) => item.bits === S2_REDUCED_BITS)).toHaveLength(1)
    expect(end?.revProbe?.verdict).toBe('no')
    expect(end?.revProbe?.residual).toContain('最大误差')
    expect(end?.finished).toBe(true)
  })

  it('锁存的码字与 quantizeCode 一致', () => {
    const run = runToEnd(s2Quantize, s2Quantize.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    for (const item of end.committed) {
      expect(item.code).toBe(quantizeCode(item.value, item.bits))
      expect(item.errorLsb).toBeCloseTo(quantizationErrorLsb(item.value, item.bits))
    }
  })

  it('四舍五入选档会被规则卡抓住', () => {
    const start = s2Quantize.init(SEED, ASSIST_GUIDED)
    const state = { ...start, values: [0.62], index: 0 }
    const correct = quantizeCode(0.62, 3)
    const rounded = Math.round(0.62 * 8)
    expect(rounded).not.toBe(correct)
    const wrong = s2Quantize.step(state, { kind: 'chooseCode', code: rounded })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('向下取整')
    expect(wrong.misstep.message).toContain('四舍五入')
  })

  it('码字与档位不一致会被拒绝', () => {
    const start = s2Quantize.init(SEED, ASSIST_GUIDED)
    const state = { ...start, values: [0.62], index: 0 }
    const chosen = s2Quantize.step(state, { kind: 'chooseCode', code: 4 })
    if (!chosen.ok) throw new Error('choose')
    const wrong = s2Quantize.step(chosen.state, { kind: 'commit' })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('档位编号的二进制')
  })

  it('拨对位之后锁存成功，并记下误差', () => {
    const start = s2Quantize.init(SEED, ASSIST_GUIDED)
    const state = { ...start, values: [0.62], index: 0 }
    let current = s2Quantize.step(state, { kind: 'chooseCode', code: 4 })
    if (!current.ok) throw new Error('choose')
    // 4 = 100：只拨最高位
    for (const index of [0]) {
      const toggled = s2Quantize.step(current.state, { kind: 'toggleBit', index })
      if (!toggled.ok) throw new Error('toggle')
      current = toggled
    }
    const commit = s2Quantize.step(current.state, { kind: 'commit' })
    expect(commit.ok).toBe(true)
    if (!commit.ok) throw new Error('commit')
    const record = commit.state.committed[0]
    expect(record?.code).toBe(4)
    expect(record?.value).toBe(0.62)
  })

  it('同 seed 同状态', () => {
    expect(s2Quantize.init('x', ASSIST_GUIDED)).toEqual(s2Quantize.init('x', ASSIST_GUIDED))
  })
})
