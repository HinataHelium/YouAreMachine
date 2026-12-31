import { describe, expect, it } from 'vitest'
import { S6_FS, S6_N, S6_STAGES, s6Cepstrum, s6Data } from '../src/chapters/signal/s6-cepstrum'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { cepstrumPeak, convolve, realCepstrum } from '../src/domains/dsp'

const SEED = 's6-test'

describe('S6 · 倒谱', () => {
  it('自动通关：接链、找峰、算基频、逆回放实验', () => {
    const run = runToEnd(s6Cepstrum, s6Cepstrum.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.chain).toEqual(S6_STAGES.map((stage) => stage.correct))
    expect(end?.peakIndex).toBe(end?.period)
    expect(end?.f0).toBe(S6_FS / (end?.period as number))
    expect(end?.revProbe?.verdict).toBe('partial')
    expect(end?.revProbe?.residual).toContain('周期读回')
    expect(end?.finished).toBe(true)
  })

  it('倒谱峰与 domain 的 realCepstrum / cepstrumPeak 一致', () => {
    const run = runToEnd(s6Cepstrum, s6Cepstrum.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const data = s6Data(end)
    expect(data.cepstrum).toHaveLength(S6_N)
    expect(cepstrumPeak(data.signal)).toBe(end.period)
    expect(data.peak).toBe(end.period)
    expect(realCepstrum(data.signal)).toHaveLength(S6_N)
  })

  it('信号确实是脉冲串与声道的卷积', () => {
    const run = runToEnd(s6Cepstrum, s6Cepstrum.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const data = s6Data(end)
    const direct = convolve(
      Array.from({ length: S6_N }, (_, index) => (index % end.period === 0 ? 1 : 0)),
      (() => {
        const h = new Array<number>(end.echo + 1).fill(0)
        h[0] = 1
        h[1] = 0.5
        h[2] = 0.25
        h[end.echo] = 0.6
        return h
      })(),
    ).slice(0, S6_N)
    expect(data.signal).toEqual(direct)
  })

  it('对实部取 log 会被拒绝', () => {
    const state = s6Cepstrum.init(SEED, ASSIST_GUIDED)
    const first = s6Cepstrum.step(state, { kind: 'chainStep', choice: 'fft' })
    if (!first.ok) throw new Error('fft')
    const wrong = s6Cepstrum.step(first.state, { kind: 'chainStep', choice: 'real' })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('幅度谱')
    expect(wrong.misstep.message).toContain('相位')
  })

  it('把回声延迟当成基频会被指出来', () => {
    const run = runToEnd(s6Cepstrum, s6Cepstrum.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'pickPeak')
    const state = run.states[index]
    if (!state) throw new Error('no peak state')
    const wrong = s6Cepstrum.step(state, { kind: 'pickPeak', index: state.echo })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('回声')
  })

  it('基频算错时报出 fs / 周期', () => {
    const run = runToEnd(s6Cepstrum, s6Cepstrum.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'submitF0')
    const state = run.states[index]
    if (!state) throw new Error('no f0 state')
    const wrong = s6Cepstrum.step(state, { kind: 'submitF0', value: 1234 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('fs / 周期')
  })

  it('同 seed 同状态', () => {
    expect(s6Cepstrum.init('x', ASSIST_GUIDED)).toEqual(s6Cepstrum.init('x', ASSIST_GUIDED))
  })
})
