import { describe, expect, it } from 'vitest'
import { type A1State, a1Field, MUL_ROUNDS } from '../src/chapters/a1-field'
import { ASSIST_GUIDED, firstDivergence, runToEnd } from '../src/core/machine'
import { mul } from '../src/domains/aes/gf'

const SEED = 'lab'

function fresh(): A1State {
  return a1Field.init(SEED, ASSIST_GUIDED)
}

describe('A1 · GF(2⁸) 实验室', () => {
  it('seed 决定题目', () => {
    expect(a1Field.init(SEED, ASSIST_GUIDED)).toEqual(a1Field.init(SEED, ASSIST_GUIDED))
    expect(a1Field.init('other', ASSIST_GUIDED).tasks).not.toEqual(
      a1Field.init(SEED, ASSIST_GUIDED).tasks,
    )
  })

  it('题目构成：2 加法 + 2 乘 x + 1 乘法 + 1 求逆', () => {
    const kinds = fresh().tasks.map((task) => task.kind)
    expect(kinds).toEqual(['sum', 'sum', 'xtime', 'xtime', 'mul', 'inv'])
  })

  it('自动通关，共 1+1+1+1+8+1 = 13 步', () => {
    const run = runToEnd(a1Field, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(13)
  })

  it('求逆任务的输入点非零', () => {
    const task = fresh().tasks.find((entry) => entry.kind === 'inv')
    expect(task?.a).toBeGreaterThan(0)
  })

  it('乘法任务：八轮判断，每轮按乘数最低位决定', () => {
    let state = fresh()
    while (state.tasks[state.index]?.kind !== 'mul') {
      const next = a1Field.expected(state)
      if (!next) throw new Error('还没走到乘法任务就没题了')
      const result = a1Field.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }

    expect(state.cursor).toMatchObject({ round: 0, acc: 0 })
    const taskA = state.tasks[state.index]?.a as number
    const taskB = state.tasks[state.index]?.b as number

    let lastAcc = 0
    for (let round = 0; round < MUL_ROUNDS; round++) {
      const next = a1Field.expected(state)
      expect(next).toMatchObject({ kind: 'round' })
      const result = a1Field.step(state, next as { kind: 'round'; take: boolean })
      if (!result.ok) throw new Error(result.misstep.message)
      const roundEvent = result.events.find((event) => event.kind === 'round')
      if (roundEvent && roundEvent.kind === 'round') lastAcc = roundEvent.acc
      state = result.state
    }

    expect(state.cursor).toBeNull()
    expect(state.tasks[state.index]?.kind).toBe('inv')
    // 八轮走完的累加器必须等于真实乘积
    expect(lastAcc).toBe(mul(taskA, taskB))
  })

  it('乘法任务：判断错会被拒绝，且轮次不前进', () => {
    let state = fresh()
    while (state.tasks[state.index]?.kind !== 'mul' || !state.cursor) {
      const next = a1Field.expected(state)
      if (!next) throw new Error('没走到乘法任务')
      const result = a1Field.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }

    // 当前乘数是偶数时，正确的选择是「不异或」，故意选「异或」
    let current = state
    for (let guard = 0; guard < MUL_ROUNDS; guard++) {
      const cursor = current.cursor
      if (!cursor) break
      if ((cursor.b & 1) === 0) {
        const bad = a1Field.step(current, { kind: 'round', take: true })
        expect(bad.ok).toBe(false)
        if (!bad.ok) {
          expect(bad.misstep.kind).toBe('wrong-value')
          expect(bad.state.cursor).toEqual(cursor)
          expect(bad.state.mistakes).toBe(current.mistakes + 1)
        }
        return
      }
      const next = a1Field.expected(current)
      const result = a1Field.step(current, next as { kind: 'round'; take: boolean })
      if (!result.ok) throw new Error(result.misstep.message)
      current = result.state
    }
    throw new Error('八轮里没遇到偶数乘数，测试前提不成立')
  })

  it('填错答案被拒绝，题目不前进', () => {
    const state = fresh()
    const task = state.tasks[0]
    const wrong = (task?.a as number) ^ (task?.b as number) ^ 1
    const result = a1Field.step(state, { kind: 'answer', value: wrong })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.state.index).toBe(0)
      expect(result.state.mistakes).toBe(1)
    }
  })

  it('乘法阶段不接受直接填答案', () => {
    let state = fresh()
    while (!state.cursor) {
      const next = a1Field.expected(state)
      if (!next) break
      const result = a1Field.step(state, next)
      if (!result.ok) break
      state = result.state
    }
    const result = a1Field.step(state, { kind: 'answer', value: 42 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.misstep.kind).toBe('illegal')
  })

  it('reference 与自动轨迹一致', () => {
    const initial = fresh()
    const reference = a1Field.reference(initial)
    const run = runToEnd(a1Field, initial)
    expect(firstDivergence(reference, run.ops)).toBe(-1)
  })
})
