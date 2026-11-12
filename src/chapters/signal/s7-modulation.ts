/**
 * S7 · 调制与解调 —— 你是一台混频器。
 *
 * AM：把消息搬到载波两侧，形成两个边带。包络检波只需要一个二极管和电容。
 * FM：消息写在瞬时频率里，包络恒定；包络检波失效，必须用鉴频器。
 *
 * 这一关把"频谱搬移"和"用带宽换信噪比"做成可操作的取舍：
 * 载波选在哪、调制度多深、用哪种检波器，都会立刻改变波形和频谱。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import {
  amComponents,
  amWave,
  carsonBandwidth,
  coherentDetect,
  discriminator,
  envelopeDetect,
  fmWave,
  magnitudeSpectrum,
} from '../../domains/dsp'
import type { Reversible, RuleRow, SignalMeta, SignalState, SignalView } from './common'
import { fail, num, ok, referenceOf } from './common'

export type S7Kind = 'am' | 'fm'
export type S7Detector = 'envelope' | 'coherent' | 'discriminator' | 'none'

export interface S7State extends SignalState {
  readonly kind: S7Kind
  readonly carrier: number
  readonly depth: number
  readonly beta: number
  readonly detector: S7Detector | null
  readonly carrierTask: boolean
  readonly depthTask: boolean
  readonly revAnswer: Reversible | null
}

export type S7Op =
  | { readonly kind: 'setCarrier'; readonly value: number }
  | { readonly kind: 'setDepth'; readonly value: number }
  | { readonly kind: 'setKind'; readonly value: S7Kind }
  | { readonly kind: 'setBeta'; readonly value: number }
  | { readonly kind: 'setDetector'; readonly value: S7Detector }
  | { readonly kind: 'reversibility'; readonly value: Reversible }

export const S7_FS = 256
export const S7_MESSAGE = 2
export const S7_SAMPLES = 256
export const S7_CARRIERS = [10, 20, 40] as const
export const S7_DEPTHS = [0.5, 1, 1.6] as const
export const S7_BETAS = [1, 2, 4] as const

function makeState(): S7State {
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    kind: 'am',
    carrier: 10,
    depth: 0.5,
    beta: 1,
    detector: null,
    carrierTask: false,
    depthTask: false,
    revAnswer: null,
  }
}

export function s7Wave(state: S7State): number[] {
  return state.kind === 'am'
    ? amWave(S7_SAMPLES, S7_FS, state.carrier, S7_MESSAGE, state.depth)
    : fmWave(S7_SAMPLES, S7_FS, state.carrier, S7_MESSAGE, state.beta)
}

export function s7Spectrum(state: S7State): number[] {
  return magnitudeSpectrum(s7Wave(state))
}

export function s7Envelope(state: S7State): number[] {
  return envelopeDetect(s7Wave(state), 20)
}

export function s7Recovered(state: S7State): number[] {
  const wave = s7Wave(state)
  if (state.detector === 'coherent') {
    return coherentDetect(wave, state.carrier, S7_FS, 20)
  }
  if (state.detector === 'discriminator') {
    return discriminator(wave, S7_FS, state.carrier, state.beta, S7_MESSAGE)
  }
  return s7Envelope(state)
}

export const s7Modulation: Machine<S7State, S7Op, void> = {
  id: 'signal.modulation',

  init(_seed: string, _assist: AssistConfig): S7State {
    return makeState()
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'setCarrier' }, { kind: 'setDepth' }]
    if (state.phase === 1) return [{ kind: 'setDetector' }]
    if (state.phase === 2) {
      if (state.kind === 'am') return [{ kind: 'setKind' }]
      return [{ kind: 'setBeta' }, { kind: 'setDetector' }]
    }
    return [{ kind: 'reversibility' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      if (!state.carrierTask) return { kind: 'setCarrier', value: 20 }
      if (!state.depthTask) return { kind: 'setDepth', value: 1 }
      return null
    }
    if (state.phase === 1) return { kind: 'setDetector', value: 'envelope' }
    if (state.phase === 2) {
      if (state.kind === 'am') return { kind: 'setKind', value: 'fm' }
      if (state.beta !== 2) return { kind: 'setBeta', value: 2 }
      return { kind: 'setDetector', value: 'discriminator' }
    }
    return { kind: 'reversibility', value: 'yes' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind === 'setCarrier') {
        if (!S7_CARRIERS.includes(op.value as (typeof S7_CARRIERS)[number])) {
          return fail(state, '这一关的载波只给 10 / 20 / 40 Hz')
        }
        const carrierTask = op.value === 20
        const next = { ...state, carrier: op.value, carrierTask }
        return ok(next.carrierTask && next.depthTask ? { ...next, phase: 1 } : next)
      }
      if (op.kind === 'setDepth') {
        if (!S7_DEPTHS.includes(op.value as (typeof S7_DEPTHS)[number])) {
          return fail(state, '调制度只给 0.5 / 1 / 1.6 三档')
        }
        const depthTask = op.value === 1
        const next = { ...state, depth: op.value, depthTask }
        return ok(next.carrierTask && next.depthTask ? { ...next, phase: 1 } : next)
      }
      return fail(state, '现在调载波和调制度')
    }

    if (state.phase === 1) {
      if (op.kind !== 'setDetector') return fail(state, '现在选 AM 的检波器')
      if (op.value === 'envelope') return ok({ ...state, detector: op.value, phase: 2 })
      if (op.value === 'coherent') {
        return fail(
          state,
          '相干解调也能用，但需要本地载波与发送端同频同相 —— AM 广播故意留了一个强载波，就是为了让你用包络检波，一个二极管加一个电容就够。',
        )
      }
      if (op.value === 'discriminator') {
        return fail(state, 'AM 的信息在包络里；鉴频器是给 FM 用的。')
      }
      return fail(state, '不接检波器，消息还在载波上，听不到。')
    }

    if (state.phase === 2) {
      if (op.kind === 'setKind') {
        if (op.value !== 'fm') return fail(state, '下一步就是对比 FM')
        return ok({ ...state, kind: 'fm', detector: null })
      }
      if (op.kind === 'setBeta') {
        if (state.kind !== 'fm') return fail(state, 'β 是 FM 的参数')
        if (!S7_BETAS.includes(op.value as (typeof S7_BETAS)[number])) {
          return fail(state, 'β 只给 1 / 2 / 4 三档')
        }
        return ok({ ...state, beta: op.value })
      }
      if (op.kind !== 'setDetector') return fail(state, 'FM 需要选鉴频器')
      if (state.kind !== 'fm') return fail(state, '先切到 FM')
      if (op.value === 'envelope') {
        return fail(
          state,
          'FM 的包络是常数，包络检波出来是一条直线 —— 消息根本不写在幅度里，而是写在瞬时频率里。',
        )
      }
      if (op.value === 'coherent') {
        return fail(
          state,
          '相干解调是乘同频载波再低通，它把频谱搬回基带；但 FM 的信息在瞬时频率，乘法解不出来。需要鉴频器（微分 + 包络检波，或相位差分）。',
        )
      }
      if (op.value === 'discriminator') {
        if (state.beta !== 2) {
          return fail(
            state,
            `先把 β 调到 2；当前 β = ${state.beta}，卡森带宽 ${num(carsonBandwidth(state.beta, S7_MESSAGE))} Hz。`,
          )
        }
        return ok({ ...state, detector: op.value, phase: 3 })
      }
      return fail(state, '这一关的 FM 检波用鉴频器')
    }

    if (op.kind !== 'reversibility') return fail(state, '回答可逆性问题')
    if (op.value === 'no') {
      return fail(
        state,
        '理想信道下可以：知道载波频率、相位和调制参数，就能把消息解出来。不可逆的是有噪声的真实信道 —— 那是信噪比问题，不是表示问题。',
      )
    }
    if (op.value === 'partial') {
      return fail(
        state,
        '这里没有"丢掉一部分"的结构性损失：AM/FM 都是可逆的映射。真实系统里损失来自噪声和带宽，不来自调制本身。',
      )
    }
    return ok({ ...state, revAnswer: op.value, finished: true })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS7(state)
  },

  reference(state) {
    return referenceOf(s7Modulation, state)
  },
}

export function describeS7(state: S7State): SignalView {
  const phases = [
    { title: 'AM 调制', detail: '选载波、调调制度，把频谱搬上去' },
    { title: 'AM 解调', detail: '包络检波：一个二极管加一个电容' },
    { title: 'FM', detail: '消息写进瞬时频率，包络恒定' },
    { title: '可逆性', detail: '调制本身可逆吗' },
  ]
  const components = amComponents(state.carrier, S7_MESSAGE, state.depth)
  const bandwidth = state.kind === 'am' ? 2 * S7_MESSAGE : carsonBandwidth(state.beta, S7_MESSAGE)
  const overmodulated = state.kind === 'am' && state.depth > 1
  const sub =
    state.phase === 0
      ? (state.carrierTask ? 0.5 : 0) + (state.depthTask ? 0.5 : 0)
      : state.phase === 1
        ? 0
        : state.phase === 2
          ? (state.kind === 'fm' ? 0.33 : 0) +
            (state.beta === 2 ? 0.33 : 0) +
            (state.detector === 'discriminator' ? 0.34 : 0)
          : state.revAnswer
            ? 1
            : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `${state.kind.toUpperCase()}，载波 ${state.carrier} Hz，调制度 m = ${state.depth}`,
      },
      { label: '本步输入', value: '把载波调到 20 Hz，把 m 调到 1' },
      {
        label: '输出',
        value: `载波 ${components[0]?.amplitude} + 边带 ${components[1]?.amplitude}（±${S7_MESSAGE} Hz）`,
      },
      {
        label: '状态怎么变',
        value: 'm > 1 时包络会过零，包络检波会把相位翻转也检出来 —— 那就是过调制',
      },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `AM，载波 ${state.carrier} Hz，m = ${state.depth}` },
      { label: '本步输入', value: '选一个检波器：包络 / 相干 / 不接' },
      { label: '输出', value: '解调出来的消息波形' },
      { label: '状态怎么变', value: '包络检波只取幅度；相干的参考载波必须同频同相' },
    )
  } else if (state.phase === 2) {
    rule.push(
      {
        label: '当前状态',
        value: `FM，载波 ${state.carrier} Hz，β = ${state.beta}，卡森带宽 ${num(bandwidth)} Hz`,
      },
      { label: '本步输入', value: '把 β 调到 2，然后选鉴频器' },
      { label: '输出', value: '瞬时频率偏离载波，幅度保持恒定' },
      { label: '状态怎么变', value: 'FM 用更宽的带宽换更好的抗噪性；包络检波对 FM 无效' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: `AM（m = 1）与 FM（β = 2）都走了一遍` },
      { label: '本步输入', value: '判断：理想信道下，解调能还原消息吗' },
      { label: '输出', value: '一个可逆性结论' },
      { label: '状态怎么变', value: '结论写进信息账本' },
    )
  }

  const losses = [
    {
      domain: '频率',
      detail: `消息被搬到 ${state.carrier} Hz 附近：AM 占 ${num(bandwidth)} Hz，FM 占 ${num(carsonBandwidth(state.beta, S7_MESSAGE))} Hz`,
      tone: 'kept' as const,
    },
    {
      domain: '包络',
      detail: overmodulated
        ? 'm = 1.6 > 1：包络过零，包络检波会把相位翻转误当成幅度，产生失真'
        : state.phase >= 1
          ? 'm ≤ 1 时包络完整保留消息；检波器只取幅度'
          : '还没进入解调',
      tone: overmodulated ? ('lost' as const) : ('kept' as const),
    },
    {
      domain: '抗噪',
      detail: 'FM 的恒定包络让它对幅度噪声不敏感，代价是带宽更宽',
      tone: 'partial' as const,
    },
  ]

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 4 },
    completed: state.finished,
    revReady: state.phase === 3,
    revQuestion: '理想信道下，解调之后能还原消息吗？',
    revAnswer: state.revAnswer,
    revExplain:
      state.revAnswer === 'yes'
        ? `能。AM 的包络就是 1 + m·消息，FM 的瞬时频率偏移就是 β·消息；只要载波、调制度/β 已知，映射就是可逆的。真实系统里的损失来自噪声和带宽，不是调制本身。`
        : '',
  }
}

export const S7_META: SignalMeta = {
  id: 's7',
  code: 'S7',
  title: '调制与解调',
  role: '你是一台混频器',
  intro:
    '把消息搬到载波上是频谱搬移，把它搬回来是检波。AM 用包络，FM 用瞬时频率；一个省带宽，一个抗噪声，选择本身就是取舍。',
  minutes: 14,
}
