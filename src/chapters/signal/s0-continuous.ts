/**
 * S0 · 连续信号 —— 你是一台函数求值器。
 *
 * 这一关没有"看波形"这回事：真曲线一开始是藏起来的。
 * 玩家必须先选一个时刻 t，再自己算 A·sin(2πft+φ)，把点放上去。
 * 十次之后才揭开真曲线，让"连续信号是无限密集的"变成一个体感。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { harmonicSum, sineAt, snap } from '../../domains/dsp'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from './common'
import {
  classifyResidual,
  fail,
  formatDegrees,
  num,
  ok,
  probeLoss,
  referenceOf,
  residualText,
} from './common'

export interface S0Point {
  readonly t: number
  readonly value: number
}

export interface S0State extends SignalState {
  /** 振幅 */
  readonly a: number
  /** 频率 Hz */
  readonly f: number
  /** 相位，度 */
  readonly phi: number
  readonly pickedT: number | null
  readonly points: readonly S0Point[]
  /** 参数阶段：0 改频率，1 改相位 */
  readonly paramTask: number
  /** 已加入的奇次谐波 */
  readonly harmonics: readonly number[]
  /** 描这 10 个点时用的曲线参数（后面改参数不影响这份记录） */
  readonly sampledFrom: { readonly f: number; readonly phi: number } | null
  readonly revProbe: ReverseProbe | null
}

export type S0Op =
  | { readonly kind: 'pickTime'; readonly t: number }
  | { readonly kind: 'place'; readonly value: number }
  | { readonly kind: 'setFreq'; readonly value: number }
  | { readonly kind: 'setPhase'; readonly value: number }
  | { readonly kind: 'harmonic'; readonly k: number }
  | { readonly kind: 'reverse' }

export const S0_TARGET_POINTS = 10
export const S0_T_AXIS = Array.from({ length: 21 }, (_, index) => Number((index * 0.05).toFixed(2)))
export const S0_VALUE_STEP = 0.05
export const S0_VALUE_MAX = 2.5
export const S0_TOLERANCE = 0.036
export const S0_MAX_GAP = 0.15
export const S0_MIN_SPAN = 0.8
const TARGET_TIMES = Array.from({ length: S0_TARGET_POINTS }, (_, index) =>
  Number((index * 0.1).toFixed(2)),
)
const ODD_HARMONICS = [3, 5, 7, 9] as const

export function s0TrueValue(state: S0State, t: number): number {
  return sineAt(t, state.f, (state.phi * Math.PI) / 180, state.a)
}

/** 方波逼近的当前波形：基频 4/π，加上玩家已点的奇次谐波 */
export function s0HarmonicWave(state: S0State, count = 240): number[] {
  const terms = [{ k: 1, amplitude: 4 / Math.PI }]
  for (const k of state.harmonics) terms.push({ k, amplitude: 4 / (Math.PI * k) })
  return harmonicSum(count, 2, terms)
}

function makeState(seed: string): S0State {
  const rng = new Rng(`s0:${seed}`)
  const a = Math.round((1 + rng.nextRange(0, 2) * 0.5) * 10) / 10
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    a,
    f: 2,
    phi: 0,
    pickedT: null,
    points: [],
    paramTask: 0,
    harmonics: [],
    sampledFrom: null,
    revProbe: null,
  }
}

function completePoint(state: S0State, t: number, value: number): S0State {
  const points = [...state.points, { t, value }]
  const nextPhase = points.length >= S0_TARGET_POINTS ? 1 : 0
  return {
    ...state,
    points,
    pickedT: null,
    phase: nextPhase,
    sampledFrom: nextPhase === 1 ? { f: state.f, phi: state.phi } : state.sampledFrom,
  }
}

/**
 * 逆回放实验：把这 10 个点用线性插值送回连续时间，再和描点时的曲线逐点比。
 *
 * 插值规则是机器能执行的最朴素的一条：两点之间走直线。如果原始信号真的被这
 * 10 个点"记住"了，插值曲线就该贴在原曲线上；贴不上，说明点与点之间根本没有
 * 数据 —— 差多少，由残差说了算。
 */
