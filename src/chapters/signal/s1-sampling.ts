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
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from './common'
import { classifyResidual, fail, num, ok, probeLoss, referenceOf, residualText } from './common'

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
  /** 分离实验的测量结果：两套分解能不能被这批采样点区分开 */
  readonly demixProbe: ReverseProbe | null
  readonly revProbe: ReverseProbe | null
}

export type S1Op =
  | { readonly kind: 'setRate'; readonly fs: number }
  | { readonly kind: 'tick' }
  | { readonly kind: 'guess'; readonly freq: number }
  | { readonly kind: 'demix' }
  | { readonly kind: 'filter'; readonly cutoff: number | null }
  | { readonly kind: 'reverse' }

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

/** 采样前、未经抗混叠滤波的原始双音信号 */
export function s1RawAt(state: S1State, t: number): number {
  return (
    state.amp1 * Math.sin(2 * Math.PI * state.f1 * t) +
    state.amp2 * Math.sin(2 * Math.PI * state.f2 * t + state.phase2)
  )
}

/**
 * 分离实验：拿两套不同的分解去拟合同一批采样点，看残差能不能把它们区分开。
 *
 *   单音模型：只有表观频率上的一个正弦（幅度、相位待定，用最小二乘解出）
 *   双音模型：3 Hz 有用 + 13 Hz 干扰（原样）
 *
 * 如果两套模型的残差都是数值噪声量级，那么这批采样点根本没有区分它们的能力
 * —— 不是"算不准"，是数据里没有那个信息。
 */
export function s1Demix(state: S1State): ReverseProbe {
  const samples = state.samples
  const fs = state.fs
  const apparent = s1Apparent(state)
  let ss = 0
  let sc = 0
  let cc = 0
  let sx = 0
  let cx = 0
  for (const sample of samples) {
    const s = Math.sin(2 * Math.PI * apparent * sample.t)
    const c = Math.cos(2 * Math.PI * apparent * sample.t)
    ss += s * s
    sc += s * c
    cc += c * c
    sx += s * sample.value
    cx += c * sample.value
  }
  const det = ss * cc - sc * sc
  const ampSin = det === 0 ? 0 : (sx * cc - cx * sc) / det
  const ampCos = det === 0 ? 0 : (cx * ss - sx * sc) / det

  let singleResidual = 0
  let dualResidual = 0
  for (const sample of samples) {
    const single =
      ampSin * Math.sin(2 * Math.PI * apparent * sample.t) +
      ampCos * Math.cos(2 * Math.PI * apparent * sample.t)
    singleResidual = Math.max(singleResidual, Math.abs(sample.value - single))
    dualResidual = Math.max(dualResidual, Math.abs(sample.value - s1RawAt(state, sample.t)))
  }

  const indistinguishable = singleResidual <= 1e-6 && dualResidual <= 1e-6
  return {
    sent: `${samples.length} 个采样点（${fs} Hz，表观 ${apparent} Hz）`,
    back: `分别拟合「单音 ${apparent} Hz」与「${state.f1} Hz + ${state.f2} Hz 双音」`,
    residual: `单音残差 ${residualText(singleResidual)}，双音残差 ${residualText(dualResidual)}`,
    verdict: indistinguishable ? 'no' : 'yes',
  }
}

/**
 * 逆回放实验：把采样点用带限插值（sinc 核）送回连续时间，
 * 再和采样前那条原始双音信号逐点比。
 *
 * 采样点里本来就只剩下 3 Hz 的那一半：不管用什么插值核，13 Hz 的成分
 * 都不可能从点里长回来。差多少，量出来就是残差。
 */
