import { describe, expect, it } from 'vitest'
import { S1_SAMPLES, s1Apparent, s1Sampling, s1SignalAt } from '../src/chapters/signal/s1-sampling'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { aliasFrequency } from '../src/domains/dsp'

const SEED = 's1-test'

describe('S1 · 采样与混叠', () => {
  it('自动通关：采样、测频、抗混叠、复采、逆回放实验', () => {
    const run = runToEnd(s1Sampling, s1Sampling.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.fs).toBe(10)
    expect(end?.cutoff).toBe(4)
    expect(end?.samples).toHaveLength(S1_SAMPLES)
    expect(end?.guess).toBe(aliasFrequency(13, 10))
    expect(end?.revProbe?.verdict).toBe('no')
    expect(end?.revProbe?.residual).toContain('最大偏差')
    expect(end?.finished).toBe(true)
  })

  it('滤波前的采样点真的能被 3 Hz 精确穿过', () => {
    const run = runToEnd(s1Sampling, s1Sampling.init(SEED, ASSIST_GUIDED))
    // 找到进入诊断那一刻的状态
    const index = run.ops.findIndex((op) => op.kind === 'guess')
    const state = run.states[index]
    if (!state) throw new Error('no diagnose state')
    expect(state.samples).toHaveLength(10)
    expect(state.guess).toBeNull()
    // 3 Hz 的拟合残差接近 0；1 Hz 差很多
    expect(s1Apparent(state)).toBe(3)
  })

  it('滤波后的点等于干净的有用信号', () => {
    const run = runToEnd(s1Sampling, s1Sampling.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    for (const sample of end.samples) {
      const clean = 0.6 * Math.sin(2 * Math.PI * 3 * sample.t)
      expect(sample.value).toBeCloseTo(clean, 10)
    }
  })

  it('分离实验：单音与双音两套模型的残差都在噪声量级，量出"分不开"', () => {
    const run = runToEnd(s1Sampling, s1Sampling.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'demix')
    const state = run.states[index]
    if (!state) throw new Error('no demix state')
    const probed = s1Sampling.step(state, { kind: 'demix' })
    if (!probed.ok) throw new Error('demix failed')
    expect(probed.state.demixProbe?.verdict).toBe('no')
    expect(probed.state.demixProbe?.residual).toContain('单音残差')
    // 没测频率就想跑实验，会被拦住
    const tooEarly = s1Sampling.step({ ...state, guess: null }, { kind: 'demix' })
    expect(tooEarly.ok).toBe(false)
  })

  it('截止 2 Hz 会连有用信号一起滤掉', () => {
    const run = runToEnd(s1Sampling, s1Sampling.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'filter')
    const state = run.states[index]
    if (!state) throw new Error('no filter state')
    const wrong = s1Sampling.step(state, { kind: 'filter', cutoff: 2 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('有用信号')
  })

  it('分离实验要显式授权机器代做，并记进 delegated', () => {
    const run = runToEnd(s1Sampling, s1Sampling.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    // 分离实验 1 次 + 尾部逆回放 1 次
    expect(end?.delegated).toBe(2)
  })

  it('采样值必须手填：不填或填错都被拒，且报错不直接给出结果', () => {
    const state = s1Sampling.init(SEED, ASSIST_GUIDED)
    const missing = s1Sampling.step(state, { kind: 'tick' })
    expect(missing.ok).toBe(false)

    const exact = s1SignalAt(state, 0)
    const wrong = s1Sampling.step(state, { kind: 'tick', value: exact + 0.2 })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.samples).toHaveLength(0)
      expect(wrong.state.mistakes).toBe(1)
      expect(wrong.misstep.message).not.toContain(exact.toFixed(3))
    }

    const accepted = s1Sampling.step(state, {
      kind: 'tick',
      value: Math.round(exact * 1000) / 1000,
    })
    expect(accepted.ok).toBe(true)
    if (accepted.ok) {
      // 记录用的是精确值，不是玩家填的近似值
      expect(accepted.state.samples[0]?.value).toBe(exact)
    }
  })

  it('测频要自己填：填错被拒，且不把表观频率说出来', () => {
    let state = s1Sampling.init(SEED, ASSIST_GUIDED)
    for (let i = 0; i < S1_SAMPLES; i++) {
      const value = s1SignalAt(state, state.samples.length / state.fs)
      const next = s1Sampling.step(state, { kind: 'tick', value })
      if (!next.ok) throw new Error(next.misstep.message)
      state = next.state
    }
    const wrong = s1Sampling.step(state, { kind: 'guess', freq: 7 })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.guess).toBeNull()
      expect(wrong.misstep.message).not.toContain('3 Hz')
    }
    const right = s1Sampling.step(state, { kind: 'guess', freq: aliasFrequency(13, 10) })
    expect(right.ok).toBe(true)
  })

  it('低采样率时先要求把时钟提回 10 Hz', () => {
    let state = s1Sampling.init(SEED, ASSIST_GUIDED)
    const low = s1Sampling.step(state, { kind: 'setRate', fs: 4 })
    if (!low.ok) throw new Error('set rate')
    state = low.state
    for (let i = 0; i < S1_SAMPLES; i++) {
      const value = s1SignalAt(state, state.samples.length / state.fs)
      const next = s1Sampling.step(state, { kind: 'tick', value })
      if (!next.ok) throw new Error('tick')
      state = next.state
    }
    expect(state.phase).toBe(1)
    const guessed = s1Sampling.step(state, { kind: 'guess', freq: aliasFrequency(13, 4) })
    if (!guessed.ok) throw new Error('guess')
    const demixed = s1Sampling.step(guessed.state, { kind: 'demix' })
    if (!demixed.ok) throw new Error('demix')
    const blocked = s1Sampling.step(demixed.state, { kind: 'filter', cutoff: 4 })
    expect(blocked.ok).toBe(false)
    if (blocked.ok) throw new Error('should fail')
    expect(blocked.misstep.message).toContain('10 Hz')
  })
})
