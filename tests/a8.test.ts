import { describe, expect, it } from 'vitest'
import {
  A8_SCHEDULE,
  type A8BlockStep,
  type A8State,
  a8Modes,
  buildImage,
  ctrKeystream,
  distinctBlocks,
  duplicateFlags,
  encryptCbc,
  encryptCtr,
  encryptEcb,
  expectedValues,
  MANUAL_BLOCKS,
  QUESTIONS,
  sliceBlock,
  TOTAL_BLOCKS,
  xorBytes,
} from '../src/chapters/a8-modes'
import { toHex } from '../src/core/hex'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { encryptBlock } from '../src/domains/aes'

const SEED = 'modes'

function init(): A8State {
  return a8Modes.init(SEED, ASSIST_GUIDED)
}

describe('A8 · 分组模式', () => {
  it('seed 决定题目，图是 16 个块', () => {
    expect(a8Modes.init(SEED, ASSIST_GUIDED)).toEqual(init())
    expect(init().image).toHaveLength(256)
    expect(init().key).toHaveLength(16)
    expect(TOTAL_BLOCKS).toBe(16)
  })

  it('手动接的块里，第 0 块和第 1 块明文完全相同', () => {
    const state = init()
    expect(sliceBlock(state.image, 0)).toEqual(sliceBlock(state.image, 1))
    expect(MANUAL_BLOCKS).toEqual([0, 1, 5])
  })

  it('ECB：相同的明文块得到相同的密文块', () => {
    const state = init()
    const cipher = encryptEcb(state.image, state.key)
    expect(sliceBlock(cipher, 0)).toEqual(sliceBlock(cipher, 1))
    expect(distinctBlocks(cipher)).toBeLessThan(TOTAL_BLOCKS)
    expect(duplicateFlags(cipher)).toEqual(duplicateFlags(state.image))
  })

  it('ECB 用的是真 AES', () => {
    const state = init()
    const cipher = encryptEcb(state.image, state.key)
    expect(sliceBlock(cipher, 0)).toEqual(
      Array.from(
        encryptBlock(Uint8Array.from(sliceBlock(state.image, 0)), Uint8Array.from(state.key)),
      ),
    )
  })

  it('CBC：把重复彻底打散，16 块全不同', () => {
    const state = init()
    const cipher = encryptCbc(state.image, state.key, state.iv)
    expect(distinctBlocks(cipher)).toBe(TOTAL_BLOCKS)
    expect(sliceBlock(cipher, 0)).not.toEqual(sliceBlock(cipher, 1))
  })

  it('CBC 第 0 块的输入是「明文 ⊕ IV」', () => {
    const state = init()
    const step = A8_SCHEDULE.find(
      (entry): entry is A8BlockStep =>
        entry.kind === 'block' && entry.mode === 'cbc' && entry.block === 0,
    )
    if (!step) throw new Error('找不到 CBC 第 0 块')
    const expected = expectedValues(state, step)
    const manual = [0, 1, 2, 3].map(
      (at) => (sliceBlock(state.image, 0)[at] as number) ^ (state.iv[at] as number),
    )
    expect(expected).toEqual(manual)
  })

  it('CTR：密钥流来自 E(nonce‖计数)，密文 = 明文 ⊕ 密钥流', () => {
    const state = init()
    const cipher = encryptCtr(state.image, state.key, state.nonce)
    expect(distinctBlocks(cipher)).toBe(TOTAL_BLOCKS)

    const keystream = ctrKeystream(state.key, state.nonce, 0)
    const manual = [0, 1, 2, 3].map(
      (at) => (sliceBlock(state.image, 0)[at] as number) ^ (keystream[at] as number),
    )

    const step = A8_SCHEDULE.find(
      (entry): entry is A8BlockStep =>
        entry.kind === 'block' && entry.mode === 'ctr' && entry.block === 0,
    )
    if (!step) throw new Error('找不到 CTR 第 0 块')
    expect(expectedValues(state, step)).toEqual(manual)
    expect(sliceBlock(cipher, 0).slice(0, 4)).toEqual(manual)
  })

  it('行程表 16 步：每模式 3 块 + 补齐 + 一问，最后再补一问', () => {
    expect(A8_SCHEDULE).toHaveLength(3 * (MANUAL_BLOCKS.length + 2) + 1)
    expect(QUESTIONS).toHaveLength(4)
    expect(A8_SCHEDULE.at(-1)?.kind).toBe('question')
  })

  it('自动通关，16 步', () => {
    const run = runToEnd(a8Modes, init())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(16)
  })

  it('接错了被拒绝，进度不前进', () => {
    let state = init()

    // 一路推进到 CBC 的第 0 块（中间要穿过 ECB 的三块和一次补齐）
    for (let guard = 0; guard < 12; guard++) {
      const step = A8_SCHEDULE[state.index]
      if (step?.kind === 'block' && step.mode === 'cbc') break
      const next = a8Modes.expected(state)
      if (!next) break
      const result = a8Modes.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }

    const step = A8_SCHEDULE[state.index]
    expect(step).toMatchObject({ kind: 'block', mode: 'cbc', block: 0 })

    const bad = a8Modes.step(state, { kind: 'block', values: [0, 0, 0, 0] })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.kind).toBe('wrong-value')
      expect(bad.state.index).toBe(state.index)
      expect(bad.state.mistakes).toBe(1)
    }
  })

  it('问答答错被拒绝', () => {
    let state = init()
    for (let guard = 0; guard < 32; guard++) {
      if (A8_SCHEDULE[state.index]?.kind === 'question') break
      const next = a8Modes.expected(state)
      if (!next) break
      const result = a8Modes.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }

    const first = QUESTIONS[0]
    if (!first) throw new Error('没有题目')
    const wrong = (first.answer + 1) % first.options.length
    const bad = a8Modes.step(state, { kind: 'question', choice: wrong })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.state.mistakes).toBe(1)
  })

  it('nonce 重用：C1 ⊕ C2 = P1 ⊕ P2', () => {
    const state = init()
    const other = [...state.image.slice(16), ...state.image.slice(0, 16)]

    const first = encryptCtr(state.image, state.key, state.nonce)
    const second = encryptCtr(other, state.key, state.nonce)
    expect(xorBytes(first, second)).toEqual(xorBytes(state.image, other))
  })

  it('图像本身有重复块，顶上两行是纯背景', () => {
    expect(distinctBlocks(buildImage(SEED))).toBeLessThan(TOTAL_BLOCKS)
    expect(toHex(buildImage(SEED).slice(0, 4))).toBe('22222222')
  })
})
