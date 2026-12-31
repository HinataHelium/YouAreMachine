import { describe, expect, it } from 'vitest'
import {
  S4_FIR_OUTPUTS,
  S4_IIR_OUTPUTS,
  s4Filter,
  s4Product,
} from '../src/chapters/signal/s4-filter'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { firOutput } from '../src/domains/dsp'

const SEED = 's4-test'

describe('S4 · 滤波器', () => {
  it('自动通关：FIR 6 点、IIR 5 点、调系数、逆回放实验', () => {
    const run = runToEnd(s4Filter, s4Filter.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.firOutputs).toHaveLength(S4_FIR_OUTPUTS)
    expect(end?.iirOutputs).toHaveLength(S4_IIR_OUTPUTS)
    expect(end?.b).toEqual([1, 2, 1])
    expect(end?.revProbe?.verdict).toBe('no')
    expect(end?.revProbe?.residual).toContain('|B|')
    expect(end?.finished).toBe(true)
  })

  it('FIR 阶跃响应与参考实现一致', () => {
    const initial = s4Filter.init(SEED, ASSIST_GUIDED)
    const run = runToEnd(s4Filter, initial)
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const expected: number[] = []
    for (let n = 0; n < S4_FIR_OUTPUTS; n++) {
      expected.push(
        firOutput(
          [1, 2, 1],
          [initial.input[n] ?? 0, initial.input[n - 1] ?? 0, initial.input[n - 2] ?? 0],
        ),
      )
    }
    expect(end.firOutputs).toEqual(expected)
    const level = initial.input[0] as number
    expect(end.firOutputs.slice(2)).toEqual([4 * level, 4 * level, 4 * level, 4 * level])
  })

  it('IIR 冲激响应是 1,2,4,8,16（发散）', () => {
    const run = runToEnd(s4Filter, s4Filter.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    expect(end?.iirOutputs).toEqual([1, 2, 4, 8, 16])
  })

  it('用 y[n] 做反馈会被因果性拒绝', () => {
    const run = runToEnd(s4Filter, s4Filter.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'setFeedbackSource')
    const state = run.states[index]
    if (!state) throw new Error('no iir state')
    const wrong = s4Filter.step(state, { kind: 'setFeedbackSource', source: 'current' })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('因果')
    expect(wrong.misstep.message).toContain('y[n−1]')
  })

  it('反馈来源没选就点抽头会被拦住', () => {
    const run = runToEnd(s4Filter, s4Filter.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'setFeedbackSource')
    const state = run.states[index]
    if (!state) throw new Error('no iir state')
    const wrong = s4Filter.step(state, { kind: 'tap', id: 'x0' })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('反馈')
  })

  it('抽头乘积与延迟线一致', () => {
    const state = s4Filter.init(SEED, ASSIST_GUIDED)
    expect(s4Product(state, 'x0')).toBe(state.input[0])
    expect(s4Product(state, 'x1')).toBe(0)
    expect(s4Product(state, 'x2')).toBe(0)
    expect(s4Product(state, 'y1')).toBeNull()
  })

  it('同 seed 同状态', () => {
    expect(s4Filter.init('x', ASSIST_GUIDED)).toEqual(s4Filter.init('x', ASSIST_GUIDED))
  })
})
