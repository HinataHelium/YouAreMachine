/**
 * S1 · 采样与混叠 —— 你是一个采样开关。
 *
 * 信号是两个音的叠加：3 Hz 的有用信号 + 13 Hz 的干扰。
 * 开关每 T_s 闭合一次，只抓一个瞬时值。10 Hz 采样时，13 Hz 会精确地折回 3 Hz：
 * 采样点上它和有用信号是同一条正弦，幅度和相位被悄悄改掉。
 *
 * 玩家先亲手抓点，再从点里"测"频率，然后发现测出来的频率不能唯一确定原信号；
 * 最后自己选抗混叠滤波器的截止频率，把干扰挡在采样之前。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { aliasFrequency, fitAtFrequency, nyquist } from '../../domains/dsp'
import type { Reversible, RuleRow, SignalMeta, SignalState, SignalView } from './common'
import { fail, num, ok, referenceOf } from './common'

export interface S1Sample {
  readonly t: number
  readonly value: number
}

export interface S1State extends SignalState {
  readonly fs: number
  readonly f1: number
  readonly amp1: number
  readonly f2: number
  readonly amp2: number
  readonly phase2: number
  /** 抗混叠滤波器的截止频率；null 表示关掉 */
  readonly cutoff: number | null
  readonly samples: readonly S1Sample[]
  /** 滤波前抓到的点，用来并排对比 */
  readonly beforeSamples: readonly S1Sample[]
  readonly guess: number | null
  readonly claim: boolean | null
  readonly revAnswer: Reversible | null
}

export type S1Op =
  | { readonly kind: 'setRate'; readonly fs: number }
  | { readonly kind: 'tick' }
  | { readonly kind: 'guess'; readonly freq: number }
  | { readonly kind: 'claim'; readonly canSeparate: boolean }
  | { readonly kind: 'filter'; readonly cutoff: number | null }
  | { readonly kind: 'reversibility'; readonly value: Reversible }

export const S1_RATES = [4, 5, 10] as const
export const S1_CUTOFFS = [2, 4, 14] as const
export const S1_SAMPLES = 10

export function s1SignalAt(state: S1State, t: number): number {
  const desired = state.amp1 * Math.sin(2 * Math.PI * state.f1 * t)
  const interference = state.amp2 * Math.sin(2 * Math.PI * state.f2 * t + state.phase2)
  if (state.cutoff === null) return desired + interference
  const cutoff = state.cutoff
  const keep = (freq: number) => (freq < cutoff ? 1 : 0)
  return desired * keep(state.f1) + interference * keep(state.f2)
}

/** 采样点看起来是多少 Hz（干扰折回后的频率） */
export function s1Apparent(state: S1State): number {
  return aliasFrequency(state.f2, state.fs)
}

/** 候选频率：表观频率附近 + 真实干扰频率，用来做"测量" */
export function s1Candidates(state: S1State): number[] {
  const apparent = s1Apparent(state)
  const set = new Set<number>([apparent, apparent + 1, apparent + 2, state.f2])
  return [...set].sort((left, right) => left - right)
}

/** 给定候选频率，拟合这组采样点的残差 —— 残差最小的才是你测到的频率 */
export function s1Residual(state: S1State, freq: number): number {
  if (state.samples.length < 3) return Number.NaN
  return fitAtFrequency(
    state.samples.map((sample) => sample.value),
    state.fs,
    freq,
  ).residualRms
}

function makeState(seed: string): S1State {
  const rng = new Rng(`s1:${seed}`)
  const phase2 = Math.round((rng.nextRange(0, 9) / 10) * Math.PI * 10) / 10
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    fs: 10,
    f1: 3,
    amp1: 0.6,
    f2: 13,
    amp2: 0.4,
    phase2,
    cutoff: null,
    samples: [],
    beforeSamples: [],
    guess: null,
    claim: null,
    revAnswer: null,
  }
}

function tick(state: S1State): S1State {
  const index = state.samples.length
  const t = index / state.fs
  const sample = { t, value: s1SignalAt(state, t) }
  return { ...state, samples: [...state.samples, sample] }
}

