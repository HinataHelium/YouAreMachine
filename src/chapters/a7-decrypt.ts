/**
 * A7 · 解密
 *
 * 真正的问题只有一个：顺序。
 *
 * 加密一轮是  SubBytes → ShiftRows → MixColumns → AddRoundKey。
 * 从 X_r 还原 X_{r-1}，必须把每一层取逆、并且整体倒过来：
 *   AddRoundKey → InvMixColumns → InvShiftRows → InvSubBytes
 *
 * 这就是本关的顺序谜题。注意 AddRoundKey 是自逆的（异或两次还原），
 * 所以它在解密里还是它自己。
 *
 * 但标准里的 InvCipher 写的是 InvShiftRows → InvSubBytes → AddRoundKey → InvMixColumns，
 * 看起来顺序完全不同，却同样正确 —— 因为它不是从 X_r 出发，而是从 SR(SB(X_r)) 出发，
 * 把上一轮剥剩的两层一起做了。这是"同一组操作、不同的切分点"。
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

/** 从 X_r 出发的正确解密顺序 */
export const ORDER_ANSWER: readonly A7OpId[] = ['ark', 'invmix', 'invshift', 'invsub']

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
  readonly order: readonly A7OpId[]
  readonly stepIndex: number
  readonly mistakes: number
  /** 收尾完成 */
  readonly finished: boolean
}

export type A7Op =
  | { readonly kind: 'order'; readonly op: A7OpId }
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
      order: [],
      stepIndex: 0,
      mistakes: 0,
      finished: false,
    }
  },

  legal(state: A7State): readonly Op[] {
    if (state.order.length < ORDER_ANSWER.length) return [{ kind: 'order' }]
    if (state.stepIndex < DECRYPT_STEPS.length) return [{ kind: 'step' }]
    return [{ kind: 'finish' }]
  },

  expected(state: A7State): A7Op | null {
    if (state.order.length < ORDER_ANSWER.length) {
      return { kind: 'order', op: ORDER_ANSWER[state.order.length] as A7OpId }
    }
    if (state.stepIndex < DECRYPT_STEPS.length) {
      const step = DECRYPT_STEPS[state.stepIndex] as DecryptStep
      return { kind: 'step', values: [...expectedValues(state, step)] }
    }
    return { kind: 'finish' }
  },

  step(state: A7State, op: A7Op): StepResult<A7State, A7Event> {
    // ---- 顺序谜题 ----
    if (state.order.length < ORDER_ANSWER.length) {
      if (op.kind !== 'order') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '先把解密的四步排好' } }
      }
      const slot = state.order.length
      const expected = ORDER_ANSWER[slot] as A7OpId
      if (op.op !== expected) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: hintForSlot(slot, op.op),
            divergenceAt: slot,
          },
        }
      }
      return {
        ok: true,
        state: { ...state, order: [...state.order, op.op] },
        events: [],
      }
    }

    // ---- 手工解密 ----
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

    // ---- 收尾 ----
    if (op.kind !== 'finish') {
      return { ok: false, state, misstep: { kind: 'illegal', message: '该收尾了' } }
    }
    const plaintext = completeDecryption(state.state, state.roundKeys)
    return {
      ok: true,
      state: { ...state, state: plaintext, stepIndex: DECRYPT_STEPS.length, finished: true },
      events: [{ kind: 'advanced', state: plaintext }],
    }
  },

  status(state: A7State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A7State): ViewModel {
    return {
      orderFilled: state.order.length,
      stepIndex: state.stepIndex,
      total: DECRYPT_STEPS.length,
      mistakes: state.mistakes,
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

// ---------------------------------------------------------------------------

function hintForSlot(slot: number, got: A7OpId): string {
  switch (slot) {
    case 0:
      return '加密的最后一步是 AddRoundKey，所以解密的第一步必须是它 —— 它自己是自己的逆。'
    case 1:
      return '剥掉 AddRoundKey 之后露出来的是 MixColumns，所以下一步是 InvMixColumns。'
    case 2:
      return '再往里是 ShiftRows，取逆就是 InvShiftRows。'
    default:
      return `最里面是 SubBytes，所以最后一步是 InvSubBytes（不是 ${OP_LABEL[got]}）。`
  }
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
