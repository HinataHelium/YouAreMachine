import { describe, expect, it } from 'vitest'
import {
  ASSIST_STANDARD,
  type AssistConfig,
  firstDivergence,
  type Machine,
  runToEnd,
} from '../src/core/machine'

/**
 * 一个玩具机器，只为验证协议本身：把字节序列逐位取反。
 * 真正的章节（AES/RSA/Enigma）都按这套接口实现。
 */

type FlipOp = { kind: 'flip'; at: number }
type FlipEvent = { kind: 'flipped'; at: number; from: number; to: number; auto?: boolean }
interface FlipState {
  readonly bytes: readonly number[]
  readonly done: number
}

const flipper: Machine<FlipState, FlipOp, FlipEvent> = {
  id: 'toy.flip',
  init(seed: string, assist: AssistConfig) {
    const bytes = [...seed].map((ch) => ch.charCodeAt(0) & 0xff)
    return { bytes, done: assist.level === 1 ? 0 : 0 }
  },
  legal(state) {
    return state.done >= state.bytes.length ? [] : [{ kind: 'flip', at: state.done }]
  },
  expected(state) {
    return state.done >= state.bytes.length ? null : { kind: 'flip', at: state.done }
  },
  step(state, op) {
    if (op.at !== state.done) {
      return {
        ok: false,
        state,
        misstep: {
          kind: 'wrong-target',
          message: `应该处理第 ${state.done} 个字节`,
          divergenceAt: state.done,
        },
      }
    }
    const from = state.bytes[state.done] as number
    const to = from ^ 0xff
    const bytes = state.bytes.map((b, i) => (i === state.done ? to : b))
    return {
      ok: true,
      state: { bytes, done: state.done + 1 },
      events: [{ kind: 'flipped', at: state.done, from, to }],
    }
  },
  status(state) {
    return state.done >= state.bytes.length ? 'solved' : 'running'
  },
  view(state) {
    return { bytes: state.bytes, progress: `${state.done}/${state.bytes.length}` }
  },
  reference(state) {
    const ops: FlipOp[] = []
    for (let i = state.done; i < state.bytes.length; i++) ops.push({ kind: 'flip', at: i })
    return ops
  },
}

describe('机器协议', () => {
  it('init 是确定性的', () => {
    const a = flipper.init('abc', ASSIST_STANDARD)
    const b = flipper.init('abc', ASSIST_STANDARD)
    expect(a).toEqual(b)
  })

  it('legal / expected / status 自洽', () => {
    const state = flipper.init('ab', ASSIST_STANDARD)
    expect(flipper.legal(state)).toHaveLength(1)
    expect(flipper.expected(state)).toMatchObject({ kind: 'flip', at: 0 })
    expect(flipper.status(state)).toBe('running')
  })

  it('错误的 op 被拒绝且状态不前进', () => {
    const state = flipper.init('ab', ASSIST_STANDARD)
    const result = flipper.step(state, { kind: 'flip', at: 1 })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-target')
      expect(result.misstep.divergenceAt).toBe(0)
      expect(result.state).toBe(state)
    }
  })

  it('runToEnd 能自动通关，并留下轨迹', () => {
    const initial = flipper.init('abc', ASSIST_STANDARD)
    const run = runToEnd(flipper, initial)
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(3)
    expect(run.events).toHaveLength(3)
    expect(run.states.at(-1)?.bytes).toEqual([0x9e, 0x9d, 0x9c])
  })

  it('firstDivergence 定位第一次不同', () => {
    const expected: FlipOp[] = [
      { kind: 'flip', at: 0 },
      { kind: 'flip', at: 1 },
      { kind: 'flip', at: 2 },
    ]
    expect(firstDivergence(expected, expected)).toBe(-1)
    expect(firstDivergence([{ kind: 'flip', at: 0 }], expected)).toBe(1)
    expect(
      firstDivergence(
        [
          { kind: 'flip', at: 0 },
          { kind: 'flip', at: 9 },
        ],
        expected,
      ),
    ).toBe(1)
  })

  it('reference 给出的序列确实能通关', () => {
    const initial = flipper.init('xyz', ASSIST_STANDARD)
    let state = initial
    for (const op of flipper.reference(initial)) {
      const result = flipper.step(state, op)
      expect(result.ok).toBe(true)
      if (result.ok) state = result.state
    }
    expect(flipper.status(state)).toBe('solved')
  })
})
