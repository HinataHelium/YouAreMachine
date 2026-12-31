/**
 * V0 · 谐波与基频 —— 你是一台谐波合成器的控制单元。
 *
 * 声带是周期脉冲串：每 T 个样本放一个脉冲。它的频谱是一排等间距的谐波，
 * 间距就是基频 f0 = fs / T；第 k 次谐波落在 k·f0·N/fs 这个 bin 上。
 * 玩家要亲手算出基频、前 6 条谐波频率、它们落在哪些 bin，以及 Nyquist 以下最多几条。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { fft } from '../../domains/dsp'
import {
  harmonicBins,
  harmonicFrequencies,
  maxHarmonicBelowNyquist,
  pulseTrain,
} from '../../domains/speech'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from '../signal/common'
import { classifyResidual, fail, num, ok, probeLoss, referenceOf } from '../signal/common'

export const V0_FS = 8000
export const V0_N = 64
export const V0_COUNT = 6
const CANDIDATES = [250, 500, 1000] as const

export interface V0State extends SignalState {
  readonly f0: number
  readonly period: number
  readonly harmonics: readonly number[] | null
  readonly bins: readonly number[] | null
  readonly maxHarmonic: number | null
  readonly revProbe: ReverseProbe | null
}

export type V0Op =
  | { readonly kind: 'f0'; readonly value: number }
  | { readonly kind: 'harmonics'; readonly values: readonly number[] }
  | { readonly kind: 'bins'; readonly values: readonly number[] }
  | { readonly kind: 'maxHarmonic'; readonly value: number }
  | { readonly kind: 'reverse' }

export function v0Signal(state: V0State): number[] {
  return pulseTrain(V0_N, state.period)
}

export function v0Magnitudes(state: V0State): number[] {
  const signal = v0Signal(state)
  const { re, im } = fft(signal, new Array<number>(V0_N).fill(0))
  return Array.from({ length: V0_N / 2 + 1 }, (_, k) =>
    Math.hypot(re[k] as number, im[k] as number),
  )
}

/** 倍频程上限：Nyquist 以下最多几次谐波 */
export function v0Ceiling(state: V0State): number {
  return maxHarmonicBelowNyquist(state.f0, V0_FS)
}

/**
 * 逆回放：只保留前 6 条谐波的幅度（丢掉相位与更高次谐波），
 * 按零相位叠回 64 点，再与原脉冲串逐点比。
 */
export function v0Probe(state: V0State): ReverseProbe {
  const signal = v0Signal(state)
  const magnitudes = v0Magnitudes(state)
  const step = state.f0 / (V0_FS / V0_N)
  let error = 0
  for (let n = 0; n < V0_N; n++) {
    let sum = magnitudes[0] ?? 0
    for (let m = 1; m <= V0_COUNT; m++) {
      const bin = Math.round(m * step)
      sum += 2 * (magnitudes[bin] ?? 0) * Math.cos((2 * Math.PI * bin * n) / V0_N)
    }
    error = Math.max(error, Math.abs(sum / V0_N - (signal[n] as number)))
  }
  const relative = error
  return {
    sent: `前 ${V0_COUNT} 条谐波的幅度（丢掉相位与更高次谐波）`,
    back: `零相位叠回 ${V0_N} 点，与原脉冲串逐点比`,
    residual: `最大偏差 ${num(error, 3)}（脉冲峰值的 ${num(relative * 100, 0)}%）`,
    verdict: classifyResidual(relative, 0.7),
  }
}

function makeState(seed: string): V0State {
  const rng = new Rng(`v0:${seed}`)
  const f0 = rng.pick(CANDIDATES)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    f0,
    period: V0_FS / f0,
    harmonics: null,
    bins: null,
    maxHarmonic: null,
    revProbe: null,
  }
}

function listClose(
  values: readonly number[],
  expected: readonly number[],
  tolerance = 1e-6,
): number {
  if (values.length !== expected.length) return -1
  for (let i = 0; i < expected.length; i++) {
    if (Math.abs((values[i] as number) - (expected[i] as number)) > tolerance) return i
  }
  return -1
}

