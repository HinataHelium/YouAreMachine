/**
 * A6 · 十轮
 *
 * 完整的 AES-128 加密，41 步：
 *   AddRoundKey(0) → 九轮 [SubBytes, ShiftRows, MixColumns, AddRoundKey]
 *   → 末轮 [SubBytes, ShiftRows, ⚠选择, AddRoundKey]
 *
 * 一层是一个操作，但每层抽查 4 格：
 *   SubBytes / AddRoundKey 抽 4 个分散格；
 *   MixColumns 只抽每列 1 格 —— 因为算某一列的任何一个输出字节，都必须把整列四个输入用上，
 *   所以 4 格等于把 4 列全部算了一遍。
 *
 * 抽查通过后，整层由参考实现执行。这不是"帮你算"，而是粒度问题：
 * 同一条规则重复 16 次，抽查 4 次足以证明你掌握了它，其余的是机械劳动。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { addRoundKey, mixColumns, shiftRows, subBytes } from '../domains/aes/cipher'
import { expandKey, roundKeyAt } from '../domains/aes/keyexp'
import { SBOX } from '../domains/aes/sbox'

export const A6_ROUNDS = 10

export type A6Phase = 'ark' | 'sub' | 'shift' | 'mix' | 'choose'

export interface A6Step {
  readonly round: number
  readonly phase: A6Phase
}

/** 每层要抽查的格子 */
export const SPOT: Record<'ark' | 'sub' | 'mix', readonly number[]> = {
  ark: [1, 6, 11, 12],
  sub: [0, 5, 10, 15],
  mix: [0, 4, 8, 12],
}

export function buildSchedule(): A6Step[] {
  const steps: A6Step[] = [{ round: 0, phase: 'ark' }]
  for (let round = 1; round <= A6_ROUNDS - 1; round++) {
    steps.push({ round, phase: 'sub' })
    steps.push({ round, phase: 'shift' })
    steps.push({ round, phase: 'mix' })
    steps.push({ round, phase: 'ark' })
  }
  steps.push({ round: A6_ROUNDS, phase: 'sub' })
  steps.push({ round: A6_ROUNDS, phase: 'shift' })
  steps.push({ round: A6_ROUNDS, phase: 'choose' })
  steps.push({ round: A6_ROUNDS, phase: 'ark' })
  return steps
}

export const A6_SCHEDULE: readonly A6Step[] = buildSchedule()

export interface A6State {
  readonly key: readonly number[]
  readonly plaintext: readonly number[]
  readonly roundKeys: readonly (readonly number[])[]
  readonly state: readonly number[]
  readonly index: number
  readonly mistakes: number
}

export type A6Op =
  | { readonly kind: 'layer'; readonly values: readonly number[] }
  | { readonly kind: 'shift'; readonly offsets: readonly number[] }
  | { readonly kind: 'choose'; readonly phase: 'mix' | 'ark' }

export type A6Event = {
  readonly kind: 'applied'
  readonly index: number
  readonly state: readonly number[]
}

export function spotCells(phase: A6Phase): readonly number[] {
  if (phase === 'ark' || phase === 'sub' || phase === 'mix') return SPOT[phase]
  return []
}

/** 该步骤的期望抽查值 */
export function expectedValues(state: A6State, step: A6Step): readonly number[] {
  const roundKey = state.roundKeys[step.round] as readonly number[]

  switch (step.phase) {
    case 'ark':
      return SPOT.ark.map((cell) => (state.state[cell] as number) ^ (roundKey[cell] as number))
    case 'sub':
      return SPOT.sub.map((cell) => SBOX[state.state[cell] as number] as number)
    case 'mix': {
      const mixed = Array.from(mixColumns(Uint8Array.from(state.state)))
      return SPOT.mix.map((cell) => mixed[cell] as number)
    }
    default:
      return []
  }
}

function applyStep(state: readonly number[], step: A6Step, roundKey: readonly number[]): number[] {
  const block = Uint8Array.from(state)
  switch (step.phase) {
    case 'ark':
      return Array.from(addRoundKey(block, Uint8Array.from(roundKey)))
    case 'sub':
      return Array.from(subBytes(block))
    case 'shift':
      return Array.from(shiftRows(block))
    case 'mix':
      return Array.from(mixColumns(block))
    default:
      return [...state]
  }
}

