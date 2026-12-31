/**
 * A9 · 无提示全加密执行单元
 *
 * 不是考试，也不是问答题：这是一台完整的 AES-128 加密机。
 * 从初始轮密钥加开始，40 层全部由玩家逐字节写出 16 字节输出，
 * 没有任何高亮格、提示值、选项或维度评分。
 *
 * 允许在任意一层显式授权「机器代做剩余」，代做层数记在账本里；
 * 顺手跑完全部 40 层时，终局逐字节等于 `encryptBlock`。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { addRoundKey, mixColumns, shiftRows, subBytes } from '../domains/aes/cipher'
import { expandKey, roundKeyAt } from '../domains/aes/keyexp'

export type A9Layer = 'ark' | 'sub' | 'shift' | 'mix'

export interface A9Step {
  readonly round: number
  readonly layer: A9Layer
}

export const A9_ROUNDS = 10

export function buildSchedule(): A9Step[] {
  const steps: A9Step[] = [{ round: 0, layer: 'ark' }]
  for (let round = 1; round < A9_ROUNDS; round++) {
    steps.push({ round, layer: 'sub' })
    steps.push({ round, layer: 'shift' })
    steps.push({ round, layer: 'mix' })
    steps.push({ round, layer: 'ark' })
  }
  steps.push({ round: A9_ROUNDS, layer: 'sub' })
  steps.push({ round: A9_ROUNDS, layer: 'shift' })
  steps.push({ round: A9_ROUNDS, layer: 'ark' })
  return steps
}

export const A9_SCHEDULE: readonly A9Step[] = buildSchedule()

export const LAYER_LABEL: Record<A9Layer, string> = {
  ark: 'AddRoundKey',
  sub: 'SubBytes',
  shift: 'ShiftRows',
  mix: 'MixColumns',
}

/** 这一层的规则（只描述状态怎么变，不提示答案） */
export const LAYER_RULE: Record<A9Layer, string> = {
  ark: '当前状态逐字节异或本轮轮密钥，写出 16 个字节。',
  sub: '每个字节查 S-box 替换，写出 16 个字节。',
  shift: '第 r 行循环左移 r 字节，写出 16 个字节。',
  mix: '每一列在 GF(2⁸) 上乘固定矩阵，写出 16 个字节。',
}

export interface A9State {
  readonly key: readonly number[]
  readonly plaintext: readonly number[]
  readonly roundKeys: readonly (readonly number[])[]
  readonly state: readonly number[]
  readonly index: number
  readonly mistakes: number
  readonly delegated: number
  readonly finished: boolean
}

export type A9Op =
  | { readonly kind: 'layer'; readonly values: readonly number[] }
  | { readonly kind: 'delegateRest' }

export type A9Event = {
  readonly kind: 'layer'
  readonly index: number
  readonly state: readonly number[]
  readonly auto?: boolean
}

function applyLayer(
  state: readonly number[],
  layer: A9Layer,
  roundKey: readonly number[],
): number[] {
  const block = Uint8Array.from(state)
  switch (layer) {
    case 'ark':
      return Array.from(addRoundKey(block, Uint8Array.from(roundKey)))
    case 'sub':
      return Array.from(subBytes(block))
    case 'shift':
      return Array.from(shiftRows(block))
    case 'mix':
      return Array.from(mixColumns(block))
  }
}

export function expectedLayer(state: A9State): readonly number[] {
  const step = A9_SCHEDULE[state.index]
  if (!step) return []
  return applyLayer(state.state, step.layer, state.roundKeys[step.round] as readonly number[])
}

export const a9Exam: Machine<A9State, A9Op, A9Event> = {
  id: 'aes.a9',

  init(seed: string, _assist: AssistConfig): A9State {
    const rng = new Rng(`a9:${seed}`)
    const key = Array.from(rng.bytes(16))
    const plaintext = Array.from(rng.bytes(16))
    const schedule = expandKey(Uint8Array.from(key))
    const roundKeys = Array.from({ length: A9_ROUNDS + 1 }, (_, round) =>
      Array.from(roundKeyAt(schedule, round)),
    )
    return {
      key,
      plaintext,
      roundKeys,
      state: plaintext,
      index: 0,
      mistakes: 0,
      delegated: 0,
      finished: false,
    }
  },

  legal(state: A9State): readonly Op[] {
    if (state.finished) return []
    return [
      { kind: 'layer' },
      ...(state.index < A9_SCHEDULE.length ? [{ kind: 'delegateRest' }] : []),
    ]
  },

  expected(state: A9State): A9Op | null {
    const step = A9_SCHEDULE[state.index]
    if (!step) return null
    return { kind: 'layer', values: [...expectedLayer(state)] }
  },

  step(state: A9State, op: A9Op): StepResult<A9State, A9Event> {
    const step = A9_SCHEDULE[state.index]
    if (!step || state.finished) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '整块已经加密完了' } }
    }

    if (op.kind === 'delegateRest') {
      let current = [...state.state]
      for (let i = state.index; i < A9_SCHEDULE.length; i++) {
        const s = A9_SCHEDULE[i] as A9Step
        current = applyLayer(current, s.layer, state.roundKeys[s.round] as readonly number[])
      }
      return {
        ok: true,
        state: {
          ...state,
          state: current,
          index: A9_SCHEDULE.length,
          delegated: A9_SCHEDULE.length - state.index,
          finished: true,
        },
        events: [{ kind: 'layer', index: A9_SCHEDULE.length, state: current, auto: true }],
        auto: true,
      }
    }

    if (
      op.values.length !== 16 ||
      op.values.some((v) => !Number.isInteger(v) || v < 0 || v > 255)
    ) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '需要 16 个 0..255 的字节' } }
    }
    const expected = expectedLayer(state)
    for (let i = 0; i < 16; i++) {
      if (op.values[i] !== expected[i]) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: `${LAYER_LABEL[step.layer]} 第 ${i} 字节与机器规格不符`,
            divergenceAt: state.index,
          },
        }
      }
    }

    const next = applyLayer(
      state.state,
      step.layer,
      state.roundKeys[step.round] as readonly number[],
    )
    const index = state.index + 1
    return {
      ok: true,
      state: {
        ...state,
        state: next,
        index,
        finished: index >= A9_SCHEDULE.length,
      },
      events: [{ kind: 'layer', index, state: next }],
    }
  },

  status(state: A9State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A9State): ViewModel {
    const step = A9_SCHEDULE[state.index]
    return {
      index: state.index,
      total: A9_SCHEDULE.length,
      round: step?.round ?? A9_ROUNDS,
      layer: step?.layer ?? null,
      mistakes: state.mistakes,
      delegated: state.delegated,
    }
  },

  reference(state: A9State): readonly A9Op[] {
    const ops: A9Op[] = []
    let cursor = state
    for (let guard = 0; guard < A9_SCHEDULE.length + 1; guard++) {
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