export const v0Harmonics: Machine<V0State, V0Op, void> = {
  id: 'speech.harmonics',

  init(seed: string, _assist: AssistConfig): V0State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'f0' }]
    if (state.phase === 1) return [{ kind: 'harmonics' }]
    if (state.phase === 2) return [{ kind: 'bins' }]
    if (state.phase === 3) return [{ kind: 'maxHarmonic' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) return { kind: 'f0', value: state.f0 }
    if (state.phase === 1)
      return { kind: 'harmonics', values: harmonicFrequencies(state.f0, V0_COUNT) }
    if (state.phase === 2) {
      return { kind: 'bins', values: harmonicBins(state.f0, V0_FS, V0_N, V0_COUNT) }
    }
    if (state.phase === 3) return { kind: 'maxHarmonic', value: v0Ceiling(state) }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'f0') return fail(state, '现在只算基频')
      if (Math.abs(op.value - state.f0) > 1e-6) {
        return fail(
          state,
          `周期是 ${state.period} 个样本，采样率 ${V0_FS} Hz。基频是周期每秒重复多少次：f0 = fs / T。`,
        )
      }
      return ok({ ...state, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'harmonics') return fail(state, '现在写前 6 条谐波的频率')
      const expected = harmonicFrequencies(state.f0, V0_COUNT)
      const index = listClose(op.values, expected)
      if (index === -1 && op.values.length !== expected.length) {
        return fail(state, `谐波有 ${V0_COUNT} 条：k = 1..${V0_COUNT}，每条频率是 k·f0。`)
      }
      if (index >= 0) {
        return fail(state, `第 ${index + 1} 条不对：第 k 条谐波是基频的 k 倍。`)
      }
      return ok({ ...state, harmonics: [...expected], phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'bins') return fail(state, '现在写前 6 条谐波落在哪些 bin')
      const expected = harmonicBins(state.f0, V0_FS, V0_N, V0_COUNT)
      if (op.values.length !== expected.length) {
        return fail(state, `要写 ${V0_COUNT} 个 bin。bin 下标 = f·N / fs，N = ${V0_N}。`)
      }
      for (let i = 0; i < expected.length; i++) {
        if (Math.abs((op.values[i] as number) - (expected[i] as number)) > 1e-6) {
          return fail(state, `第 ${i + 1} 条谐波的 bin 不对：bin = f·N / fs = f·${V0_N}/${V0_FS}。`)
        }
      }
      return ok({ ...state, bins: [...expected], phase: 3 })
    }

    if (state.phase === 3) {
      if (op.kind !== 'maxHarmonic') return fail(state, '现在算 Nyquist 以下的谐波上限')
      if (op.value !== v0Ceiling(state)) {
        return fail(
          state,
          `能表示的最高频率是 fs/2 = ${V0_FS / 2} Hz。最多到第 floor((fs/2)/f0) 次谐波。`,
        )
      }
      return ok({ ...state, maxHarmonic: op.value, phase: 4 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: v0Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeV0(state)
  },

  reference(state) {
    return referenceOf(v0Harmonics, state)
  },
}

export function describeV0(state: V0State): SignalView {
  const phases = [
    { title: '基频', detail: '由周期 T 与 fs 算 f0' },
    { title: '谐波列', detail: '写出前 6 条谐波频率 k·f0' },
    { title: '谱线 bin', detail: '每条谐波落在哪个 FFT bin' },
    { title: 'Nyquist 上限', detail: 'fs/2 以下最多几条谐波' },
    { title: '逆回放', detail: '只留前 6 条谐波重建，量残差' },
  ]
  const sub =
    state.phase === 0
      ? 0
      : state.phase === 1
        ? 0.5
        : state.phase === 2
          ? 0.75
          : state.phase === 3
            ? 0.9
            : state.revProbe
              ? 1
              : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      { label: '当前状态', value: `周期脉冲串，周期 T = ${state.period} 个样本` },
      { label: '本步输入', value: `手写基频 f0（fs = ${V0_FS} Hz）` },
      { label: '输出', value: '基频 Hz' },
      { label: '状态怎么变', value: 'f0 写进状态，进入谐波列' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `f0 = ${state.f0} Hz` },
      { label: '本步输入', value: `手写前 ${V0_COUNT} 条谐波频率` },
      { label: '输出', value: `${V0_COUNT} 个频率（Hz）` },
      { label: '状态怎么变', value: '第 k 条谐波在 k·f0' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `谐波列：${state.harmonics?.join(' / ')} Hz` },
      { label: '本步输入', value: `手写前 ${V0_COUNT} 条谐波落在哪些 bin` },
      { label: '输出', value: `${V0_COUNT} 个 bin 下标` },
      { label: '状态怎么变', value: `bin = f·N / fs，N = ${V0_N}` },
    )
  } else if (state.phase === 3) {
    rule.push(
      { label: '当前状态', value: `谱线 bin：${state.bins?.join(' / ')}` },
      { label: '本步输入', value: '手写 fs/2 以下最多能放几条谐波' },
      { label: '输出', value: '一个整数' },
      { label: '状态怎么变', value: '超过 fs/2 的谐波会折叠回来（混叠）' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: `基频 ${state.f0} Hz，Nyquist 以下 ${state.maxHarmonic} 条谐波` },
      { label: '本步输入', value: `只留前 ${V0_COUNT} 条谐波的幅度，零相位叠回` },
      { label: '输出', value: '与原脉冲串的最大偏差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '频率',
      detail: `基频 ${state.f0} Hz 决定整排谐波的间距；谐波只在 k·f0 上，别处没有能量`,
      tone: 'kept',
    },
    {
      domain: '相位',
      detail: '只保留幅度、丢掉相位后，脉冲的位置信息就没了；前 6 条谐波也拼不出陡峭的脉冲边沿',
      tone: 'lost',
    },
  ]
  if (state.revProbe) losses.push(probeLoss(state.revProbe))

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 5 },
    completed: state.finished,
    revReady: state.phase === 4,
    revProbe: state.revProbe,
    revExplain: state.revProbe
      ? '脉冲串的频谱是等间距谐波梳；只留前 6 条、丢掉相位，能看出周期结构，但重建出来的波形在脉冲处对不上 —— 部分可逆。'
      : '机器只取前 6 条谐波的幅度、零相位叠回 64 点，再与原脉冲串逐点比出最大偏差。',
  }
}

export const V0_META: SignalMeta = {
  id: 'v0',
  code: 'V0',
  title: '谐波与基频',
  role: '你是一台谐波合成器的控制单元',
  intro:
    '声带是一串周期脉冲：每 T 个样本放一个脉冲。它的频谱是等间距的谐波梳，间距就是基频。先把 f0、前 6 条谐波、它们的 bin、Nyquist 上限亲手算出来。',
  minutes: 12,
  series: '信号世界 · 语音处理',
}
