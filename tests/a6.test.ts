import { describe, expect, it } from 'vitest'
import {
  A6_SCHEDULE,
  type A6State,
  a6Cipher,
  expectedValues,
  SPOT,
} from '../src/chapters/a6-cipher'
import { toHex } from '../src/core/hex'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { encryptBlock } from '../src/domains/aes'

const SEED = 'ten'

function fresh(): A6State {
  return a6Cipher.init(SEED, ASSIST_GUIDED)
}

describe('A6 · 十轮', () => {
  it('seed 决定题目，轮密钥有 11 组', () => {
    const state = fresh()
    expect(a6Cipher.init(SEED, ASSIST_GUIDED)).toEqual(state)
    expect(state.roundKeys).toHaveLength(11)
    expect(state.roundKeys[0]).toEqual(state.key)
    expect(state.state).toEqual(state.plaintext)
  })

  it('行程表 41 步，末轮是 sub → shift → choose → ark', () => {
    expect(A6_SCHEDULE).toHaveLength(41)
    const tail = A6_SCHEDULE.slice(-4).map((step) => step.phase)
    expect(tail).toEqual(['sub', 'shift', 'choose', 'ark'])
    // 前九轮都有列混合
    const mixCount = A6_SCHEDULE.filter((step) => step.phase === 'mix').length
    expect(mixCount).toBe(9)
  })

  it('第 0 步是初始轮密钥加', () => {
    expect(A6_SCHEDULE[0]).toEqual({ round: 0, phase: 'ark' })
  })

  it('自动通关，41 步', () => {
    const run = runToEnd(a6Cipher, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(41)
  })

  it('最终状态与参考实现 encryptBlock 完全一致', () => {
    const run = runToEnd(a6Cipher, fresh())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')

    const expected = encryptBlock(Uint8Array.from(final.plaintext), Uint8Array.from(final.key))
    expect(toHex(final.state)).toBe(toHex(expected))
  })

  it('多个 seed 都对得上参考实现', () => {
    for (const seed of ['x', 'y', 'z', 'w']) {
      const run = runToEnd(a6Cipher, a6Cipher.init(seed, ASSIST_GUIDED))
      const final = run.states.at(-1)
      if (!final) throw new Error('没有终态')
      expect(toHex(final.state)).toBe(
        toHex(encryptBlock(Uint8Array.from(final.plaintext), Uint8Array.from(final.key))),
      )
    }
  })

  it('抽查值：SubBytes 是查表，AddRoundKey 是异或', () => {
    const state = fresh()
    const step = A6_SCHEDULE[0]
    if (!step) throw new Error('没有步骤')
    const values = expectedValues(state, step)
    expect(values).toHaveLength(4)
    for (let i = 0; i < 4; i++) {
      const cell = SPOT.ark[i] as number
      expect(values[i]).toBe((state.state[cell] as number) ^ (state.roundKeys[0]?.[cell] as number))
    }
  })

  it('填错抽查值被拒绝，进度不前进', () => {
    const state = fresh()
    const expected = expectedValues(state, A6_SCHEDULE[0] as (typeof A6_SCHEDULE)[number])
    const wrong = expected.map((value, index) => (index === 0 ? (value + 1) & 0xff : value))
    const result = a6Cipher.step(state, { kind: 'layer', values: wrong })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-value')
      expect(result.state.index).toBe(0)
      expect(result.state.mistakes).toBe(1)
    }
  })

  it('末轮选 MixColumns 会被拒绝', () => {
    let state = fresh()
    while (A6_SCHEDULE[state.index]?.phase !== 'choose') {
      const next = a6Cipher.expected(state)
      if (!next) throw new Error('没走到末轮')
      const result = a6Cipher.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }

    const bad = a6Cipher.step(state, { kind: 'choose', phase: 'mix' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.message).toContain('末轮没有 MixColumns')
      expect(bad.state.index).toBe(state.index)
    }

    const good = a6Cipher.step(state, { kind: 'choose', phase: 'ark' })
    expect(good.ok).toBe(true)
    if (good.ok) expect(good.state.index).toBe(state.index + 1)
  })

  it('ShiftRows 的位移量必须等于行号', () => {
    let state = fresh()
    while (A6_SCHEDULE[state.index]?.phase !== 'shift') {
      const next = a6Cipher.expected(state)
      if (!next) throw new Error('没走到 shift')
      const result = a6Cipher.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    const bad = a6Cipher.step(state, { kind: 'shift', offsets: [0, 1, 2, 0] })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep.kind).toBe('wrong-value')
  })

  it('每层的抽查格子覆盖到不同的位置', () => {
    expect(new Set([...SPOT.ark, ...SPOT.sub, ...SPOT.mix]).size).toBeGreaterThanOrEqual(8)
    // MixColumns 的 4 格分别落在 4 个不同的列
    expect(SPOT.mix.map((cell) => Math.floor(cell / 4))).toEqual([0, 1, 2, 3])
  })
})