export function s0Probe(state: S0State): ReverseProbe {
  const from = state.sampledFrom ?? { f: state.f, phi: state.phi }
  const truth = (t: number) => sineAt(t, from.f, (from.phi * Math.PI) / 180, state.a)
  const points = [...state.points].sort((left, right) => left.t - right.t)
  const first = points[0]
  const last = points[points.length - 1]
  const lo = first ? first.t : 0
  const hi = last ? last.t : 0

  const rebuild = (t: number): number => {
    if (!first || !last) return 0
    if (t <= lo) return first.value
    if (t >= hi) return last.value
    for (let i = 1; i < points.length; i++) {
      const left = points[i - 1] as S0Point
      const right = points[i] as S0Point
      if (t <= right.t + 1e-12) {
        const span = right.t - left.t
        const k = span === 0 ? 0 : (t - left.t) / span
        return left.value + (right.value - left.value) * k
      }
    }
    return last.value
  }

  let maxError = 0
  const step = 0.05
  for (let i = 0; lo + i * step <= hi + 1e-9; i++) {
    const t = Number((lo + i * step).toFixed(2))
    if (t < lo - 1e-9 || t > hi + 1e-9) continue
    maxError = Math.max(maxError, Math.abs(rebuild(t) - truth(t)))
  }

  const relative = state.a === 0 ? 0 : maxError / state.a
  return {
    sent: `${points.length} 个点（间隔 0.1 s，覆盖 ${num(lo)}–${num(hi)} s）`,
    back: `线性插值到 0.05 s 网格，与 f = ${from.f} Hz、φ = ${from.phi}° 的原曲线逐点比`,
    residual: `最大偏差 ${residualText(maxError)}（A 的 ${num(relative * 100, 0)}%）`,
    verdict: classifyResidual(relative, 0.1),
  }
}

function placeError(state: S0State, t: number, value: number): string | null {
  const expected = s0TrueValue(state, t)
  if (Math.abs(value - expected) <= S0_TOLERANCE) return null
  const phaseRad = 2 * Math.PI * state.f * t + (state.phi * Math.PI) / 180
  const sine = Math.sin(phaseRad)
  return [
    `t = ${num(t)} s 处，相位 = 2π·${state.f}·${num(t)} = ${num(phaseRad, 3)} rad（${formatDegrees(phaseRad)} 的等价角）。`,
    `sin = ${num(sine, 3)}，乘振幅 A = ${state.a} 得 ${num(expected, 3)}。`,
    `你放的是 ${num(value)}，差 ${num(Math.abs(value - expected), 3)}。`,
  ].join(' ')
}

