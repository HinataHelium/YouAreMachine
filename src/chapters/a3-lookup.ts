/**
 * A3 · 查表训练
 *
 * 只练一件事：给定输入字节，在 16×16 表里点中它所在的格子。
 *
 * 注意这里的判据不是"值对不对"，而是"格子对不对"：
 * S-box 表的第 r 行第 c 列，索引就是 r*16+c，所以只要点中下标等于输入的那一格，就是查对了。
 * 这一点很关键 —— 它逼你用"高 4 位定位行、低 4 位定位列"的方法，而不是在全表里找数值。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'

export const A3_ROUNDS = 10

export interface A3State {
  readonly queue: readonly number[]
  readonly index: number
  readonly mistakes: number
  /** 答错过的输入，复盘用 */
  readonly missed: readonly number[]
}

export type A3Op = { readonly kind: 'pick'; readonly cell: number }

export type A3Event =
  | { readonly kind: 'hit'; readonly input: number }
  | { readonly kind: 'miss'; readonly input: number; readonly cell: number }

export const a3Lookup: Machine<A3State, A3Op, A3Event> = {
  id: 'aes.a3',

  init(seed: string, _assist: AssistConfig): A3State {
    const rng = new Rng(`a3:${seed}`)
    // 不重复抽 10 个输入，避免同一题出现两次
    const pool = Array.from({ length: 256 }, (_, index) => index)
    const queue: number[] = []
    for (let i = 0; i < A3_ROUNDS; i++) {
      const pick = rng.nextInt(pool.length)
      queue.push(pool[pick] as number)
      pool[pick] = pool[pool.length - 1] as number
      pool.pop()
    }
    return { queue, index: 0, mistakes: 0, missed: [] }
  },

  legal(state: A3State): readonly Op[] {
    return state.index >= state.queue.length ? [] : [{ kind: 'pick' }]
  },

  expected(state: A3State): A3Op | null {
    const input = state.queue[state.index]
    return input === undefined ? null : { kind: 'pick', cell: input }
  },

  step(state: A3State, op: A3Op): StepResult<A3State, A3Event> {
    const input = state.queue[state.index]
    if (input === undefined) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '十题都做完了' } }
    }
    if (!Number.isInteger(op.cell) || op.cell < 0 || op.cell > 255) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '格子下标越界' } }
    }

    if (op.cell !== input) {
      return {
        ok: false,
        state: {
          ...state,
          mistakes: state.mistakes + 1,
          missed: state.missed.includes(input) ? state.missed : [...state.missed, input],
        },
        misstep: {
          kind: 'wrong-target',
          message: `0x${hex(input)} 在第 ${input >> 4} 行第 ${input & 0x0f} 列`,
          divergenceAt: state.index,
        },
      }
    }

    return {
      ok: true,
      state: { ...state, index: state.index + 1 },
      events: [{ kind: 'hit', input }],
    }
  },

  status(state: A3State) {
    return state.index >= state.queue.length ? 'solved' : 'running'
  },

  view(state: A3State): ViewModel {
    return { index: state.index, total: state.queue.length, mistakes: state.mistakes }
  },

  reference(state: A3State): readonly A3Op[] {
    return state.queue.slice(state.index).map((input) => ({ kind: 'pick', cell: input }))
  },
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
