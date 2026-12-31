/**
 * A7 · 解密执行单元
 *
 * 解密不是一道"排列顺序"的谜题，而是机器按固定的逆序执行逆层：
 *   AddRoundKey → InvMixColumns → InvShiftRows → InvSubBytes
 *
 * 玩家亲手剥掉最后一轮和第 9 轮的 7 个逆运算层，再显式授权机器代做剩余 8 轮。
 * 逆层顺序写在规则卡上，是执行规格，不是要猜的答案；判分只认状态字节。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import {
  addRoundKey,
  encryptBlock,
  invMixColumns,
  invShiftRows,
  invSubBytes,
} from '../domains/aes/cipher'
import { expandKey, roundKeyAt } from '../domains/aes/keyexp'
import { INV_SBOX } from '../domains/aes/sbox'

export type A7OpId = 'ark' | 'invmix' | 'invshift' | 'invsub'

export const OP_LABEL: Record<A7OpId, string> = {
  ark: 'AddRoundKey',
  invmix: 'InvMixColumns',
  invshift: 'InvShiftRows',
  invsub: 'InvSubBytes',
}

/** 一轮逆运算的执行顺序（机器调度规格，不是问答） */
export const INVERSE_LAYER_ORDER: readonly A7OpId[] = ['ark', 'invmix', 'invshift', 'invsub']

export interface DecryptStep {
  readonly kind: A7OpId
  readonly round: number
}

/** 手工解密的部分：最后一轮 + 第 9 轮 */
export const DECRYPT_STEPS: readonly DecryptStep[] = [
  { kind: 'ark', round: 10 },
  { kind: 'invshift', round: 10 },
  { kind: 'invsub', round: 10 },
  { kind: 'ark', round: 9 },
  { kind: 'invmix', round: 9 },
  { kind: 'invshift', round: 9 },
  { kind: 'invsub', round: 9 },
]

export const A7_SPOT: Record<'ark' | 'invsub' | 'invmix', readonly number[]> = {
  ark: [1, 6, 11, 12],
  invsub: [0, 5, 10, 15],
  invmix: [0, 4, 8, 12],
}

export interface A7State {
  readonly key: readonly number[]
  readonly plaintext: readonly number[]
  readonly ciphertext: readonly number[]
  readonly roundKeys: readonly (readonly number[])[]
  readonly state: readonly number[]
  readonly stepIndex: number
  readonly mistakes: number
  /** 收尾完成 */
  readonly finished: boolean
  /** 显式授权代做的轮数 */
  readonly delegated: number
}

export type A7Op =
  | { readonly kind: 'step'; readonly values: readonly number[] }
  | { readonly kind: 'finish' }

export type A7Event = {
  readonly kind: 'advanced'
  readonly state: readonly number[]
}

function expectedValues(state: A7State, step: DecryptStep): readonly number[] {
  const roundKey = state.roundKeys[step.round] as readonly number[]

  switch (step.kind) {
    case 'ark':
      return A7_SPOT.ark.map((cell) => (state.state[cell] as number) ^ (roundKey[cell] as number))
    case 'invsub':
      return A7_SPOT.invsub.map((cell) => INV_SBOX[state.state[cell] as number] as number)
    case 'invmix': {
      const mixed = Array.from(invMixColumns(Uint8Array.from(state.state)))
      return A7_SPOT.invmix.map((cell) => mixed[cell] as number)
    }
    default:
      return []
  }
}

function applyStep(
  state: readonly number[],
  step: DecryptStep,
  roundKey: readonly number[],
): number[] {
  const block = Uint8Array.from(state)
  switch (step.kind) {
    case 'ark':
      return Array.from(addRoundKey(block, Uint8Array.from(roundKey)))
    case 'invsub':
      return Array.from(invSubBytes(block))
    case 'invshift':
      return Array.from(invShiftRows(block))
    case 'invmix':
      return Array.from(invMixColumns(block))
  }
}

