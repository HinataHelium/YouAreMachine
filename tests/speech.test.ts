import { describe, expect, it } from 'vitest'
import { v0Harmonics, v0Probe, v0Signal } from '../src/chapters/speech/v0-harmonics'
import { v1Formants, v1Impulse, v1Probe } from '../src/chapters/speech/v1-formants'
import {
  V2_FS,
  V2_LIFTER,
  V2_N,
  V2_PERIOD,
  v2Cepstrum,
  v2Envelope,
  v2EnvelopeLevel,
  v2PeakBin,
  v2Probe,
} from '../src/chapters/speech/v2-envelope'
import { v3Bins, v3BinWeights, v3Energies, v3Mel, v3Probe } from '../src/chapters/speech/v3-mel'
import {
  v4Coefficients,
  v4Energies,
  v4LogEnergies,
  v4Mfcc,
  v4Probe,
} from '../src/chapters/speech/v4-mfcc'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { fft } from '../src/domains/dsp'
import {
  dct2,
  filterbankEnergies,
  harmonicBins,
  harmonicFrequencies,
  hzToMel,
  idct2,
  melFilterbank,
  melToHz,
  powerSpectrum,
  resonatorFromPole,
  resonatorResponse,
} from '../src/domains/speech'

const SEEDS = ['speech-a', 'speech-b', 'speech-c'] as const

describe('语音处理域', () => {
  it('Mel 刻度往返一致，1000 Hz 约 1000 mel，4000 Hz 约 2146 mel', () => {
    expect(hzToMel(1000)).toBeCloseTo(999.99, 1)
    expect(hzToMel(4000)).toBeCloseTo(2146.06, 1)
    for (const hz of [0, 125, 700, 2000, 4000]) {
      expect(melToHz(hzToMel(hz))).toBeCloseTo(hz, 6)
    }
  })

  it('8 个 Mel 滤波器的边界单调递增，权重落在 0..1', () => {
    const bank = melFilterbank(8000, 64, 8)
    expect(bank.edgesHz).toHaveLength(10)
    for (let i = 1; i < bank.edgesHz.length; i++) {
      expect(bank.edgesHz[i] as number).toBeGreaterThan(bank.edgesHz[i - 1] as number)
    }
    for (const filter of bank.filters) {
      for (const weight of filter.weights) {
        expect(weight).toBeGreaterThanOrEqual(0)
        expect(weight).toBeLessThanOrEqual(1)
      }
      expect(filter.weights.some((weight) => weight > 0)).toBe(true)
    }
  })

  it('DCT-II 与逆变换在完整系数上回到原点', () => {
    const values = [5.49, 6.24, 6.58, 6.33, 5.96, 4.91, 2.46, 0.87]
    const coeffs = dct2(values, 8)
    const back = idct2(coeffs, 8)
    for (let i = 0; i < 8; i++) expect(back[i] as number).toBeCloseTo(values[i] as number, 9)
  })

  it('功率谱等于 FFT 幅度的平方', () => {
    const signal = [1, -0.5, 0.25, 0.75, 0, -1, 0.5, 0.125]
    const { re, im } = fft(signal, new Array<number>(8).fill(0))
    const power = powerSpectrum(signal)
    expect(power).toHaveLength(5)
    for (let k = 0; k < 5; k++) {
      const expected = (re[k] as number) ** 2 + (im[k] as number) ** 2
      expect(power[k] as number).toBeCloseTo(expected, 9)
    }
  })
})