export const s0Continuous: Machine<S0State, S0Op, void> = {
  id: 'signal.continuous',

  init(seed: string, _assist: AssistConfig): S0State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) {
      return state.pickedT === null ? [{ kind: 'pickTime' }] : [{ kind: 'place' }]
    }
    if (state.phase === 1) {
      return state.paramTask === 0 ? [{ kind: 'setFreq' }] : [{ kind: 'setPhase' }]
    }
    if (state.phase === 2) return [{ kind: 'harmonic' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      if (state.pickedT === null) {
        const nextT = TARGET_TIMES[state.points.length] ?? 0
        return { kind: 'pickTime', t: nextT }
      }
      return { kind: 'place', value: snap(s0TrueValue(state, state.pickedT), S0_VALUE_STEP) }
    }
    if (state.phase === 1) {
      return state.paramTask === 0 ? { kind: 'setFreq', value: 4 } : { kind: 'setPhase', value: 90 }
    }
    if (state.phase === 2) {
      const next = ODD_HARMONICS.find((k) => !state.harmonics.includes(k))
      return next === undefined ? null : { kind: 'harmonic', k: next }
    }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind === 'pickTime') {
        if (!S0_T_AXIS.includes(op.t)) return fail(state, '这个时刻不在网格上')
        const last = state.points[state.points.length - 1]
        if (last && op.t <= last.t) return fail(state, '按时间从左到右取点：这个时刻在上一张点左边')
        if (last && op.t - last.t > S0_MAX_GAP + 1e-9) {
          return fail(
            state,
            `你从 ${num(last.t)} s 直接跳到 ${num(op.t)} s，中间隔了 ${num(op.t - last.t)} s。连续信号在中间一直在动，这段波形被你跳过了 —— 取点间隔不能超过 ${S0_MAX_GAP} s。`,
          )
        }
        if (state.points.length >= S0_TARGET_POINTS) return fail(state, '点已经够多了')
        return ok({ ...state, pickedT: op.t })
      }
      if (op.kind === 'place') {
        if (state.pickedT === null) return fail(state, '先在时间轴上选一个时刻，再放幅度')
        const message = placeError(state, state.pickedT, op.value)
        if (message) return fail(state, message, state.points.length)
        const next = completePoint(state, state.pickedT, op.value)
        const last = next.points[next.points.length - 1]
        const first = next.points[0]
        if (
          next.points.length === S0_TARGET_POINTS &&
          first &&
          last &&
          last.t - first.t < S0_MIN_SPAN - 1e-9
        ) {
          return fail(
            { ...state, pickedT: null },
            `10 个点只覆盖了 ${num(last.t - first.t)} s，至少要覆盖 ${S0_MIN_SPAN} s（接近两个周期）。撤销几步，把点往后铺开。`,
          )
        }
        return ok(next)
      }
      return fail(state, '现在要做的是取点：先选时刻，再放幅度')
    }

    if (state.phase === 1) {
      if (state.paramTask === 0) {
        if (op.kind !== 'setFreq') return fail(state, '先把频率改到 4 Hz')
        if (op.value === state.f) return fail(state, `频率还是 ${state.f} Hz，没有变`)
        if (op.value !== 4) {
          return fail(
            state,
            `${op.value} Hz 的周期是 ${num(1 / op.value, 3)} s。你要的是"周期减半"：原来 0.5 s，现在应该是 0.25 s，也就是 4 Hz。`,
          )
        }
        return ok({ ...state, f: 4, paramTask: 1 })
      }
      if (op.kind !== 'setPhase') return fail(state, '现在改相位')
      if (op.value === state.phi) return fail(state, `相位还是 ${state.phi}°，没有变`)
      if (op.value !== 90) {
        return fail(
          state,
          `相位就是时间平移。90° 等于四分之一周期；${op.value}° 是 ${num(op.value / 360, 2)} 个周期。`,
        )
      }
      return ok({ ...state, phi: 90, phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'harmonic') return fail(state, '现在往方波里加谐波')
      if (op.k === 1) return fail(state, '基频一直都在，你不需要再加一次')
      if (op.k % 2 === 0) {
        return fail(
          state,
          `${op.k} 次是偶次谐波。方波有半波对称（下半周期是上半周期的反相），偶次项在半个周期上正负相消，所以方波里只有奇次谐波。`,
        )
      }
      if (!ODD_HARMONICS.includes(op.k as (typeof ODD_HARMONICS)[number])) {
        return fail(state, '这一关只加到 9 次谐波')
      }
      if (state.harmonics.includes(op.k)) return fail(state, `${op.k} 次谐波已经加过了`)
      const harmonics = [...state.harmonics, op.k].sort((left, right) => left - right)
      return ok({ ...state, harmonics, phase: harmonics.length >= 4 ? 3 : 2 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: s0Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS0(state)
  },

  reference(state) {
    return referenceOf(s0Continuous, state)
  },
}

export function describeS0(state: S0State): SignalView {
  const phases = [
    { title: '描点', detail: '选时刻、算幅度，放 10 个点' },
    { title: '改参数', detail: '把周期减半，再平移四分之一周期' },
    { title: '谐波', detail: '只加奇次项，逼近方波' },
    { title: '逆回放', detail: '把 10 个点插回连续时间，量残差' },
  ]
  const sub =
    state.phase === 0
      ? state.points.length / S0_TARGET_POINTS
      : state.phase === 1
        ? state.paramTask / 2
        : state.phase === 2
          ? state.harmonics.length / 4
          : state.revProbe
            ? 1
            : 0
  const progress = { done: Math.round((state.phase + sub) * 100) / 100, total: 4 }

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `A = ${state.a}，f = ${state.f} Hz，φ = ${state.phi}°；已取 ${state.points.length}/${S0_TARGET_POINTS} 点`,
      },
      {
        label: '本步输入',
        value:
          state.pickedT === null
            ? '在时间轴上选一个 t（网格 0.05 s）'
            : `t = ${num(state.pickedT)} s`,
      },
      { label: '输出', value: 'x(t) = A·sin(2πft + φ)，放到振幅轴上' },
      { label: '状态怎么变', value: '点按时间从左到右接起来；间隔超过 0.15 s 就算跳过了波形' },
    )
  } else if (state.phase === 1) {
    rule.push(
      {
        label: '当前状态',
        value: `A = ${state.a}，f = ${state.f} Hz，φ = ${state.phi}°；刚描完的 10 个点还留在图上`,
      },
      {
        label: '本步输入',
        value:
          state.paramTask === 0
            ? '把频率改成 4 Hz（周期减半）'
            : '把相位改成 +90°（右移四分之一周期）',
      },
      { label: '输出', value: '整条曲线跟着变，旧点不再落在新曲线上' },
      {
        label: '状态怎么变',
        value: '频率改的是"多快重复"，相位改的是"从哪儿开始"——两件事完全不同',
      },
    )
  } else if (state.phase === 2) {
    const list =
      state.harmonics.length === 0 ? '只有基频' : state.harmonics.map((k) => `${k} 次`).join('、')
    rule.push(
      { label: '当前状态', value: `方波近似：基频 + ${list}` },
      { label: '本步输入', value: '从 3、5、7、9 次里点一个加进来' },
      { label: '输出', value: '波峰变平、边缘变陡；偶次项被拒绝' },
      { label: '状态怎么变', value: '每一项的幅度是 1/k，越高的谐波越小；级数永远加不完' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: '连续信号已经取成 10 个点，又用 4 项谐波近似了方波' },
      { label: '本步输入', value: '按下逆回放：把这 10 个点插回连续时间' },
      { label: '输出', value: '插值曲线与原曲线的逐点残差' },
      { label: '状态怎么变', value: '残差写进信息账本，结论由残差算出来，不靠你选' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '时间',
      detail:
        state.points.length === 0
          ? '还没取点：连续时间仍然是连续的'
          : `连续时间被抽成 ${state.points.length} 个时刻，点与点之间没有数据`,
      tone: state.points.length === 0 ? ('kept' as const) : ('lost' as const),
    },
    {
      domain: '幅度',
      detail: '每个点上的幅度是手算的、没有量化；但只保留了 10 个值',
      tone: 'partial' as const,
    },
  ]
  if (state.harmonics.length > 0) {
    losses.push({
      domain: '频率',
      detail: `方波需要无限多个奇次谐波，你只加了 ${state.harmonics.length} 个 —— 边缘永远差一点`,
      tone: 'lost',
    })
  }
  if (state.revProbe) losses.push(probeLoss(state.revProbe))

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress,
    completed: state.finished,
    revReady: state.phase === 3,
    revProbe: state.revProbe,
    revExplain: state.revProbe
      ? '插值曲线在两点之间偏离原曲线多少，残差就写着多少。连续信号在两点之间可以任意弯折，这 10 个点只是它的 10 次抽样；要把点之间补回来，必须先假设它带限、并且采样足够密 —— 那是下一关的事。'
      : '机器会把这 10 个点线性插值回连续时间，再和描点时的曲线逐点比对，把最大偏差写成残差。',
  }
}

export const S0_META: SignalMeta = {
  id: 's0',
  code: 'S0',
  title: '连续信号',
  role: '你是一台函数求值器',
  intro:
    '公式 x(t) = A·sin(2πft + φ) 不是一张图，是一台机器：给它 t，它吐出幅度。真曲线先藏起来，你亲手把 10 个点放上去。',
  minutes: 10,
}
