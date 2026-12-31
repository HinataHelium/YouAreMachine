/**
 * V2 · 倒谱包络 —— 你是一台同态解卷积器。
 *
 * 浊音 = 声门脉冲串 ⊛ 声道冲激响应。
 * 时域是卷积，频域是相乘，取 log 之后变成相加：
 *   log|X[k]| = log|E[k]| + log|H[k]|
 * 倒谱（IFFT of log|X|）里，声道的包络挤在低 quefrency，基音脉冲串跑到 q = T。
 * 低阶 lifter 只留 c[0..L]，就把声道包络拿回来了。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  cepstrum,
  convolveTruncated,
  lifterEnvelope,
  logMagnitudeNatural,
  pulseTrain,
  resonatorFromPole,
  resonatorResponse,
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

export const V2_FS = 8000
export const V2_N = 128
export const V2_F0 = 250
export const V2_PERIOD = V2_FS / V2_F0
export const V2_LIFTER = Math.floor(V2_PERIOD / 4)
export const V2_PRESETS: readonly (readonly [number, number])[] = [
  [600, 1500],
  [500, 1800],
  [750, 1200],
]

export interface V2State extends SignalState {
  readonly preset: number
  readonly f1: number
  readonly f2: number
  readonly lifter: number | null
  readonly envelopeValues: readonly number[] | null
  readonly peakBin: number | null
  readonly revProbe: ReverseProbe | null
}

export type V2Op =
  | { readonly kind: 'period'; readonly value: number }
  | { readonly kind: 'lifter'; readonly value: number }
  | { readonly kind: 'envelope'; readonly values: readonly number[] }
  | { readonly kind: 'peak'; readonly value: number }
  | { readonly kind: 'reverse' }

/** 两个共振器级联得到的声道冲激响应（32 点） */
export function v2Channel(state: V2State): number[] {
  const first = resonatorResponse(resonatorFromPole(0.8, (state.f1 / V2_FS) * 360), 64)
  return resonatorResponse(resonatorFromPole(0.8, (state.f2 / V2_FS) * 360), 32, first)
}

/** 浊音帧：脉冲串 ⊛ 声道，截到 128 点 */
export function v2Signal(state: V2State): number[] {
  return convolveTruncated(pulseTrain(V2_N, V2_PERIOD), v2Channel(state), V2_N)
}

export function v2Cepstrum(state: V2State): number[] {
  return cepstrum(v2Signal(state))
}

export function v2LogMagnitude(state: V2State): number[] {
  return logMagnitudeNatural(v2Signal(state))
}

export function v2Envelope(state: V2State, lifter = state.lifter ?? V2_LIFTER): number[] {
  return lifterEnvelope(v2Cepstrum(state), lifter, V2_N)
}

/** 低阶 lifter 后的包络上第一个局部极大（bin 下标） */
export function v2PeakBin(state: V2State): number {
  const env = v2Envelope(state)
  for (let k = 2; k < 50; k++) {
    if (
      (env[k] as number) > (env[k - 1] as number) &&
      (env[k] as number) >= (env[k + 1] as number)
    ) {
      return k
    }
  }
  return 1
}

/**
 * 逆回放：保留 c[0..L] 的包络，和完整对数幅度谱逐 bin 比。
 * 包络抓住了共振峰的慢变化；被扔掉的高 quefrency 细节（谐波梳与相位）对不上。
 */
export function v2Probe(state: V2State): ReverseProbe {
  const env = v2Envelope(state)
  const lnMag = v2LogMagnitude(state)
  let error = 0
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (let k = 0; k < env.length; k++) {
    error = Math.max(error, Math.abs((env[k] as number) - (lnMag[k] as number)))
    min = Math.min(min, lnMag[k] as number)
    max = Math.max(max, lnMag[k] as number)
  }
  const spread = max - min
  const relative = spread === 0 ? 0 : error / spread
  return {
    sent: `${V2_N} 点浊音帧的实倒谱，保留 c[0..${state.lifter ?? V2_LIFTER}]`,
    back: '重建对数包络，与完整 ln|X[k]| 逐 bin 比',
    residual: `最大偏差 ${num(error, 3)}（对数谱动态范围的 ${num(relative * 100, 0)}%）`,
    verdict: classifyResidual(relative, 0.8),
  }
}

function makeState(seed: string): V2State {
  const rng = new Rng(`v2:${seed}`)
  const preset = rng.nextInt(V2_PRESETS.length)
  const pair = V2_PRESETS[preset] as readonly [number, number]
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    preset,
    f1: pair[0],
    f2: pair[1],
    lifter: null,
    envelopeValues: null,
    peakBin: null,
    revProbe: null,
  }
}