export function s1Probe(state: S1State): ReverseProbe {
  const samples = state.samples
  const fs = state.fs
  const rebuild = (t: number): number => {
    let sum = 0
    for (let n = 0; n < samples.length; n++) {
      const x = (t - n / fs) * fs
      const sinc = Math.abs(x) < 1e-12 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)
      sum += (samples[n] as S1Sample).value * sinc
    }
    return sum
  }

  let maxError = 0
  let worstAt = 0
  const step = 0.05
  // 只用采样点覆盖范围的内段，避开两端被截断的 sinc 涟漪
  const lo = Math.min(0.35, (samples.length - 1) / fs / 2)
  const hi = (samples.length - 1) / fs - lo
  for (let t = lo; t <= hi + 1e-9; t += step) {
    const error = Math.abs(rebuild(t) - s1RawAt(state, t))
    if (error > maxError) {
      maxError = error
      worstAt = t
    }
  }

  const peak = state.amp1 + state.amp2
  const relative = peak === 0 ? 0 : maxError / peak
  return {
    sent: `${samples.length} 个采样点（${fs} Hz，截止 ${state.cutoff ?? '关'} Hz）`,
    back: 'sinc 带限插值回连续时间，与未滤波的双音原信号逐点比',
    residual: `最大偏差 ${residualText(maxError)} @ t = ${num(worstAt)} s（双音峰值的 ${num(relative * 100, 0)}%）`,
    verdict: classifyResidual(relative, 0.1),
  }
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
    demixProbe: null,
    revProbe: null,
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
      return state.guess === null ? [{ kind: 'guess' }] : [{ kind: 'demix' }]
    }
    if (state.phase === 2) return [{ kind: 'setRate' }, { kind: 'filter' }]
    return state.samples.length < S1_SAMPLES ? [{ kind: 'tick' }] : [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      if (state.samples.length >= S1_SAMPLES) return null
      return { kind: 'tick' }
    }
    if (state.phase === 1) {
      if (state.guess === null) return { kind: 'guess', freq: s1Apparent(state) }
      return { kind: 'demix' }
    }
    if (state.phase === 2) {
      if (state.fs < 2 * state.f1) return { kind: 'setRate', fs: 10 }
      return { kind: 'filter', cutoff: 4 }
    }
    if (state.samples.length < S1_SAMPLES) return { kind: 'tick' }
    return { kind: 'reverse' }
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
        return ok({ ...state, fs: op.fs, samples: [], guess: null, demixProbe: null })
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
      if (op.kind !== 'demix') return fail(state, '先测频率，再跑分离实验')
      if (state.guess === null) return fail(state, '先测出表观频率，再做分离实验')
      return ok({ ...state, demixProbe: s1Demix(state), phase: 2 })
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
    if (op.kind !== 'reverse') return fail(state, '先复采 10 个点，再做逆回放')
    if (state.samples.length < S1_SAMPLES) return fail(state, '先把 10 个点采完')
    return ok({ ...state, revProbe: s1Probe(state), finished: true })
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
    { title: '诊断', detail: '从采样点测频率，再跑一次分离实验' },
    { title: '抗混叠', detail: '采样之前先把高频挡掉' },
    { title: '逆回放', detail: '把复采的点插回连续时间，量残差' },
  ]
  const apparent = s1Apparent(state)
  const sub =
    state.phase === 0
      ? state.samples.length / S1_SAMPLES
      : state.phase === 1
        ? (state.guess === null ? 0 : 0.5) + (state.demixProbe === null ? 0 : 0.5)
        : state.phase === 2
          ? state.cutoff === null
            ? 0
            : 1
          : state.samples.length / S1_SAMPLES === 1
            ? state.revProbe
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
            : '按下分离实验：用单音 / 双音两套模型拟合同一批点',
      },
      {
        label: '输出',
        value:
          state.guess === null
            ? '一个表观频率'
            : `两套模型的残差（${state.demixProbe?.residual ?? '待测'}）`,
      },
      {
        label: '状态怎么变',
        value: '候选频率里，残差最小的那个就是表观频率；两套模型残差都是噪声量级，就说明分不开',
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

  const losses: LossEntry[] = [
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
  if (state.demixProbe) {
    losses.push({
      domain: '可分辨性',
      detail: `分离实验：${state.demixProbe.residual} —— 单音和双音给的是同一批点`,
      tone: 'lost',
    })
  }
  if (state.revProbe) losses.push(probeLoss(state.revProbe))

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 4 },
    completed: state.finished,
    revReady: doneRevReady,
    revProbe: state.revProbe,
    revExplain: state.revProbe
      ? `采样点里只有 ${state.f1} Hz 那一半：${state.f2} Hz 被截止 ${state.cutoff} Hz 的滤波器挡在采样之前，永远回不来；如果一开始不滤波，它在 ${state.fs} Hz 采样下折回 ${apparent} Hz，和有用信号在采样点上逐点重合，同样分不开。区别只是"丢在采样前"还是"丢在采样后"——残差量到的正是丢掉的那一层。`
      : '机器会把复采的 10 个点用 sinc 核插回连续时间，再和采样前那条未滤波的双音信号逐点比，残差就是被永久挡掉的那部分。',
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