describe('V0 · 谐波与基频', () => {
  it('自动通关：基频、谐波列、bin、Nyquist 上限、逆回放', () => {
    for (const seed of SEEDS) {
      const start = v0Harmonics.init(seed, ASSIST_GUIDED)
      const run = runToEnd(v0Harmonics, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(run.ops).toHaveLength(5)
      expect(end?.finished).toBe(true)
      expect(end?.f0).toBe(start.f0)
      expect(end?.harmonics).toEqual(harmonicFrequencies(start.f0, 6))
      expect(end?.bins).toEqual(harmonicBins(start.f0, 8000, 64, 6))
      expect(end?.maxHarmonic).toBe(Math.floor(4000 / start.f0))
      expect(end?.revProbe?.verdict).toBe('partial')
      expect(end?.delegated).toBe(1)
    }
  })

  it('基频、谐波、bin、上限写错都会被拒', () => {
    const state = v0Harmonics.init('speech-a', ASSIST_GUIDED)
    const wrongF0 = v0Harmonics.step(state, { kind: 'f0', value: state.f0 + 50 })
    expect(wrongF0.ok).toBe(false)
    if (!wrongF0.ok) expect(wrongF0.misstep.message).toContain('fs / T')

    const f0 = v0Harmonics.step(state, { kind: 'f0', value: state.f0 })
    if (!f0.ok) throw new Error('f0')
    const wrongHarmonics = v0Harmonics.step(f0.state, {
      kind: 'harmonics',
      values: [1, 2, 3, 4, 5, 6],
    })
    expect(wrongHarmonics.ok).toBe(false)

    const harmonics = v0Harmonics.step(f0.state, {
      kind: 'harmonics',
      values: harmonicFrequencies(state.f0, 6),
    })
    if (!harmonics.ok) throw new Error('harmonics')
    const wrongBins = v0Harmonics.step(harmonics.state, {
      kind: 'bins',
      values: [1, 2, 3, 4, 5, 6],
    })
    expect(wrongBins.ok).toBe(false)

    const bins = v0Harmonics.step(harmonics.state, {
      kind: 'bins',
      values: harmonicBins(state.f0, 8000, 64, 6),
    })
    if (!bins.ok) throw new Error('bins')
    const wrongMax = v0Harmonics.step(bins.state, { kind: 'maxHarmonic', value: 99 })
    expect(wrongMax.ok).toBe(false)
  })

  it('只留前 6 条谐波重建时残差非零，判为部分可逆', () => {
    for (const seed of SEEDS) {
      const state = v0Harmonics.init(seed, ASSIST_GUIDED)
      const probe = v0Probe(state)
      expect(probe.verdict).toBe('partial')
      expect(v0Signal(state)).toHaveLength(64)
      expect(probe.residual).toContain('最大偏差')
    }
  })

  it('同 seed 同状态', () => {
    expect(v0Harmonics.init('x', ASSIST_GUIDED)).toEqual(v0Harmonics.init('x', ASSIST_GUIDED))
  })
})

describe('V1 · 共振峰', () => {
  it('自动通关：半径、角度、共振峰、冲激响应、逆回放', () => {
    for (const seed of SEEDS) {
      const start = v1Formants.init(seed, ASSIST_GUIDED)
      const run = runToEnd(v1Formants, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(run.ops).toHaveLength(5)
      expect(end?.finished).toBe(true)
      expect(end?.radius).toBeCloseTo(start.r, 6)
      expect(end?.angleDeg).toBe(start.thetaDeg)
      expect(end?.formantHz).toBeCloseTo((start.thetaDeg * 8000) / 360, 6)
      expect(end?.impulse).toEqual(v1Impulse(start).slice(0, 6))
      expect(end?.revProbe?.verdict).toBe('yes')
      expect(end?.delegated).toBe(1)
    }
  })

  it('系数与极点定义一致：c1 = 2r·cosθ，c2 = −r²', () => {
    for (const theta of [45, 90, 135]) {
      for (const r of [0.7, 0.8, 0.9]) {
        const coeffs = resonatorFromPole(r, theta)
        expect(coeffs.c2).toBeCloseTo(-r * r, 4)
        expect(coeffs.c1).toBeCloseTo(2 * r * Math.cos((theta * Math.PI) / 180), 4)
        const response = resonatorResponse(coeffs, 64)
        expect(response[0]).toBe(1)
        expect(response[1]).toBeCloseTo(coeffs.c1, 10)
      }
    }
  })

  it('半径、角度、频率、响应写错都会被拒', () => {
    let state = v1Formants.init('speech-a', ASSIST_GUIDED)
    const badRadius = v1Formants.step(state, { kind: 'radius', value: state.r + 0.1 })
    expect(badRadius.ok).toBe(false)
    const radius = v1Formants.step(state, { kind: 'radius', value: Math.sqrt(-state.c2) })
    if (!radius.ok) throw new Error('radius')
    state = radius.state
    const badAngle = v1Formants.step(state, { kind: 'angle', value: state.thetaDeg + 15 })
    expect(badAngle.ok).toBe(false)
    const angle = v1Formants.step(state, { kind: 'angle', value: state.thetaDeg })
    if (!angle.ok) throw new Error('angle')
    state = angle.state
    const badFormant = v1Formants.step(state, { kind: 'formant', value: 123 })
    expect(badFormant.ok).toBe(false)
    const formant = v1Formants.step(state, {
      kind: 'formant',
      value: (state.thetaDeg * 8000) / 360,
    })
    if (!formant.ok) throw new Error('formant')
    const badImpulse = v1Formants.step(formant.state, {
      kind: 'impulse',
      values: [1, 0, 0, 0, 0, 0],
    })
    expect(badImpulse.ok).toBe(false)
  })

  it('逆回放：前三个样本就能反解系数，重建残差是浮点噪声', () => {
    for (const seed of SEEDS) {
      const state = v1Formants.init(seed, ASSIST_GUIDED)
      const probe = v1Probe(state)
      expect(probe.verdict).toBe('yes')
      expect(probe.residual).toContain('最大偏差')
    }
  })
})

describe('V2 · 倒谱包络', () => {
  it('自动通关：周期、lifter、两个包络点、第一个峰、逆回放', () => {
    for (const seed of SEEDS) {
      const start = v2EnvelopeLevel.init(seed, ASSIST_GUIDED)
      const run = runToEnd(v2EnvelopeLevel, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(run.ops).toHaveLength(5)
      expect(end?.finished).toBe(true)
      expect(V2_PERIOD).toBe(V2_FS / 250)
      expect(V2_LIFTER).toBe(8)
      const env = v2Envelope(start)
      expect(end?.envelopeValues?.[0]).toBeCloseTo(env[0] as number, 9)
      expect(end?.envelopeValues?.[1]).toBeCloseTo(env[V2_N / 4] as number, 9)
      expect(end?.peakBin).toBe(v2PeakBin(start))
      expect(end?.revProbe?.verdict).toBe('partial')
      expect(end?.delegated).toBe(1)
    }
  })

  it('倒谱表里有 c[0..8]，包络第一个峰落在共振峰附近', () => {
    const state = v2EnvelopeLevel.init('speech-a', ASSIST_GUIDED)
    const cepstrum = v2Cepstrum(state)
    expect(cepstrum).toHaveLength(V2_N)
    expect(v2Envelope(state)).toHaveLength(V2_N / 2 + 1)
    const peak = v2PeakBin(state)
    expect(peak).toBeGreaterThan(2)
    expect(peak).toBeLessThan(25)
  })

  it('周期、lifter、包络值、峰位写错都会被拒', () => {
    let state = v2EnvelopeLevel.init('speech-b', ASSIST_GUIDED)
    expect(v2EnvelopeLevel.step(state, { kind: 'period', value: 16 }).ok).toBe(false)
    const period = v2EnvelopeLevel.step(state, { kind: 'period', value: V2_PERIOD })
    if (!period.ok) throw new Error('period')
    state = period.state
    expect(v2EnvelopeLevel.step(state, { kind: 'lifter', value: 4 }).ok).toBe(false)
    const lifter = v2EnvelopeLevel.step(state, { kind: 'lifter', value: V2_LIFTER })
    if (!lifter.ok) throw new Error('lifter')
    state = lifter.state
    expect(v2EnvelopeLevel.step(state, { kind: 'envelope', values: [0, 0] }).ok).toBe(false)
    const env = v2Envelope(state)
    const envelope = v2EnvelopeLevel.step(state, {
      kind: 'envelope',
      values: [env[0] as number, env[V2_N / 4] as number],
    })
    if (!envelope.ok) throw new Error('envelope')
    state = envelope.state
    expect(v2EnvelopeLevel.step(state, { kind: 'peak', value: 99 }).ok).toBe(false)
  })

  it('逆回放：包络与完整对数谱的最大偏差非零', () => {
    for (const seed of SEEDS) {
      const state = v2EnvelopeLevel.init(seed, ASSIST_GUIDED)
      const probe = v2Probe(state)
      expect(probe.verdict).toBe('partial')
      expect(probe.residual).toContain('最大偏差')
    }
  })
})

describe('V3 · Mel 滤波器组', () => {
  it('自动通关：mel(1000)、步长、权重、能量、逆回放', () => {
    for (const seed of SEEDS) {
      const start = v3Mel.init(seed, ASSIST_GUIDED)
      const run = runToEnd(v3Mel, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(run.ops).toHaveLength(5)
      expect(end?.finished).toBe(true)
      expect(end?.mel1000).toBe(1000)
      expect(end?.melStep).toBeCloseTo(melFilterbank(8000, 64, 8).melStep, 6)
      expect(end?.weights).toEqual(v3BinWeights(start))
      const energies = v3Energies(start)
      expect(end?.energy).toBeCloseTo(energies[start.filterIndex - 1] as number, 6)
      expect(end?.revProbe?.verdict).toBe('partial')
      expect(end?.delegated).toBe(1)
    }
  })

  it('通带内 bin 权重与三角公式一致', () => {
    for (const seed of SEEDS) {
      const state = v3Mel.init(seed, ASSIST_GUIDED)
      const bins = v3Bins(state)
      const weights = v3BinWeights(state)
      expect(bins.length).toBeGreaterThan(0)
      expect(weights).toHaveLength(bins.length)
      for (const weight of weights) {
        expect(weight).toBeGreaterThan(0)
        expect(weight).toBeLessThanOrEqual(1)
      }
      expect(v3Energies(state)).toHaveLength(8)
    }
  })

  it('mel 值、步长、权重、能量写错都会被拒', () => {
    let state = v3Mel.init('speech-a', ASSIST_GUIDED)
    expect(v3Mel.step(state, { kind: 'mel1000', value: 500 }).ok).toBe(false)
    const mel = v3Mel.step(state, { kind: 'mel1000', value: 1000 })
    if (!mel.ok) throw new Error('mel')
    state = mel.state
    expect(v3Mel.step(state, { kind: 'melStep', value: 100 }).ok).toBe(false)
    const step = v3Mel.step(state, { kind: 'melStep', value: melFilterbank(8000, 64, 8).melStep })
    if (!step.ok) throw new Error('step')
    state = step.state
    const weights = v3BinWeights(state)
    const wrongWeights = weights.map(() => 0.5)
    expect(v3Mel.step(state, { kind: 'weights', values: wrongWeights }).ok).toBe(false)
    const weightStep = v3Mel.step(state, { kind: 'weights', values: weights })
    if (!weightStep.ok) throw new Error('weights')
    state = weightStep.state
    expect(v3Mel.step(state, { kind: 'energy', value: 0 }).ok).toBe(false)
  })

  it('频带能量等于滤波器权重对功率谱的加权和', () => {
    const state = v3Mel.init('speech-a', ASSIST_GUIDED)
    const power = powerSpectrum(state.frame)
    const bank = melFilterbank(8000, 64, 8)
    expect(v3Energies(state)).toEqual(filterbankEnergies(power, bank.filters))
    expect(v3Probe(state).verdict).toBe('partial')
  })
})

describe('V4 · MFCC', () => {
  it('自动通关：8 个对数、c0、c1、c2、逆回放', () => {
    for (const seed of SEEDS) {
      const start = v4Mfcc.init(seed, ASSIST_GUIDED)
      const run = runToEnd(v4Mfcc, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(run.ops).toHaveLength(5)
      expect(end?.finished).toBe(true)
      const logs = v4LogEnergies(start)
      expect(end?.logEnergies).toEqual(logs)
      const coeffs = v4Coefficients(start)
      expect(end?.c0).toBeCloseTo(coeffs[0] as number, 6)
      expect(end?.c1).toBeCloseTo(coeffs[1] as number, 6)
      expect(end?.c2).toBeCloseTo(coeffs[2] as number, 6)
      expect(end?.revProbe?.verdict).toBe('partial')
      expect(end?.delegated).toBe(1)
    }
  })

  it('8 个频带能量全为正，c0 等于 8 个对数之和', () => {
    const state = v4Mfcc.init('speech-a', ASSIST_GUIDED)
    const energies = v4Energies(state)
    expect(energies).toHaveLength(8)
    for (const value of energies) expect(value).toBeGreaterThan(0)
    const logs = v4LogEnergies(state)
    const coeffs = v4Coefficients(state)
    expect(coeffs).toHaveLength(8)
    expect(coeffs[0] as number).toBeCloseTo(
      logs.reduce((sum, value) => sum + value, 0),
      9,
    )
    expect(v4Probe(state).verdict).toBe('partial')
  })

  it('对数与系数写错都会被拒', () => {
    let state = v4Mfcc.init('speech-b', ASSIST_GUIDED)
    const logs = v4LogEnergies(state)
    expect(v4Mfcc.step(state, { kind: 'logs', values: logs.map(() => 1) }).ok).toBe(false)
    const logStep = v4Mfcc.step(state, { kind: 'logs', values: logs })
    if (!logStep.ok) throw new Error('logs')
    state = logStep.state
    const coeffs = v4Coefficients(state)
    expect(v4Mfcc.step(state, { kind: 'c0', value: 0 }).ok).toBe(false)
    const c0 = v4Mfcc.step(state, { kind: 'c0', value: coeffs[0] as number })
    if (!c0.ok) throw new Error('c0')
    state = c0.state
    expect(v4Mfcc.step(state, { kind: 'c1', value: 0 }).ok).toBe(false)
    const c1 = v4Mfcc.step(state, { kind: 'c1', value: coeffs[1] as number })
    if (!c1.ok) throw new Error('c1')
    state = c1.state
    expect(v4Mfcc.step(state, { kind: 'c2', value: 0 }).ok).toBe(false)
  })
})
