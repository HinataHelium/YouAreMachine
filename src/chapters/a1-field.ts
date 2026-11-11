/**
 * A1 · GF(2⁸) 实验室
 *
 * 四种任务，由浅入深，都要求玩家真的把字节当多项式算一遍：
 *   sum   加法就是异或 —— 因为特征为 2
 *   xtime 乘 x —— 左移，溢出则按 m(x) 折回
 *   mul   任意乘法 —— 8 轮 shift-and-add，每轮由玩家判断是否累加
 *   inv   求逆 —— 用 3 的幂表把乘法变成指数加法
 *
 * 代数结构由 polynomial.ts 提供，运算仍然只有 gf.ts 那一份实现。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { inv, mul, xtime } from '../domains/aes/gf'

export type A1TaskKind = 'sum' | 'xtime' | 'mul' | 'inv'

export interface A1Task {
  readonly kind: A1TaskKind
  readonly a: number
  readonly b: number
}

/** 一次乘法任务进行到哪一轮 */
export interface MulCursor {
  readonly a: number
  readonly b: number
  readonly acc: number
  readonly round: number
}

export type A1Op =
  | { readonly kind: 'answer'; readonly value: number }
  | { readonly kind: 'round'; readonly take: boolean }

export type A1Event =
  | {
      readonly kind: 'round'
      readonly round: number
      readonly take: boolean
      readonly a: number
      readonly b: number
      readonly acc: number
    }
  | { readonly kind: 'next'; readonly index: number }

export interface A1State {
  readonly tasks: readonly A1Task[]
  readonly index: number
  readonly cursor: MulCursor | null
  readonly mistakes: number
}

export const MUL_ROUNDS = 8

function answerOf(task: A1Task): number {
  switch (task.kind) {
    case 'sum':
      return task.a ^ task.b
    case 'xtime':
      return xtime(task.a)
    case 'mul':
      return mul(task.a, task.b)
    case 'inv':
      return inv(task.a)
  }
}

function buildTasks(rng: Rng): A1Task[] {
  const tasks: A1Task[] = []
  // 加法：先来两个，建立"域加法 = 逐位异或"的直觉
  for (let i = 0; i < 2; i++) tasks.push({ kind: 'sum', a: rng.nextInt(256), b: rng.nextInt(256) })
  // 乘 x：这是整个域乘法的原子操作
  for (let i = 0; i < 2; i++) tasks.push({ kind: 'xtime', a: rng.nextInt(256), b: 0 })
  // 任意乘法：八轮 shift-and-add
  tasks.push({ kind: 'mul', a: rng.nextInt(256), b: rng.nextInt(256) })
  // 求逆：非零元素
  tasks.push({ kind: 'inv', a: 1 + rng.nextInt(255), b: 0 })
  return tasks
}

function startTask(state: A1State, index: number): A1State {
  if (index >= state.tasks.length) return { ...state, index, cursor: null }
  const task = state.tasks[index] as A1Task
  if (task.kind !== 'mul') return { ...state, index, cursor: null }
  return { ...state, index, cursor: { a: task.a, b: task.b, acc: 0, round: 0 } }
}

export const a1Field: Machine<A1State, A1Op, A1Event> = {
  id: 'aes.a1',

  init(seed: string, _assist: AssistConfig): A1State {
    const rng = new Rng(`a1:${seed}`)
    const tasks = buildTasks(rng)
    return startTask({ tasks, index: 0, cursor: null, mistakes: 0 }, 0)
  },

  legal(state: A1State): readonly Op[] {
    if (state.index >= state.tasks.length) return []
    return state.cursor ? [{ kind: 'round' }] : [{ kind: 'answer' }]
  },

  expected(state: A1State): A1Op | null {
    if (state.cursor) return { kind: 'round', take: (state.cursor.b & 1) === 1 }
    const task = state.tasks[state.index]
    if (!task) return null
    return { kind: 'answer', value: answerOf(task) }
  },

  step(state: A1State, op: A1Op): StepResult<A1State, A1Event> {
    const task = state.tasks[state.index]
    if (!task) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '这一关已经做完了' } }
    }

    // ---- 乘法任务：一轮一轮判断 ----
    if (state.cursor) {
      if (op.kind !== 'round') {
        return {
          ok: false,
          state,
          misstep: { kind: 'illegal', message: '现在该判断这一轮是否累加，不是填答案' },
        }
      }

      const { a, b, acc, round } = state.cursor
      const shouldTake = (b & 1) === 1
      if (op.take !== shouldTake) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: `第 ${round + 1} 轮：乘数的最低位是 ${b & 1}，${shouldTake ? '应该' : '不该'}异或`,
            divergenceAt: round,
          },
        }
      }

      const nextAcc = shouldTake ? acc ^ a : acc
      const nextA = xtime(a)
      const nextB = b >> 1
      const nextRound = round + 1
      const event: A1Event = {
        kind: 'round',
        round: nextRound,
        take: shouldTake,
        a: nextA,
        b: nextB,
        acc: nextAcc,
      }

      if (nextRound >= MUL_ROUNDS) {
        const advanced = startTask({ ...state, cursor: null }, state.index + 1)
        return {
          ok: true,
          state: advanced,
          events: [event, { kind: 'next', index: advanced.index }],
        }
      }

      return {
        ok: true,
        state: { ...state, cursor: { a: nextA, b: nextB, acc: nextAcc, round: nextRound } },
        events: [event],
      }
    }

    // ---- 其余任务：直接填答案 ----
    if (op.kind !== 'answer') {
      return { ok: false, state, misstep: { kind: 'illegal', message: '这个任务要直接填结果' } }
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
          message: `${describe(task)} 的结果不是 0x${hex(op.value)}`,
          divergenceAt: state.index,
        },
      }
    }

    const advanced = startTask(state, state.index + 1)
    return { ok: true, state: advanced, events: [{ kind: 'next', index: advanced.index }] }
  },

  status(state: A1State) {
    return state.index >= state.tasks.length ? 'solved' : 'running'
  },

  view(state: A1State): ViewModel {
    return {
      index: state.index,
      total: state.tasks.length,
      kind: state.tasks[state.index]?.kind ?? null,
      mistakes: state.mistakes,
    }
  },

  reference(state: A1State): readonly A1Op[] {
    const ops: A1Op[] = []
    let cursor = state
    for (let guard = 0; guard < 128; guard++) {
      const next = this.expected(cursor)
      if (next === null) break
      const result = this.step(cursor, next)
      if (!result.ok) break
      ops.push(next)
      cursor = result.state
    }
    return ops
  },
}

export function describe(task: A1Task): string {
  switch (task.kind) {
    case 'sum':
      return `0x${hex(task.a)} ⊕ 0x${hex(task.b)}`
    case 'xtime':
      return `0x${hex(task.a)} · x`
    case 'mul':
      return `0x${hex(task.a)} ⊗ 0x${hex(task.b)}`
    case 'inv':
      return `0x${hex(task.a)} 的乘法逆元`
  }
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
