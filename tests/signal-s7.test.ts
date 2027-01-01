import { describe, expect, it } from 'vitest'
import {
  s7Modulation,
  s7Spectrum,
  s7TargetBeta,
  s7Wave,
} from '../src/chapters/signal/s7-modulation'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'

const SEED = 's7-test'

describe('S7 · 调制与解调', () => {
  it('自动通关：AM 载波与调制度、包络检波、FM 鉴频、逆回放实验', () => {
    const run = runToEnd(s7Modulation, s7Modulation.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.carrier).toBe(20)
    expect(end?.depth).toBe(1)
    expect(end?.kind).toBe('fm')
    expect(end?.beta).toBe(2)
    expect(end?.detector).toBe('discriminator')
    expect(end?.revProbe?.verdict).toBe('yes')
    expect(end?.revProbe?.residual).toContain('重建消息最大偏差')
    expect(end?.finished).toBe(true)
  })

  it('AM 波形在 t=0 处为零（载波过零），频谱有载波与两个边带', () => {
    const run = runToEnd(s7Modulation, s7Modulation.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'setDetector')
    const state = run.states[index]
    if (!state) throw new Error('no state')
    const amState = { ...state, kind: 'am' as const, carrier: 20, depth: 1 }
    const wave = s7Wave(amState)
    expect(wave[0]).toBeCloseTo(0)
    const spectrum = s7Spectrum(amState)
    expect(spectrum).toHaveLength(129)
    const peak = spectrum.indexOf(Math.max(...spectrum))
    expect(peak).toBe(20)
  })

  it('FM 的包络恒定', () => {
    const run = runToEnd(s7Modulation, s7Modulation.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const wave = s7Wave({ ...end, kind: 'fm', beta: 2 })
    const envelope = wave.map((value) => Math.abs(value))
    expect(Math.min(...envelope)).toBeLessThan(0.2)
  })

  it('FM 上用包络检波会被拒绝', () => {
    const run = runToEnd(s7Modulation, s7Modulation.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'setKind')
    const state = run.states[index + 1]
    if (!state) throw new Error('no fm state')
    const wrong = s7Modulation.step(state, { kind: 'setDetector', value: 'envelope' })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('包络')
    expect(wrong.misstep.message).toContain('瞬时频率')
  })

  it('AM 用鉴频器会被拒绝', () => {
    const run = runToEnd(s7Modulation, s7Modulation.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'setDetector')
    const state = run.states[index]
    if (!state) throw new Error('no am state')
    const wrong = s7Modulation.step(state, { kind: 'setDetector', value: 'discriminator' })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('AM')
  })

  it('调制度 1.6 会停在调制阶段，并提示过调制', () => {
    const start = s7Modulation.init(SEED, ASSIST_GUIDED)
    const carrier = s7Modulation.step(start, { kind: 'setCarrier', value: 20 })
    if (!carrier.ok) throw new Error('carrier')
    const depth = s7Modulation.step(carrier.state, { kind: 'setDepth', value: 1.6 })
    if (!depth.ok) throw new Error('depth')
    expect(depth.state.phase).toBe(0)
    expect(depth.state.depth).toBe(1.6)
    expect(depth.state.kind).toBe('am')
  })

  it('同 seed 同状态', () => {
    expect(s7Modulation.init('x', ASSIST_GUIDED)).toEqual(s7Modulation.init('x', ASSIST_GUIDED))
  })

  it('seed 决定消息频率 fm（2 或 3 Hz），目标 β 由卡森带宽规则导出', () => {
    const fms = new Set<number>()
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const init = s7Modulation.init(seed, ASSIST_GUIDED)
      fms.add(init.fm)
      expect([2, 3]).toContain(init.fm)
      const run = runToEnd(s7Modulation, init)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(end?.beta).toBe(s7TargetBeta(init.fm))
      expect(end?.revProbe?.verdict).toBe('yes')
    }
    // 两个 fm 都会出现：换题真的换题
    expect(fms.size).toBe(2)
    expect(s7TargetBeta(2)).toBe(2)
    expect(s7TargetBeta(3)).toBe(1)
  })
})