export const s1Sampling: Machine<S1State, S1Op, void> = {
  id: 'signal.sampling',

  init(seed: string, _assist: AssistConfig): S1State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'setRate' }, { kind: 'tick' }]
    if (state.phase === 1) {
      return state.guess === null ? [{ kind: 'guess' }] : [{ kind: 'claim' }]
    }
    if (state.phase === 2) return [{ kind: 'setRate' }, { kind: 'filter' }]
    return state.samples.length < S1_SAMPLES ? [{ kind: 'tick' }] : [{ kind: 'reversibility' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      if (state.samples.length >= S1_SAMPLES) return null
      return { kind: 'tick' }
    }
    if (state.phase === 1) {
      if (state.guess === null) return { kind: 'guess', freq: s1Apparent(state) }
      return { kind: 'claim', canSeparate: false }
    }
    if (state.phase === 2) {
      if (state.fs < 2 * state.f1) return { kind: 'setRate', fs: 10 }
      return { kind: 'filter', cutoff: 4 }
    }
    if (state.samples.length < S1_SAMPLES) return { kind: 'tick' }
    return { kind: 'reversibility', value: 'no' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (op.kind === 'setRate') {
      if (state.phase !== 0 && state.phase !== 2) {
        return fail(state, '采样开始之后，时钟就锁住了：先做完这一段')
      }
      if (!S1_RATES.includes(op.fs as (typeof S1_RATES)[number])) {
        return fail(state, '这一关只提供 4 / 5 / 10 Hz 三档时钟')
      }
      if (op.fs === state.fs) return fail(state, `采样率已经是 ${state.fs} Hz`)
      if (state.phase === 0) {
        return ok({ ...state, fs: op.fs, samples: [], guess: null, claim: null })
      }
      // 第二阶段提高采样率：旧点保留成"历史"，新点从空开始
      return ok({ ...state, fs: op.fs, cutoff: null })
    }

    if (state.phase === 0) {
      if (op.kind !== 'tick') return fail(state, '现在只做一件事：闭合开关，抓一个瞬时值')
      if (state.samples.length >= S1_SAMPLES) {
        return fail(state, '这一轮已经抓了 10 个点，先做诊断')
      }
      const next = tick(state)
      return ok(next.samples.length >= S1_SAMPLES ? { ...next, phase: 1 } : next)
    }

    if (state.phase === 1) {
      if (op.kind === 'guess') {
        if (state.guess !== null) return fail(state, '已经测过一次了')
        if (!s1Candidates(state).includes(op.freq)) {
          return fail(state, '这个频率不在候选里')
        }
        const apparent = s1Apparent(state)
        if (op.freq !== apparent) {
          const residual = s1Residual(state, op.freq)
          return fail(
            state,
            `${op.freq} Hz 的正弦穿不过这些点：残差 ${num(residual, 3)}。表观频率是 ${apparent} Hz —— 你先把点画出来，看它们多久重复一次。`,
          )
        }
        return ok({ ...state, guess: op.freq })
      }
      if (op.kind !== 'claim') return fail(state, '先测频率，再判断能不能分开')
      if (op.canSeparate) {
        return fail(
          state,
          `不能。${state.f2} Hz 折回来正好是 ${s1Apparent(state)} Hz；在采样点上，它和 ${state.f1} Hz 的有用信号是同一条正弦。不是你算错了，是信息真的丢了。`,
        )
      }
      return ok({ ...state, claim: false, phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'filter') return fail(state, '现在选抗混叠滤波器的截止频率')
      if (state.fs < 2 * state.f1) {
        return fail(
          state,
          `采样率 ${state.fs} Hz 的奈奎斯特频率只有 ${num(nyquist(state.fs))} Hz，${state.f1} Hz 的有用信号本身就在奈奎斯特之上。先把采样率提到 10 Hz，再谈抗混叠。`,
        )
      }
      if (op.cutoff === null) {
        return fail(
          state,
          '滤波器断开：13 Hz 先被采到、再折回 3 Hz，和有用信号叠在一起，事后无法分开。',
        )
      }
      if (op.cutoff === 14) {
        return fail(
          state,
          `${op.cutoff} Hz 在奈奎斯特频率（${nyquist(state.fs)} Hz）之上，等于没有滤波：13 Hz 照样进 ADC，照样折回。`,
        )
      }
      if (op.cutoff === 2) {
        return fail(
          state,
          `截止 2 Hz 把 ${state.f1} Hz 的有用信号也滤掉了。抗混叠滤波器必须让有用信号通过、把奈奎斯特之上的成分挡掉。`,
        )
      }
      if (op.cutoff !== 4) return fail(state, '这一关的截止频率只给 2 / 4 / 14 Hz 和"关"')
      return ok({
        ...state,
        cutoff: 4,
        beforeSamples: state.samples,
        samples: [],
        phase: 3,
      })
    }

    // phase 3 · 复采
    if (op.kind === 'tick') {
      if (state.samples.length >= S1_SAMPLES) return fail(state, '这一轮已经采完了')
      const next = tick(state)
      return ok(next)
    }
    if (op.kind !== 'reversibility') return fail(state, '先复采 10 个点，再回答可逆性')
    if (state.samples.length < S1_SAMPLES) return fail(state, '先把 10 个点采完')
    if (op.value === 'yes') {
      return fail(
        state,
        '滤波之后有用信号是干净的，但被滤掉的 13 Hz 永远回不来；如果一开始就不滤波，混叠之后两个频率也分不开。两条路都不可逆。',
      )
    }
    if (op.value === 'partial') {
      return fail(
        state,
        '不是部分可逆：一旦采样发生混叠，或者滤波器把频带切掉，丢失的信息没有任何算法能补回来。',
      )
    }
    return ok({ ...state, revAnswer: op.value, finished: true })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS1(state)
  },

  reference(state) {
    return referenceOf(s1Sampling, state)
  },
}

export function describeS1(state: S1State): SignalView {
  const phases = [
    { title: '采样', detail: '每秒闭合开关 10 次，抓 10 个瞬时值' },
    { title: '诊断', detail: '从采样点测频率，再看能不能分辨' },
    { title: '抗混叠', detail: '采样之前先把高频挡掉' },
    { title: '复采', detail: '用干净的采样点收尾' },
  ]
  const apparent = s1Apparent(state)
  const sub =
    state.phase === 0
      ? state.samples.length / S1_SAMPLES
      : state.phase === 1
        ? (state.guess === null ? 0 : 0.5) + (state.claim === null ? 0 : 0.5)
        : state.phase === 2
          ? state.cutoff === null
            ? 0
            : 1
          : state.samples.length / S1_SAMPLES === 1
            ? state.revAnswer
              ? 1
              : 0.5
            : state.samples.length / S1_SAMPLES / 2

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `采样率 ${state.fs} Hz；两个音：${state.f1} Hz 有用 + ${state.f2} Hz 干扰；已抓 ${state.samples.length}/10 点`,
      },
      { label: '本步输入', value: '按一下开关，闭合一次（t = n / fs）' },
      { label: '输出', value: '一个瞬时值，画成一条竖线' },
      { label: '状态怎么变', value: '时钟往前走一格；点只记录在离散时刻上' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `${S1_SAMPLES} 个采样点，采样率 ${state.fs} Hz` },
      {
        label: '本步输入',
        value:
          state.guess === null
            ? '从候选里选出能穿过这些点的频率'
            : '判断：从采样点能分辨这两个频率吗',
      },
      { label: '输出', value: state.guess === null ? '一个表观频率' : '一个"能/不能"的结论' },
      {
        label: '状态怎么变',
        value: '候选频率里，残差最小的那个就是表观频率；13 Hz 也可能落在同一个点上',
      },
    )
  } else if (state.phase === 2) {
    rule.push(
      {
        label: '当前状态',
        value: `有用信号 ${state.f1} Hz、干扰 ${state.f2} Hz；奈奎斯特 ${nyquist(state.fs)} Hz`,
      },
      { label: '本步输入', value: '选抗混叠滤波器的截止频率，必要时先提高采样率' },
      { label: '输出', value: '进入 ADC 的信号只剩有用频带' },
      { label: '状态怎么变', value: '截止频率必须同时满足：高于有用信号、低于奈奎斯特' },
    )
  } else {
    rule.push(
      {
        label: '当前状态',
        value: `截止 ${state.cutoff} Hz，采样率 ${state.fs} Hz；已复采 ${state.samples.length}/10 点`,
      },
      { label: '本步输入', value: '再次闭合开关，抓干净的瞬时值' },
      { label: '输出', value: '和滤波前的点并排对比' },
      { label: '状态怎么变', value: '抗混叠发生在采样之前；采样之后的任何处理都救不回来' },
    )
  }

  const losses = [
    {
      domain: '时间',
      detail: `每秒只剩 ${state.fs} 个时刻，点与点之间的时间没有数据`,
      tone: 'lost' as const,
    },
    {
      domain: '频率',
      detail:
        state.cutoff === null
          ? `${state.f2} Hz 折回 ${apparent} Hz，和有用信号重叠 —— 无法分辨`
          : `${state.f2} Hz 被滤波器挡在采样之前，永久失去`,
      tone: 'lost' as const,
    },
    {
      domain: '幅度',
      detail: '每个采样点的瞬时幅度是精确保留的',
      tone: 'kept' as const,
    },
  ]

  const doneRevReady = state.phase === 3 && state.samples.length >= S1_SAMPLES

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 4 },
    completed: state.finished,
    revReady: doneRevReady,
    revQuestion: '从复采后的这 10 个点，能重建原来的双音信号吗？',
    revAnswer: state.revAnswer,
    revExplain:
      state.revAnswer === 'no'
        ? '不能。滤波器保住了有用信号，代价是 13 Hz 被永久切除；而不滤波时，混叠让两个频率在采样点上完全重合。区别只在于"丢在采样前"还是"丢在采样后"，丢了就是丢了。'
        : '',
  }
}

export const S1_META: SignalMeta = {
  id: 's1',
  code: 'S1',
  title: '采样与混叠',
  role: '你是一个采样开关',
  intro:
    '你只在一个个瞬间闭合开关，抓一个值。13 Hz 的干扰在 10 Hz 采样下会精确地冒充 3 Hz —— 采样点上它们逐点相同，这不是算错，是信息丢了。',
  minutes: 14,
}
