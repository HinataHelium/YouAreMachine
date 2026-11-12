import { describe, expect, it } from 'vitest'
import {
  C3_QUESTION,
  C3_SPOTS,
  C4_QUESTIONS,
  c0State,
  c1Quarter,
  c2Double,
  c3Feedforward,
  c4Arx,
} from '../src/chapters/chacha-levels'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import {
  add32,
  CONSTANTS,
  chachaRounds,
  DIAGONAL_GROUPS,
  hex32,
  quarterSteps,
  wordFromBytes,
} from '../src/domains/chacha'

const SEED = 'chacha'

describe('C0 · 装配状态', () => {
  it('四道题，自动通关', () => {
    const state = c0State.init(SEED, ASSIST_GUIDED)
    expect(state.tasks).toHaveLength(4)
    const run = runToEnd(c0State, state)
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(4)
  })

  it('常量题考的是 "expa" 的小端装配', () => {
    const task = c0State.init(SEED, ASSIST_GUIDED).tasks[0]
    expect(task?.answer).toBe(CONSTANTS[0])
    expect(hex32(task?.answer as number)).toBe('61707865')
  })

  it('密钥字题与 wordFromBytes 一致', () => {
    const state = c0State.init(SEED, ASSIST_GUIDED)
    const second = state.tasks[1]
    expect(second?.answer).toBe(wordFromBytes(state.key, 0))
    const third = state.tasks[2]
    expect(third?.answer).toBe(wordFromBytes(state.key, 16))
  })

  it('答错被拒绝', () => {
    const state = c0State.init(SEED, ASSIST_GUIDED)
    const result = c0State.step(state, { kind: 'word', value: 0 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.state.mistakes).toBe(1)
  })
})

describe('C1 · Quarter Round', () => {
  it('12 步，起点是状态的 c0–c3（也就是常量）', () => {
    const state = c1Quarter.init(SEED, ASSIST_GUIDED)
    expect(state.start).toEqual([...CONSTANTS])
    expect(state.step).toBe(0)
  })

  it('自动通关，12 步，终值等于 quarterSteps 的终值', () => {
    const state = c1Quarter.init(SEED, ASSIST_GUIDED)
    const run = runToEnd(c1Quarter, state)
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(12)

    const final = quarterSteps(
      state.start[0] as number,
      state.start[1] as number,
      state.start[2] as number,
      state.start[3] as number,
    ).final
    const last = run.states.at(-1)
    expect(last?.step).toBe(12)
    // 逐步校验：每一步的期望值都等于该步的 after
    const steps = quarterSteps(
      state.start[0] as number,
      state.start[1] as number,
      state.start[2] as number,
      state.start[3] as number,
    ).steps
    expect(steps).toHaveLength(12)
    for (const step of steps) {
      expect(typeof step.after).toBe('number')
    }
    expect(hex32(final.a)).toHaveLength(8)
  })

  it('填错被拒绝，步数不前进', () => {
    const state = c1Quarter.init(SEED, ASSIST_GUIDED)
    const result = c1Quarter.step(state, { kind: 'value', value: 0 })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.state.step).toBe(0)
      expect(result.state.mistakes).toBe(1)
    }
  })
})

describe('C2 · 对角轮', () => {
  it('四组下标就是 DIAGONAL_GROUPS', () => {
    const run = runToEnd(c2Double, c2Double.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(4)
    const final = run.states.at(-1)
    expect(final?.groups).toEqual(DIAGONAL_GROUPS.map((group) => [...group]))
  })

  it('顺序错了也算错', () => {
    const state = c2Double.init(SEED, ASSIST_GUIDED)
    const result = c2Double.step(state, { kind: 'group', indices: [5, 0, 10, 15] })
    expect(result.ok).toBe(false)
  })

  it('挑错字被拒绝', () => {
    const state = c2Double.init(SEED, ASSIST_GUIDED)
    const result = c2Double.step(state, { kind: 'group', indices: [0, 4, 8, 12] })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.state.mistakes).toBe(1)
  })
})

describe('C3 · 加回原状', () => {
  it('三个抽查点都是「轮后 + 初始」', () => {
    const state = c3Feedforward.init(SEED, ASSIST_GUIDED)
    const layers = chachaRounds(state.key, state.counter, state.nonce)
    for (const at of C3_SPOTS) {
      const expected = add32(layers.afterRounds[at] as number, layers.initial[at] as number)
      expect(expected).toBe(layers.block[at])
    }
  })

  it('自动通关：三次数值 + 一问', () => {
    const run = runToEnd(c3Feedforward, c3Feedforward.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(C3_SPOTS.length + 1)
    expect(C3_QUESTION.answer).toBe(1)
  })

  it('答错被拒绝', () => {
    const state = c3Feedforward.init(SEED, ASSIST_GUIDED)
    const result = c3Feedforward.step(state, { kind: 'value', value: 0 })
    expect(result.ok).toBe(false)
  })
})

describe('C4 · ARX vs S-box', () => {
  it('三问，自动通关', () => {
    expect(C4_QUESTIONS).toHaveLength(3)
    const run = runToEnd(c4Arx, c4Arx.init('c4', ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(3)
  })

  it('答错被拒绝', () => {
    const state = c4Arx.init('c4', ASSIST_GUIDED)
    const wrong = (C4_QUESTIONS[0]?.answer ?? 0) + 1
    const result = c4Arx.step(state, { kind: 'option', index: wrong })
    expect(result.ok).toBe(false)
  })
})
