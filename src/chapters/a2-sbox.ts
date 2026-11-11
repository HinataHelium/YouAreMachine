/**
 * A2 · 从零推导 S-box
 *
 * S-box 不是一张来路不明的表。它只有两步：
 *   1. 在 GF(2⁸) 里求逆元（0 约定映到 0）
 *   2. 对结果做一次仿射变换
 *
 * 本关抽 4 个字节，每个都要亲手走完这两步，最后把整张表算出来。
 * 玩家算出来的值直接和 sbox.ts 的现算结果比较 —— 同一套代码，没有第二份。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { inv } from '../domains/aes/gf'
import { affine } from '../domains/aes/sbox'

export type A2Stage = 'inverse' | 'affine'

export interface A2Task {
  readonly stage: A2Stage
  readonly input: number
}

export interface A2State {
  readonly tasks: readonly A2Task[]
  readonly index: number
  readonly mistakes: number
  /** 已经亲手推完 S-box 输出的输入字节 */
  readonly derived: readonly number[]
}

export type A2Op = { readonly kind: 'answer'; readonly value: number }

export type A2Event =
  | { readonly kind: 'derived'; readonly input: number; readonly output: number }
  | { readonly kind: 'next'; readonly index: number }

/** 抽几个字节来手算 */
export const A2_SAMPLES = 4

/** 某个任务的正确答案：求逆阶段给逆元，仿射阶段给 S-box 输出 */
export function answerOf(task: A2Task): number {
  return task.stage === 'inverse' ? inv(task.input) : affine(inv(task.input))
}

function buildTasks(rng: Rng): A2Task[] {
  const pool = Array.from({ length: 256 }, (_, index) => index)
  const picked: number[] = []
  for (let i = 0; i < A2_SAMPLES; i++) {
    const at = rng.nextInt(pool.length)
    picked.push(pool[at] as number)
    pool[at] = pool[pool.length - 1] as number
    pool.pop()
  }

  const tasks: A2Task[] = []
  for (const input of picked) {
    tasks.push({ stage: 'inverse', input })
    tasks.push({ stage: 'affine', input })
  }
  return tasks
}

export const a2Sbox: Machine<A2State, A2Op, A2Event> = {
  id: 'aes.a2',

  init(seed: string, _assist: AssistConfig): A2State {
    const rng = new Rng(`a2:${seed}`)
    return { tasks: buildTasks(rng), index: 0, mistakes: 0, derived: [] }
  },

  legal(state: A2State): readonly Op[] {
    return state.index >= state.tasks.length ? [] : [{ kind: 'answer' }]
  },

  expected(state: A2State): A2Op | null {
    const task = state.tasks[state.index]
    return task ? { kind: 'answer', value: answerOf(task) } : null
  },

  step(state: A2State, op: A2Op): StepResult<A2State, A2Event> {
    const task = state.tasks[state.index]
    if (!task) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '四个字节都推完了' } }
    }
    if (op.kind !== 'answer') {
      return { ok: false, state, misstep: { kind: 'illegal', message: '这一关要直接填结果' } }
    }
    if (!Number.isInteger(op.value) || op.value < 0 || op.value > 255) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '结果必须是 0..255 的字节' } }
    }

    const expected = answerOf(task)
    if (op.value !== expected) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message:
            task.stage === 'inverse'
              ? `0x${hex(task.input)} 的逆元不是 0x${hex(op.value)}`
              : `仿射之后不是 0x${hex(op.value)}`,
          divergenceAt: state.index,
        },
      }
    }

    const derived = task.stage === 'affine' ? [...state.derived, task.input] : state.derived
    const nextIndex = state.index + 1

    return {
      ok: true,
      state: { ...state, index: nextIndex, derived },
      events:
        task.stage === 'affine'
          ? [
              { kind: 'derived', input: task.input, output: expected },
              { kind: 'next', index: nextIndex },
            ]
          : [{ kind: 'next', index: nextIndex }],
    }
  },

  status(state: A2State) {
    return state.index >= state.tasks.length ? 'solved' : 'running'
  },

  view(state: A2State): ViewModel {
    return {
      index: state.index,
      total: state.tasks.length,
      stage: state.tasks[state.index]?.stage ?? null,
      derived: state.derived.length,
    }
  },

  reference(state: A2State): readonly A2Op[] {
    return state.tasks.slice(state.index).map((task) => ({ kind: 'answer', value: answerOf(task) }))
  },
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
