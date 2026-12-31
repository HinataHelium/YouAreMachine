import { describe, expect, it } from 'vitest'
import { S0_TARGET_POINTS, s0Continuous, s0TrueValue } from '../src/chapters/signal/s0-continuous'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { sineAt } from '../src/domains/dsp'

const SEED = 's0-test'

describe('S0 · 连续信号', () => {
  it('自动通关：10 个点 + 参数 + 四个奇次谐波 + 逆回放实验', () => {
    const run = runToEnd(s0Continuous, s0Continuous.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    const end = run.states[run.states.length - 1]
    expect(end?.points).toHaveLength(S0_TARGET_POINTS)
    expect(end?.harmonics).toEqual([3, 5, 7, 9])
    expect(end?.phase).toBe(3)
    expect(end?.revProbe?.verdict).toBe('no')
    expect(end?.revProbe?.residual).toContain('最大偏差')
    expect(end?.finished).toBe(true)
  })

  it('最后一段没有可选项：只能发逆回放，判决由残差算', () => {
    const run = runToEnd(s0Continuous, s0Continuous.init(SEED, ASSIST_GUIDED))
    const beforeLast = run.states[run.states.length - 2]
    if (!beforeLast) throw new Error('no state')
    expect(s0Continuous.legal(beforeLast)).toEqual([{ kind: 'reverse' }])
    expect(run.ops[run.ops.length - 1]).toEqual({ kind: 'reverse' })
  })

  it('玩家放下的每个点都真的满足 x(t)=A·sin(2πft+φ)', () => {
    const run = runToEnd(s0Continuous, s0Continuous.init(SEED, ASSIST_GUIDED))
    const end = run.states[run.states.length - 1]
    if (!end) throw new Error('no end state')
    for (const point of end.points) {
      const exact = sineAt(point.t, 2, 0, end.a)
      expect(Math.abs(point.value - exact)).toBeLessThanOrEqual(0.036)
    }
  })

  it('点放在错的幅度上会被抓住，并报出相位与正确值', () => {
    const start = s0Continuous.init(SEED, ASSIST_GUIDED)
    const picked = s0Continuous.step(start, { kind: 'pickTime', t: 0.1 })
    if (!picked.ok) throw new Error('pick failed')
    const wrong = s0Continuous.step(picked.state, {
      kind: 'place',
      value: picked.state.a * 0.5,
    })
    expect(wrong.ok).toBe(false)
    if (wrong.ok) throw new Error('should fail')
    expect(wrong.misstep.message).toContain('相位')
    expect(wrong.misstep.message).toContain('sin')
    expect(wrong.state.mistakes).toBe(1)
    expect(wrong.state.points).toHaveLength(0)
  })

  it('跳着取点会提示"波形被跳过"', () => {
    let state = s0Continuous.init(SEED, ASSIST_GUIDED)
    const first = s0Continuous.step(state, { kind: 'pickTime', t: 0 })
    if (!first.ok) throw new Error('pick')
    const placed = s0Continuous.step(first.state, { kind: 'place', value: 0 })
    if (!placed.ok) throw new Error('place')
    state = placed.state
    const jump = s0Continuous.step(state, { kind: 'pickTime', t: 0.5 })
    expect(jump.ok).toBe(false)
    if (jump.ok) throw new Error('should fail')
    expect(jump.misstep.message).toContain('跳过')
  })

  it('偶次谐波被拒绝，奇次可以加', () => {
    let state = s0Continuous.init(SEED, ASSIST_GUIDED)
    const run = runToEnd(s0Continuous, state)
    // 走到谐波阶段
    state = run.states[run.ops.findIndex((op) => op.kind === 'harmonic')]
    if (!state) throw new Error('no harmonic state')
    const even = s0Continuous.step(state, { kind: 'harmonic', k: 4 })
    expect(even.ok).toBe(false)
    if (even.ok) throw new Error('should fail')
    expect(even.misstep.message).toContain('奇次谐波')
    const odd = s0Continuous.step(state, { kind: 'harmonic', k: 3 })
    expect(odd.ok).toBe(true)
  })

  it('同 seed 同状态', () => {
    expect(s0Continuous.init('x', ASSIST_GUIDED)).toEqual(s0Continuous.init('x', ASSIST_GUIDED))
  })

  it('规则卡与信息账本随阶段变化', () => {
    const start = s0Continuous.init(SEED, ASSIST_GUIDED)
    const view = s0Continuous.view(start) as ReturnType<typeof s0Continuous.view> & {
      phases: unknown[]
      losses: unknown[]
    }
    expect(view.phases).toHaveLength(4)
    expect(view.losses.length).toBeGreaterThanOrEqual(2)
  })

  it('s0TrueValue 与正弦一致', () => {
    const state = s0Continuous.init(SEED, ASSIST_GUIDED)
    expect(s0TrueValue(state, 0.2)).toBeCloseTo(state.a * Math.sin(2 * Math.PI * state.f * 0.2))
  })
})
