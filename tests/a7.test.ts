import { describe, expect, it } from 'vitest'
import {
  A7_SPOT,
  type A7State,
  a7Decrypt,
  completeDecryption,
  DECRYPT_STEPS,
  ORDER_ANSWER,
} from '../src/chapters/a7-decrypt'
import { toHex } from '../src/core/hex'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { decryptBlock, encryptBlock } from '../src/domains/aes'

const SEED = 'undo'

function fresh(): A7State {
  return a7Decrypt.init(SEED, ASSIST_GUIDED)
}

/** 跳过顺序谜题，直接落到手工解密阶段 */
function atDecryptSteps(): A7State {
  let state = fresh()
  for (const op of ORDER_ANSWER) {
    const result = a7Decrypt.step(state, { kind: 'order', op })
    if (!result.ok) throw new Error(result.misstep.message)
    state = result.state
  }
  return state
}

describe('A7 · 解密', () => {
  it('seed 决定题目，密文确实是明文的加密结果', () => {
    const state = fresh()
    expect(a7Decrypt.init(SEED, ASSIST_GUIDED)).toEqual(state)
    expect(toHex(state.ciphertext)).toBe(
      toHex(encryptBlock(Uint8Array.from(state.plaintext), Uint8Array.from(state.key))),
    )
    expect(state.state).toEqual(state.ciphertext)
  })

  it('正确答案是 AddRoundKey → InvMixColumns → InvShiftRows → InvSubBytes', () => {
    expect(ORDER_ANSWER).toEqual(['ark', 'invmix', 'invshift', 'invsub'])
  })

  it('顺序填错被拒绝', () => {
    const state = fresh()
    const bad = a7Decrypt.step(state, { kind: 'order', op: 'invsub' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.kind).toBe('wrong-value')
      expect(bad.misstep.message).toContain('AddRoundKey')
      expect(bad.state.order).toHaveLength(0)
      expect(bad.state.mistakes).toBe(1)
    }
  })

  it('自动通关，12 步（4 顺序 + 7 逆运算 + 1 收尾）', () => {
    const run = runToEnd(a7Decrypt, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(4 + DECRYPT_STEPS.length + 1)
  })

  it('解出来的明文与原始明文逐字节一致', () => {
    const run = runToEnd(a7Decrypt, fresh())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    expect(toHex(final.state)).toBe(toHex(final.plaintext))
  })

  it('多个 seed 都能解回原文', () => {
    for (const seed of ['p', 'q', 'r']) {
      const run = runToEnd(a7Decrypt, a7Decrypt.init(seed, ASSIST_GUIDED))
      const final = run.states.at(-1)
      if (!final) throw new Error('没有终态')
      expect(toHex(final.state)).toBe(toHex(final.plaintext))
    }
  })

  it('手工解密 7 步之后的中间状态，与参考实现一致', () => {
    let state = atDecryptSteps()
    for (let i = 0; i < DECRYPT_STEPS.length; i++) {
      const next = a7Decrypt.expected(state)
      if (!next) throw new Error('没有下一步')
      const result = a7Decrypt.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }

    // 此时应该停在 X_8：把剩余部分补齐必须回到明文
    const recovered = completeDecryption(state.state, state.roundKeys)
    expect(toHex(recovered)).toBe(toHex(state.plaintext))
  })

  it('抽查填错被拒绝，步骤不前进', () => {
    const state = atDecryptSteps()
    const expected = a7Decrypt.expected(state)
    if (!expected || expected.kind !== 'step') throw new Error('应该是逆运算阶段')
    const values = expected.values as readonly number[]
    const wrong = values.map((value, index) => (index === 0 ? (value + 1) & 0xff : value))

    const bad = a7Decrypt.step(state, { kind: 'step', values: wrong })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.kind).toBe('wrong-value')
      expect(bad.state.stepIndex).toBe(0)
      expect(bad.state.mistakes).toBe(1)
    }
  })

  it('InvShiftRows 这一步不需要取值', () => {
    let state = atDecryptSteps()
    const first = a7Decrypt.expected(state)
    if (!first) throw new Error('没有下一步')
    let result = a7Decrypt.step(state, first)
    if (!result.ok) throw new Error(result.misstep.message)
    state = result.state

    // 第 2 步是 InvShiftRows
    expect(DECRYPT_STEPS[1]?.kind).toBe('invshift')
    const expected = a7Decrypt.expected(state)
    expect(expected).toEqual({ kind: 'step', values: [] })

    const bad = a7Decrypt.step(state, { kind: 'step', values: [1, 2, 3, 4] })
    expect(bad.ok).toBe(false)

    result = a7Decrypt.step(state, { kind: 'step', values: [] })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.state.stepIndex).toBe(2)
  })

  it('逆列混合的抽查格分布在 4 个不同的列', () => {
    expect(A7_SPOT.invmix.map((cell) => Math.floor(cell / 4))).toEqual([0, 1, 2, 3])
  })

  it('直接用参考实现解密也得到同一份明文', () => {
    const state = fresh()
    expect(toHex(decryptBlock(Uint8Array.from(state.ciphertext), Uint8Array.from(state.key)))).toBe(
      toHex(state.plaintext),
    )
  })
})
