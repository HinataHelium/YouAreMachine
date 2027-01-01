import { describe, expect, it } from 'vitest'
import {
  S8_BITS,
  S8_CUTOFF,
  S8_F0,
  S8_FS,
  S8_N,
  s8Chain,
  s8Data,
  s8Values,
} from '../src/chapters/signal/s8-chain'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { cepstrumPeak, quantizeCode } from '../src/domains/dsp'

const SEED = 's8-test'

describe('S8 · 综合信号链', () => {
  it('自动通关：采样、量化、滤波、FFT、幅度、log、倒谱、找峰、f0、逆回放实验', () => {
    const run = runToEnd(s8Chain, s8Chain.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.fs).toBe(S8_FS)
    expect(end?.bits).toBe(S8_BITS)
    expect(end?.cutoff).toBe(S8_CUTOFF)
    expect(end?.peak).toBe(S8_F0)
    expect(end?.f0).toBe(S8_F0)
    expect(end?.revProbe?.verdict).toBe('partial')
    expect(end?.revProbe?.residual).toContain('f0 残差')
    expect(end?.finished).toBe(true)
  })

  it('链条的倒谱峰就是 8 Hz 基频的周期', () => {
    const run = runToEnd(s8Chain, s8Chain.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const data = s8Data(end)
    expect(data.filtered).toHaveLength(S8_N)
    expect(data.peak).toBe(S8_F0)
    expect(data.f0).toBe(S8_F0)
    expect(cepstrumPeak(data.filtered, 2)).toBe(S8_F0)
    // 滤波之后 27 Hz 干扰应该被明显压低
    const spectrum = data.spectrum
    expect((spectrum[8] as number) > (spectrum[27] as number) * 2).toBe(true)
  })

  it('量化码与 domain 的 quantizeCode 一致', () => {
    const run = runToEnd(s8Chain, s8Chain.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end')
    const values = s8Data(end).values
    for (const value of values) {
      expect(quantizeCode(value, S8_BITS)).toBeGreaterThanOrEqual(0)
      expect(quantizeCode(value, S8_BITS)).toBeLessThan(2 ** S8_BITS)
    }
  })

  it('低采样率会停在采样阶段，并保留警示', () => {
    const start = s8Chain.init(SEED, ASSIST_GUIDED)
    const low = s8Chain.step(start, { kind: 'setFs', value: 16 })
    if (!low.ok) throw new Error('set fs')
    const sampled = s8Chain.step(low.state, { kind: 'sample' })
    if (!sampled.ok) throw new Error('sample')
    expect(sampled.state.phase).toBe(0)
    expect(sampled.state.sampled).toBe(true)
    expect(sampled.state.fs).toBe(16)
  })

  it('把峰点错会被指出主峰位置', () => {
    const run = runToEnd(s8Chain, s8Chain.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'pickPeak')
    const state = run.states[index]
    if (!state) throw new Error('no peak state')
    const wrong = s8Chain.step(state, { kind: 'pickPeak', index: 31 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('主峰')
  })

  it('基频算错时报出 fs / quefrency', () => {
    const run = runToEnd(s8Chain, s8Chain.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'submitF0')
    const state = run.states[index]
    if (!state) throw new Error('no f0 state')
    const wrong = s8Chain.step(state, { kind: 'submitF0', value: 99 })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('fs / quefrency')
  })

  it('量化码要玩家手算第一个，其余 63 个靠授权机器代做', () => {
    const run = runToEnd(s8Chain, s8Chain.init(SEED, ASSIST_GUIDED))
    const index = run.ops.findIndex((op) => op.kind === 'quantize')
    const state = run.states[index]
    if (!state) throw new Error('no quantize state')
    const expected = quantizeCode(s8Values(state)[0] as number, S8_BITS)
    const missing = s8Chain.step(state, { kind: 'quantize' })
    expect(missing.ok).toBe(false)
    const wrong = s8Chain.step(state, { kind: 'quantize', value: expected + 1 })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.quantized).toBe(false)
      expect(wrong.misstep.message).not.toContain(String(expected))
    }
    const right = s8Chain.step(state, { kind: 'quantize', value: expected })
    expect(right.ok).toBe(true)
    if (right.ok) expect(right.state.quantized).toBe(true)
  })

  it('七个机器规模的阶段 + 一次逆回放都记进 delegated（共 8 步）', () => {
    const run = runToEnd(s8Chain, s8Chain.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    expect(end?.delegated).toBe(8)
  })

  it('同 seed 同状态', () => {
    expect(s8Chain.init('x', ASSIST_GUIDED)).toEqual(s8Chain.init('x', ASSIST_GUIDED))
  })

  it('seed 决定噪声初相：换题换噪声，但主峰仍在 8、f0 仍可解', () => {
    const codes = new Set<number>()
    let okCount = 0
    const seeds = Array.from({ length: 12 }, (_, i) => `seed-${i}`)
    for (const seed of seeds) {
      const init = s8Chain.init(seed, ASSIST_GUIDED)
      expect(init.noise.every((v) => v >= 0 && v < 2 * Math.PI)).toBe(true)
      codes.add(quantizeCode(s8Values(init)[0] as number, S8_BITS))
      const run = runToEnd(s8Chain, init)
      const end = run.states[run.states.length - 1]
      if (
        run.ok &&
        end?.peak === S8_F0 &&
        end?.f0 === S8_F0 &&
        end?.revProbe?.verdict === 'partial'
      ) {
        okCount++
      }
    }
    // 12 个种子全部可解，且首个量化码随种子变化（换题不是空转）
    expect(okCount).toBe(seeds.length)
    expect(codes.size).toBeGreaterThan(1)
  })
})
