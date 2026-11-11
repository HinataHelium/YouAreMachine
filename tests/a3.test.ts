import { describe, expect, it } from 'vitest'
import { A3_ROUNDS, a3Lookup } from '../src/chapters/a3-lookup'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'

const SEED = 'drill'

describe('A3 · 查表训练', () => {
  it('seed 决定题目，且十道题互不重复', () => {
    const a = a3Lookup.init(SEED, ASSIST_GUIDED)
    const b = a3Lookup.init(SEED, ASSIST_GUIDED)
    expect(a).toEqual(b)
    expect(new Set(a.queue).size).toBe(A3_ROUNDS)
    expect(a.queue).toHaveLength(A3_ROUNDS)
  })

  it('判据是格子下标等于输入，不是"值等于某个数"', () => {
    const state = a3Lookup.init(SEED, ASSIST_GUIDED)
    const input = state.queue[0] as number
    expect(a3Lookup.expected(state)).toEqual({ kind: 'pick', cell: input })
  })

  it('点错格子被拒绝，题目不前进，错误计数增加', () => {
    const state = a3Lookup.init(SEED, ASSIST_GUIDED)
    const input = state.queue[0] as number
    const wrongCell = (input + 1) & 0xff
    const result = a3Lookup.step(state, { kind: 'pick', cell: wrongCell })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-target')
      expect(result.state.index).toBe(0)
      expect(result.state.mistakes).toBe(1)
      expect(result.state.missed).toEqual([input])
    }
  })

  it('点对格子前进一题', () => {
    const state = a3Lookup.init(SEED, ASSIST_GUIDED)
    const input = state.queue[0] as number
    const result = a3Lookup.step(state, { kind: 'pick', cell: input })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.state.index).toBe(1)
  })

  it('自动通关，共 10 步', () => {
    const run = runToEnd(a3Lookup, a3Lookup.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(A3_ROUNDS)
  })

  it('越界下标被拒绝', () => {
    const state = a3Lookup.init(SEED, ASSIST_GUIDED)
    const result = a3Lookup.step(state, { kind: 'pick', cell: 300 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.misstep.kind).toBe('illegal')
  })

  it('reference 长度等于剩余题数', () => {
    const state = a3Lookup.init(SEED, ASSIST_GUIDED)
    expect(a3Lookup.reference(state)).toHaveLength(A3_ROUNDS)
  })
})
