import { describe, expect, it } from 'vitest'
import {
  s3Convolution,
  s3ExpectedOutput,
  s3OutputCount,
  s3Taps,
} from '../src/chapters/signal/s3-convolution'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { convolve, correlate } from '../src/domains/dsp'

const SEED = 's3-test'

/** 翻转 h 必须由玩家写出倒过来的序列 */
function flip(state: ReturnType<typeof s3Convolution.init>) {
  return s3Convolution.step(state, { kind: 'toggleFlip', values: [...state.h].reverse() })
}

describe('S3 · 卷积与相关', () => {
  it('自动通关：卷积全输出 + 相关全输出 + 逆回放实验', () => {
    const run = runToEnd(s3Convolution, s3Convolution.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    expect(end.convOutputs).toEqual(convolve(end.x, end.h))
    expect(end.corrOutputs).toEqual(correlate(end.x, end.h))
    expect(end.revProbe?.verdict).toBe('yes')
    expect(end.revProbe?.residual).toContain('重建输入')
    expect(end.finished).toBe(true)
  })

  it('没有翻转 h 就滑，会被告知"你算的是相关"', () => {
    const state = s3Convolution.init(SEED, ASSIST_GUIDED)
    const wrong = s3Convolution.step(state, { kind: 'tap', k: 0 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('没有翻转')
    expect(wrong.misstep.message).toContain('相关')
  })

  it('翻转 h 要自己写出倒序，不写或写错都被拒', () => {
    const state = s3Convolution.init(SEED, ASSIST_GUIDED)
    const missing = s3Convolution.step(state, { kind: 'toggleFlip' })
    expect(missing.ok).toBe(false)
    const wrong = s3Convolution.step(state, { kind: 'toggleFlip', values: [...state.h] })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.state.flipped).toBe(false)
    const right = flip(state)
    expect(right.ok).toBe(true)
    if (right.ok) expect(right.state.flipped).toBe(true)
  })

  it('漏抽头时不许写输出', () => {
    const start = s3Convolution.init(SEED, ASSIST_GUIDED)
    const flipped = flip(start)
    if (!flipped.ok) throw new Error('flip')
    const firstTap = s3Convolution.step(flipped.state, { kind: 'tap', k: 0 })
    if (!firstTap.ok) throw new Error('tap')
    const wrong = s3Convolution.step(firstTap.state, { kind: 'commit', value: 0 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('不能漏项')
  })

  it('输出写错时报出完整的乘加式子', () => {
    const start = s3Convolution.init(SEED, ASSIST_GUIDED)
    const flipped = flip(start)
    if (!flipped.ok) throw new Error('flip')
    let current = flipped
    for (const k of [0, 1]) {
      const tapped = s3Convolution.step(current.state, { kind: 'tap', k })
      if (!tapped.ok) throw new Error('tap')
      current = tapped
    }
    const wrong = s3Convolution.step(current.state, { kind: 'commit', value: 999 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('×')
    expect(wrong.misstep.message).toContain('999')
  })

  it('窗口与延迟线一致', () => {
    const start = s3Convolution.init(SEED, ASSIST_GUIDED)
    const flipped = flip(start)
    if (!flipped.ok) throw new Error('flip')
    const taps = s3Taps(flipped.state)
    expect(taps).toHaveLength(flipped.state.h.length)
    expect(s3ExpectedOutput(flipped.state)).toBe(convolve(flipped.state.x, flipped.state.h)[0])
    expect(s3OutputCount(flipped.state)).toBe(flipped.state.x.length + flipped.state.h.length - 1)
  })

  it('同 seed 同状态', () => {
    expect(s3Convolution.init('x', ASSIST_GUIDED)).toEqual(s3Convolution.init('x', ASSIST_GUIDED))
  })
})
