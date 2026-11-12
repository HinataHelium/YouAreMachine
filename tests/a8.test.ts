import { describe, expect, it } from 'vitest'
import {
  a8Modes,
  buildImage,
  ctrKeystream,
  distinctBlocks,
  duplicateFlags,
  EXPERIMENTS,
  encryptCbc,
  encryptCtr,
  encryptEcb,
  sliceBlock,
  TOTAL_BLOCKS,
  xorBytes,
} from '../src/chapters/a8-modes'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { encryptBlock } from '../src/domains/aes'

const SEED = 'modes'

function init() {
  return a8Modes.init(SEED, ASSIST_GUIDED)
}

describe('A8 · 分组模式', () => {
  it('seed 决定题目，图像是 16 个块', () => {
    const state = init()
    expect(a8Modes.init(SEED, ASSIST_GUIDED)).toEqual(state)
    expect(state.image).toHaveLength(256)
    expect(state.key).toHaveLength(16)
    expect(TOTAL_BLOCKS).toBe(16)
  })

  it('明文图本身就有重复块（背景行 + 对称的圆）', () => {
    const image = buildImage(SEED)
    expect(distinctBlocks(image)).toBeLessThan(TOTAL_BLOCKS)
  })

  it('ECB 用的是真 AES：第 0 块等于 encryptBlock', () => {
    const state = init()
    const cipher = encryptEcb(state.image, state.key)
    const expected = Array.from(
      encryptBlock(Uint8Array.from(sliceBlock(state.image, 0)), Uint8Array.from(state.key)),
    )
    expect(sliceBlock(cipher, 0)).toEqual(expected)
  })

  it('ECB 保留重复：密文块数少于 16', () => {
    const state = init()
    const cipher = encryptEcb(state.image, state.key)
    expect(distinctBlocks(cipher)).toBeLessThan(TOTAL_BLOCKS)
    // 重复的位置与明文一致
    expect(duplicateFlags(cipher)).toEqual(duplicateFlags(state.image))
  })

  it('CBC 打散重复：16 个块互不相同', () => {
    const state = init()
    const cipher = encryptCbc(state.image, state.key, state.iv)
    expect(distinctBlocks(cipher)).toBe(TOTAL_BLOCKS)
  })

  it('CBC 的每一块都依赖前一块：改 IV 会改变整条密文', () => {
    const state = init()
    const a = encryptCbc(state.image, state.key, state.iv)
    const flippedIv = [...state.iv]
    flippedIv[0] = (flippedIv[0] as number) ^ 0x01
    const b = encryptCbc(state.image, state.key, flippedIv)
    expect(a[0]).not.toBe(b[0])
    // 16 块全变
    for (let index = 0; index < TOTAL_BLOCKS; index++) {
      expect(sliceBlock(a, index)).not.toEqual(sliceBlock(b, index))
    }
  })

  it('CTR 逐块异或密钥流，16 块互不相同', () => {
    const state = init()
    const cipher = encryptCtr(state.image, state.key, state.nonce)
    expect(distinctBlocks(cipher)).toBe(TOTAL_BLOCKS)

    // 第一块 = 明文 ⊕ keystream
    const keystream = ctrKeystream(state.key, state.nonce, 0)
    const expected = sliceBlock(state.image, 0).map((byte, i) => byte ^ (keystream[i] as number))
    expect(sliceBlock(cipher, 0)).toEqual(expected)
  })

  it('CTR 没有扩散：改动明文一个比特只影响一个密文块', () => {
    const state = init()
    const flipped = [...state.image]
    flipped[0] = (flipped[0] as number) ^ 0x01

    const a = encryptCtr(state.image, state.key, state.nonce)
    const b = encryptCtr(flipped, state.key, state.nonce)

    let changed = 0
    for (let index = 0; index < TOTAL_BLOCKS; index++) {
      if (sliceBlock(a, index).join(',') !== sliceBlock(b, index).join(',')) changed++
    }
    expect(changed).toBe(1)
  })

  it('nonce 重用：C1 ⊕ C2 = P1 ⊕ P2', () => {
    const state = init()
    const first = encryptCtr(state.image, state.key, state.nonce)
    const second = encryptCtr(state.imageShifted, state.key, state.nonce)

    const cipherXor = xorBytes(first, second)
    const plainXor = xorBytes(state.image, state.imageShifted)
    expect(cipherXor).toEqual(plainXor)
  })

  it('四个实验，八个操作', () => {
    expect(EXPERIMENTS).toHaveLength(4)
    const run = runToEnd(a8Modes, init())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(8)
  })

  it('预测错了被拒绝，进度不前进', () => {
    const state = init()
    const first = EXPERIMENTS[0]
    if (!first) throw new Error('没有实验')
    const wrong = (first.answer + 1) % first.options.length
    const result = a8Modes.step(state, { kind: 'answer', choice: wrong })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-value')
      expect(result.state.index).toBe(0)
      expect(result.state.answered).toBe(false)
      expect(result.state.mistakes).toBe(1)
    }
  })

  it('答对之后才能进入下一步', () => {
    const state = init()
    const first = EXPERIMENTS[0]
    if (!first) throw new Error('没有实验')

    const wrongStep = a8Modes.step(state, { kind: 'next' })
    expect(wrongStep.ok).toBe(false)

    const answered = a8Modes.step(state, { kind: 'answer', choice: first.answer })
    expect(answered.ok).toBe(true)
    if (!answered.ok) return

    const next = a8Modes.step(answered.state, { kind: 'next' })
    expect(next.ok).toBe(true)
    if (next.ok) expect(next.state.index).toBe(1)
  })
})
