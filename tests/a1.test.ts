import { describe, expect, it } from 'vitest'
import { type A1State, a1Field, EXP3, LOG3, MUL_ROUNDS } from '../src/chapters/a1-field'
import { ASSIST_GUIDED, firstDivergence, runToEnd } from '../src/core/machine'
import { inv, mul, xtime } from '../src/domains/aes/gf'

const SEED = 'lab'

function fresh(): A1State {
  return a1Field.init(SEED, ASSIST_GUIDED)
}

describe('A1 · GF(2⁸) 逐位运算单元', () => {
  it('seed 决定题目与微操作程序', () => {
    expect(a1Field.init(SEED, ASSIST_GUIDED)).toEqual(fresh())
    expect(a1Field.init('other', ASSIST_GUIDED).tasks).not.toEqual(fresh().tasks)
  })

  it('题目构成：2 加法 + 2 乘 x + 1 乘法 + 1 求逆', () => {
    expect(fresh().tasks.map((task) => task.kind)).toEqual([
      'sum',
      'sum',
      'xtime',
      'xtime',
      'mul',
      'inv',
    ])
  })

  it('微操作程序：2×(8+1) + 2×(2+1) + (16+1) + (3+1) = 39 步', () => {
    expect(fresh().program).toHaveLength(2 * 9 + 2 * 3 + 17 + 4)
    expect(MUL_ROUNDS).toBe(8)
    expect(EXP3).toHaveLength(255)
    expect(LOG3.size).toBe(255)
  })

  it('自动通关，终局结果逐项等于 gf.ts 的域函数', () => {
    const run = runToEnd(a1Field, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(fresh().program.length)
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    expect(final.results).toEqual([
      final.tasks[0]?.a ^ final.tasks[0]?.b,
      final.tasks[1]?.a ^ final.tasks[1]?.b,
      xtime(final.tasks[2]?.a as number),
      xtime(final.tasks[3]?.a as number),
      mul(final.tasks[4]?.a as number, final.tasks[4]?.b as number),
      inv(final.tasks[5]?.a as number),
    ])
    expect(final.mistakes).toBe(0)
    expect(final.delegated).toBe(0)
  })

  it('多个 seed 终局都对得上参考实现', () => {
    for (const seed of ['p', 'q', 'r']) {
      const run = runToEnd(a1Field, a1Field.init(seed, ASSIST_GUIDED))
      const final = run.states.at(-1)
      if (!final) throw new Error('没有终态')
      expect(final.results).toEqual([
        final.tasks[0]?.a ^ final.tasks[0]?.b,
        final.tasks[1]?.a ^ final.tasks[1]?.b,
        xtime(final.tasks[2]?.a as number),
        xtime(final.tasks[3]?.a as number),
        mul(final.tasks[4]?.a as number, final.tasks[4]?.b as number),
        inv(final.tasks[5]?.a as number),
      ])
    }
  })

  it('逐位异或门填错被拒绝', () => {
    const state = fresh()
    const expected = a1Field.expected(state)
    if (expected?.kind !== 'value') throw new Error('应该是逐位写值')
    const bad = a1Field.step(state, { kind: 'value', value: expected.value ^ 1 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.kind).toBe('wrong-value')
      expect(bad.state.pc).toBe(0)
      expect(bad.state.mistakes).toBe(1)
    }
  })

  it('时钟步必须发 tick，不能发 value', () => {
    let state = fresh()
    for (let i = 0; i < 8; i++) {
      const next = a1Field.expected(state)
      if (!next) throw new Error('没有下一步')
      const result = a1Field.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    expect(a1Field.expected(state)).toEqual({ kind: 'tick' })
    const bad = a1Field.step(state, { kind: 'value', value: 0 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep.kind).toBe('illegal')
  })

  it('授权代做剩余微操作被记账，终局仍与域函数一致', () => {
    const state = fresh()
    const result = a1Field.step(state, { kind: 'delegateRest' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.auto).toBe(true)
    expect(result.state.delegated).toBe(state.program.length)
    expect(result.state.results).toEqual(runToEnd(a1Field, state).states.at(-1)?.results)
    expect(a1Field.step(result.state, { kind: 'tick' }).ok).toBe(false)
  })

  it('reference 与自动轨迹一致', () => {
    const initial = fresh()
    expect(firstDivergence(a1Field.reference(initial), runToEnd(a1Field, initial).ops)).toBe(-1)
  })
})