export const a6Cipher: Machine<A6State, A6Op, A6Event> = {
  id: 'aes.a6',

  init(seed: string, _assist: AssistConfig): A6State {
    const rng = new Rng(`a6:${seed}`)
    const key = Array.from(rng.bytes(16))
    const plaintext = Array.from(rng.bytes(16))
    const schedule = expandKey(Uint8Array.from(key))
    const roundKeys = Array.from({ length: A6_ROUNDS + 1 }, (_, round) =>
      Array.from(roundKeyAt(schedule, round)),
    )
    return { key, plaintext, roundKeys, state: plaintext, index: 0, mistakes: 0 }
  },

  legal(state: A6State): readonly Op[] {
    const step = A6_SCHEDULE[state.index]
    if (!step) return []
    switch (step.phase) {
      case 'shift':
        return [{ kind: 'shift' }]
      case 'choose':
        return [{ kind: 'choose' }]
      default:
        return [{ kind: 'layer' }]
    }
  },

  expected(state: A6State): A6Op | null {
    const step = A6_SCHEDULE[state.index]
    if (!step) return null
    switch (step.phase) {
      case 'shift':
        return { kind: 'shift', offsets: [0, 1, 2, 3] }
      case 'choose':
        return { kind: 'choose', phase: 'ark' }
      default:
        return { kind: 'layer', values: [...expectedValues(state, step)] }
    }
  },

  step(state: A6State, op: A6Op): StepResult<A6State, A6Event> {
    const step = A6_SCHEDULE[state.index]
    if (!step) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '十轮已经走完了' } }
    }

    if (step.phase === 'shift') {
      if (op.kind !== 'shift') return wrongStage(state, 'ShiftRows')
      if (op.offsets.length !== 4) return illegal(state)
      if (![0, 1, 2, 3].every((row) => op.offsets[row] === row)) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: 'ShiftRows 的规则是第 r 行左移 r 字节，四行的位移量必须各等于行号',
            divergenceAt: state.index,
          },
        }
      }
      const roundKey = state.roundKeys[step.round] as readonly number[]
      const next = applyStep(state.state, step, roundKey)
      return applied(state, next)
    }

    if (step.phase === 'choose') {
      if (op.kind !== 'choose') return wrongStage(state, '判断末轮要不要列混合')
      if (op.phase !== 'ark') {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: '末轮没有 MixColumns —— 再加一次，密文就完全错了',
            divergenceAt: state.index,
          },
        }
      }
      return { ok: true, state: { ...state, index: state.index + 1 }, events: [] }
    }

    if (op.kind !== 'layer') return wrongStage(state, phaseName(step.phase))
    if (op.values.length !== 4 || op.values.some((value) => value < 0 || value > 255)) {
      return illegal(state)
    }

    const expected = expectedValues(state, step)
    for (let i = 0; i < expected.length; i++) {
      if (op.values[i] !== expected[i]) {
        const cell = spotCells(step.phase)[i] as number
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: `r${cell % 4}c${Math.floor(cell / 4)} 应该是 0x${hex(expected[i] as number)}`,
            divergenceAt: state.index,
          },
        }
      }
    }

    const roundKey = state.roundKeys[step.round] as readonly number[]
    const next = applyStep(state.state, step, roundKey)
    return applied(state, next)
  },

  status(state: A6State) {
    return state.index >= A6_SCHEDULE.length ? 'solved' : 'running'
  },

  view(state: A6State): ViewModel {
    const step = A6_SCHEDULE[state.index]
    return {
      index: state.index,
      total: A6_SCHEDULE.length,
      round: step?.round ?? A6_ROUNDS,
      phase: step?.phase ?? null,
      mistakes: state.mistakes,
    }
  },

  reference(state: A6State): readonly A6Op[] {
    const ops: A6Op[] = []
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

// ---------------------------------------------------------------------------

function applied(state: A6State, next: readonly number[]): StepResult<A6State, A6Event> {
  const index = state.index + 1
  return {
    ok: true,
    state: { ...state, state: next, index },
    events: [{ kind: 'applied', index, state: next }],
  }
}

function phaseName(phase: A6Phase): string {
  switch (phase) {
    case 'ark':
      return 'AddRoundKey'
    case 'sub':
      return 'SubBytes'
    case 'shift':
      return 'ShiftRows'
    case 'mix':
      return 'MixColumns'
    default:
      return '选择'
  }
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}

function illegal(state: A6State): StepResult<A6State, A6Event> {
  return { ok: false, state, misstep: { kind: 'illegal', message: '参数不合法' } }
}

function wrongStage(state: A6State, what: string): StepResult<A6State, A6Event> {
  return { ok: false, state, misstep: { kind: 'illegal', message: `现在该做的是 ${what}` } }
}
