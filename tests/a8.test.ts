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
  expectedDiffAt,
  expectedValues,
  MANUAL_BLOCKS,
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

describe('A8 · 分组模式执行台', () => {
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

  it('行程表 44 步：12 接块/补齐 + 16 逐字节异或 + 16 逐块定位，没有选择题', () => {
    expect(A8_SCHEDULE).toHaveLength(12 + 16 + 16)
    expect(A8_SCHEDULE.filter((step) => step.kind === 'xor')).toHaveLength(16)
    expect(A8_SCHEDULE.filter((step) => step.kind === 'diff')).toHaveLength(16)
  })

  it('自动通关，44 步', () => {
    const run = runToEnd(a8Modes, init())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(44)
  })

  it('终局账本：C1 ⊕ C2 = P1 ⊕ P2，且只有第 0 块密文变化', () => {
    const run = runToEnd(a8Modes, init())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    expect(final.xorResult).toEqual(xorBytes(final.c1, final.c2).slice(0, 16))
    expect(final.xorResult).toEqual(xorBytes(final.image, final.otherImage).slice(0, 16))
    expect(final.diffIndices).toHaveLength(16)
    expect(
      final.diffIndices.map((at, block) => (at >= 0 ? block : -1)).filter((b) => b >= 0),
    ).toEqual([0])
    expect(final.diffIndices[0]).toBe(0)
  })

  it('接错了被拒绝，进度不前进', () => {
    let state = init()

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

  it('逐字节异或填错被拒绝', () => {
    let state = init()
    for (let guard = 0; guard < 32; guard++) {
      if (A8_SCHEDULE[state.index]?.kind === 'xor') break
      const next = a8Modes.expected(state)
      if (!next) break
      const result = a8Modes.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    const expected = a8Modes.expected(state)
    if (expected?.kind !== 'xor') throw new Error('应该是异或阶段')
    const bad = a8Modes.step(state, { kind: 'xor', value: (expected.value + 1) & 0xff })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.state.mistakes).toBe(1)
  })

  it('逐块差异定位填错被拒绝，且非第 0 块确实没有差异', () => {
    const state = init()
    expect(expectedDiffAt(state, 0)).toBe(0)
    for (let block = 1; block < TOTAL_BLOCKS; block++) {
      expect(expectedDiffAt(state, block)).toBe(-1)
    }
    let cursor = state
    while (A8_SCHEDULE[cursor.index]?.kind !== 'diff') {
      const next = a8Modes.expected(cursor)
      if (!next) throw new Error('没走到 diff 阶段')
      const result = a8Modes.step(cursor, next)
      if (!result.ok) throw new Error(result.misstep.message)
      cursor = result.state
    }
    const bad = a8Modes.step(cursor, { kind: 'diff', byte: -1 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.state.mistakes).toBe(1)
  })

  it('nonce 重用：C1 ⊕ C2 = P1 ⊕ P2（域函数对照）', () => {
    const state = init()
    const first = encryptCtr(state.image, state.key, state.nonce)
    const second = encryptCtr(state.otherImage, state.key, state.nonce)
    expect(xorBytes(first, second)).toEqual(xorBytes(state.image, state.otherImage))
  })

  it('图像本身有重复块，顶上两行是纯背景', () => {
    expect(distinctBlocks(buildImage(SEED))).toBeLessThan(TOTAL_BLOCKS)
    expect(toHex(buildImage(SEED).slice(0, 4))).toBe('22222222')
  })
})