export const v2EnvelopeLevel: Machine<V2State, V2Op, void> = {
  id: 'speech.envelope',

  init(seed: string, _assist: AssistConfig): V2State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'period' }]
    if (state.phase === 1) return [{ kind: 'lifter' }]
    if (state.phase === 2) return [{ kind: 'envelope' }]
    if (state.phase === 3) return [{ kind: 'peak' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) return { kind: 'period', value: V2_PERIOD }
    if (state.phase === 1) return { kind: 'lifter', value: V2_LIFTER }
    if (state.phase === 2) {
      const env = v2Envelope(state)
      return { kind: 'envelope', values: [env[0] as number, env[V2_N / 4] as number] }
    }
    if (state.phase === 3) return { kind: 'peak', value: v2PeakBin(state) }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'period') return fail(state, '现在算基音周期')
      if (op.value !== V2_PERIOD) {
        return fail(
          state,
          `基音频率 f0 = ${V2_F0} Hz，采样率 ${V2_FS} Hz。倒谱横轴是样本数：周期 T = fs / f0。`,
        )
      }
      return ok({ ...state, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'lifter') return fail(state, '现在选 lifter 截止')
      if (op.value !== V2_LIFTER) {
        return fail(
          state,
          `规则：保留 c[0..L]，L = ⌊T/4⌋，T = ${V2_PERIOD}。这样既盖住声道包络的慢变化，又不把 q = T 的基音峰收进来。`,
        )
      }
      return ok({ ...state, lifter: op.value, phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'envelope') return fail(state, '现在手算包络在两个 bin 上的值')
      const env = v2Envelope(state)
      const expected0 = env[0] as number
      const expected1 = env[V2_N / 4] as number
      if (
        op.values.length !== 2 ||
        Math.abs((op.values[0] as number) - expected0) > 0.02 ||
        Math.abs((op.values[1] as number) - expected1) > 0.02
      ) {
        return fail(
          state,
          `logH[k] = c[0] + 2·Σ_{q=1..${state.lifter}} c[q]·cos(2πqk/N)。k = 0 时所有 cos = 1；k = ${V2_N / 4} 时 cos(πq/2) 按 0, −1, 0, 1 循环。c 的值见倒谱表。`,
        )
      }
      return ok({ ...state, envelopeValues: [expected0, expected1], phase: 3 })
    }

    if (state.phase === 3) {
      if (op.kind !== 'peak') return fail(state, '现在找包络上第一个峰')
      const peak = v2PeakBin(state)
      if (op.value !== peak) {
        return fail(
          state,
          `从 bin 1 往右扫包络表，找第一个「比左右都高」的 bin；bin 频率 = bin × ${V2_FS / V2_N} Hz。`,
        )
      }
      return ok({ ...state, peakBin: op.value, phase: 4 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: v2Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeV2(state)
  },

  reference(state) {
    return referenceOf(v2EnvelopeLevel, state)
  },
}

export function describeV2(state: V2State): SignalView {
  const phases = [
    { title: '基音周期', detail: 'T = fs / f0' },
    { title: 'lifter 截止', detail: 'L = ⌊T/4⌋' },
    { title: '手算包络', detail: 'k = 0 与 k = 32 的 logH' },
    { title: '找包络峰', detail: '低阶 lifter 后第一个局部极大' },
    { title: '逆回放', detail: '包络与完整对数谱逐 bin 比' },
  ]
  const sub =
    state.phase === 0
      ? 0
      : state.phase === 1
        ? 0.25
        : state.phase === 2
          ? 0.5
          : state.phase === 3
            ? 0.75
            : state.revProbe
              ? 1
              : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      { label: '当前状态', value: `浊音帧 ${V2_N} 点，fs = ${V2_FS} Hz，基音 f0 = ${V2_F0} Hz` },
      { label: '本步输入', value: '手写基音周期 T（样本数）' },
      { label: '输出', value: '一个整数' },
      { label: '状态怎么变', value: 'T = fs / f0；倒谱峰会出现在 q = T' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `周期 T = ${V2_PERIOD} 个样本` },
      { label: '本步输入', value: '手写 lifter 截止 L' },
      { label: '输出', value: '一个整数' },
      { label: '状态怎么变', value: '规则：L = ⌊T/4⌋，只保留 c[0..L]' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `L = ${state.lifter}；倒谱表给出 c[0..${state.lifter}]` },
      { label: '本步输入', value: `手算 k = 0 和 k = ${V2_N / 4} 两点的 logH` },
      { label: '输出', value: '两个对数值' },
      { label: '状态怎么变', value: 'logH[k] = c[0] + 2Σ c[q]·cos(2πqk/N)' },
    )
  } else if (state.phase === 3) {
    rule.push(
      { label: '当前状态', value: '对数包络已经铺满 0..64 bin' },
      { label: '本步输入', value: '手写第一个局部极大所在的 bin' },
      { label: '输出', value: '一个 bin 下标' },
      { label: '状态怎么变', value: `频率 = bin × ${V2_FS / V2_N} Hz，这就是第一共振峰` },
    )
  } else {
    rule.push(
      {
        label: '当前状态',
        value: `第一共振峰在 bin ${state.peakBin}（${(state.peakBin ?? 0) * (V2_FS / V2_N)} Hz）`,
      },
      { label: '本步输入', value: `保留 c[0..${state.lifter}] 的包络，与完整 ln|X| 逐 bin 比` },
      { label: '输出', value: '包络最大偏差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '包络',
      detail: `低 quefrency 的 c[0..${state.lifter}] 装着声道包络，峰在 bin ${state.peakBin ?? '?'} 附近`,
      tone: 'kept',
    },
    {
      domain: '基音细节',
      detail: `q = ${V2_PERIOD} 的峰对应基音周期；lifter 把它切掉，谐波梳的细纹和相位一起丢掉`,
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
      ? `低阶 lifter 把声道包络（第一峰在 bin ${state.peakBin}）留了下来，但对数谱里被扔掉的谐波细纹与相位对不上：这是把声源与声道分开的代价 —— 部分可逆。`
      : '机器保留 c[0..L] 重建对数包络，和完整 ln|X| 逐 bin 比出最大偏差。',
  }
}

export const V2_META: SignalMeta = {
  id: 'v2',
  code: 'V2',
  title: '倒谱包络',
  role: '你是一台同态解卷积器',
  intro:
    '浊音是「声门脉冲串 ⊛ 声道」。取 log 之后乘变加，倒谱把声道包络压到低 quefrency、把基音峰推到 q = T。亲手定 lifter 截止、算两个包络点、找到第一共振峰，再看它和完整对数谱差多少。',
  minutes: 15,
  series: '信号世界 · 语音处理',
}