/** 从 X_8 一路解回明文：每轮反过来剥，最后再剥掉 AddRoundKey(0) */
export function completeDecryption(
  state: readonly number[],
  roundKeys: readonly (readonly number[])[],
): number[] {
  let current = [...state]
  for (let round = 8; round >= 1; round--) {
    const roundKey = roundKeys[round] as readonly number[]
    current = applyStep(current, { kind: 'ark', round }, roundKey)
    current = applyStep(current, { kind: 'invmix', round }, roundKey)
    current = applyStep(current, { kind: 'invshift', round }, roundKey)
    current = applyStep(current, { kind: 'invsub', round }, roundKey)
  }
  return applyStep(current, { kind: 'ark', round: 0 }, roundKeys[0] as readonly number[])
}

export const a7Decrypt: Machine<A7State, A7Op, A7Event> = {
  id: 'aes.a7',

  init(seed: string, _assist: AssistConfig): A7State {
    const rng = new Rng(`a7:${seed}`)
    const key = Array.from(rng.bytes(16))
    const plaintext = Array.from(rng.bytes(16))
    const ciphertext = Array.from(encryptBlock(Uint8Array.from(plaintext), Uint8Array.from(key)))
    const schedule = expandKey(Uint8Array.from(key))
    const roundKeys = Array.from({ length: 11 }, (_, round) =>
      Array.from(roundKeyAt(schedule, round)),
    )

    return {
      key,
      plaintext,
      ciphertext,
      roundKeys,
      state: ciphertext,
      stepIndex: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: A7State): readonly Op[] {
    return state.stepIndex < DECRYPT_STEPS.length ? [{ kind: 'step' }] : [{ kind: 'finish' }]
  },

  expected(state: A7State): A7Op | null {
    if (state.stepIndex < DECRYPT_STEPS.length) {
      const step = DECRYPT_STEPS[state.stepIndex] as DecryptStep
      return { kind: 'step', values: [...expectedValues(state, step)] }
    }
    return state.finished ? null : { kind: 'finish' }
  },

  step(state: A7State, op: A7Op): StepResult<A7State, A7Event> {
    if (state.stepIndex < DECRYPT_STEPS.length) {
      if (op.kind !== 'step') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '现在该做逆运算' } }
      }
      const step = DECRYPT_STEPS[state.stepIndex] as DecryptStep
      const expected = expectedValues(state, step)

      if (expected.length === 0) {
        if (op.values.length !== 0) {
          return { ok: false, state, misstep: { kind: 'illegal', message: '这一步没有取值' } }
        }
      } else {
        if (op.values.length !== expected.length) {
          return { ok: false, state, misstep: { kind: 'illegal', message: '抽查格数不对' } }
        }
        for (let i = 0; i < expected.length; i++) {
          if (op.values[i] !== expected[i]) {
            const cell = (A7_SPOT[step.kind as 'ark' | 'invsub' | 'invmix'] as readonly number[])[
              i
            ] as number
            return {
              ok: false,
              state: { ...state, mistakes: state.mistakes + 1 },
              misstep: {
                kind: 'wrong-value',
                message: `r${cell % 4}c${Math.floor(cell / 4)} 应该是 0x${hex(expected[i] as number)}`,
                divergenceAt: state.stepIndex,
              },
            }
          }
        }
      }

      const next = applyStep(state.state, step, state.roundKeys[step.round] as readonly number[])
      return {
        ok: true,
        state: { ...state, state: next, stepIndex: state.stepIndex + 1 },
        events: [{ kind: 'advanced', state: next }],
      }
    }

    if (op.kind !== 'finish') {
      return { ok: false, state, misstep: { kind: 'illegal', message: '该授权代做剩余轮次了' } }
    }
    if (state.finished) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '已经解完了' } }
    }
    const plaintext = completeDecryption(state.state, state.roundKeys)
    return {
      ok: true,
      state: {
        ...state,
        state: plaintext,
        stepIndex: DECRYPT_STEPS.length,
        finished: true,
        delegated: 8,
      },
      events: [{ kind: 'advanced', state: plaintext }],
    }
  },

  status(state: A7State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A7State): ViewModel {
    return {
      stepIndex: state.stepIndex,
      total: DECRYPT_STEPS.length,
      mistakes: state.mistakes,
      delegated: state.delegated,
    }
  },

  reference(state: A7State): readonly A7Op[] {
    const ops: A7Op[] = []
    let cursor = state
    for (let guard = 0; guard < 32; guard++) {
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

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
