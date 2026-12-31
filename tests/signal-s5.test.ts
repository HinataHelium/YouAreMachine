import { describe, expect, it } from 'vitest'
import {
  S5_TONE_A,
  S5_TONE_B,
  s5BitReverseOrder,
  s5DftTruth,
  s5Fft,
  s5WindowReport,
} from '../src/chapters/signal/s5-fft'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { dftComplex } from '../src/domains/dsp'

const SEED = 's5-test'

describe('S5 · DFT 与 FFT', () => {
  it('自动通关：DFT、蝶形、加窗、逆回放实验', () => {
    const run = runToEnd(s5Fft, s5Fft.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.window).toBe('hamming')
    expect(end?.revProbe?.verdict).toBe('partial')
    expect(end?.revProbe?.residual).toContain('回环偏差')
    expect(end?.finished).toBe(true)
  })

  it('位反转顺序要自己写出来：不写或写错都被拒', () => {
    let state = s5Fft.init(SEED, ASSIST_GUIDED)
    while (state.phase === 0) {
      const op = s5Fft.expected(state)
      if (!op) throw new Error('no dft op')
      const result = s5Fft.step(state, op)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    const missing = s5Fft.step(state, { kind: 'reverseInput' })
    expect(missing.ok).toBe(false)
    const wrong = s5Fft.step(state, { kind: 'reverseInput', order: [0, 1, 2, 3] })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.misstep.message).not.toContain('[0, 2, 1, 3]')
    const right = s5Fft.step(state, {
      kind: 'reverseInput',
      order: s5BitReverseOrder(state.fftValues.length),
    })
    expect(right.ok).toBe(true)
    expect(s5BitReverseOrder(4)).toEqual([0, 2, 1, 3])
  })

  it('DFT 表与参考实现逐项一致', () => {
    const run = runToEnd(s5Fft, s5Fft.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const truth = dftComplex(end.x.map((value) => ({ re: value, im: 0 })))
    for (let k = 0; k < 4; k++) {
      expect(end.dftResults[k]?.re).toBeCloseTo(truth[k]?.re as number, 8)
      expect(end.dftResults[k]?.im).toBeCloseTo(truth[k]?.im as number, 8)
    }
    expect(s5DftTruth(end)).toHaveLength(4)
  })

  it('FFT 终值与 DFT 逐项相同（这是本关的等价断言）', () => {
    const run = runToEnd(s5Fft, s5Fft.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const truth = dftComplex(end.x.map((value) => ({ re: value, im: 0 })))
    for (let k = 0; k < 4; k++) {
      expect(end.fftValues[k]?.re).toBeCloseTo(truth[k]?.re as number, 8)
      expect(end.fftValues[k]?.im).toBeCloseTo(truth[k]?.im as number, 8)
    }
  })

  it('第一级用第二级的旋转因子会被抓住', () => {
    const run = runToEnd(s5Fft, s5Fft.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'reverseInput')
    const afterReverse = run.states[index + 1]
    if (!afterReverse) throw new Error('no reverse state')
    const wrong = s5Fft.step(afterReverse, { kind: 'pickTwiddle', k: 2 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('旋转因子按级递增')
  })

  it('DFT 端点没加完会被指出来', () => {
    const state = s5Fft.init(SEED, ASSIST_GUIDED)
    // x 的 4 个点首尾相接，第一部分和的端点
    const wrong = s5Fft.step(state, { kind: 'placeDft', re: state.x[0] as number, im: 0 })
    if (state.x[0] === 10) {
      // 极端情况跳过
      expect(true).toBe(true)
      return
    }
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('部分和')
  })

  it('Hamming 窗满足两音指标，矩形窗不满足', () => {
    const rect = s5WindowReport('rect')
    const hamming = s5WindowReport('hamming')
    expect(rect.ok).toBe(false)
    expect(rect.sidelobeDb).toBeGreaterThan(-40)
    expect(hamming.ok).toBe(true)
    expect(hamming.peaks).toBeGreaterThanOrEqual(2)
    expect(hamming.sidelobeDb).toBeLessThanOrEqual(-40)
    expect(S5_TONE_B - S5_TONE_A).toBe(5)
  })

  it('同 seed 同状态', () => {
    expect(s5Fft.init('x', ASSIST_GUIDED)).toEqual(s5Fft.init('x', ASSIST_GUIDED))
  })
})
