/**
 * V1 · 共振峰 —— 你是一台二阶声道共振器。
 *
 * 声道的一对共轭极点 z = r·e^(±jθ) 写进差分方程：
 *   y[n] = x[n] + c1·y[n−1] + c2·y[n−2]，c1 = 2r·cosθ，c2 = −r²。
 * 玩家从寄存器里的 c1、c2 反推极点半径 r、极点角 θ、共振峰频率 F = θ·fs/360°，
 * 再逐拍把冲激响应 y[0..5] 算出来。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { resonatorFromPole, resonatorResponse } from '../../domains/speech'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from '../signal/common'
import {
  classifyResidual,
  fail,
  num,
  ok,
  probeLoss,
  referenceOf,
  residualText,
} from '../signal/common'

export const V1_FS = 8000
export const V1_IMPULSE_LENGTH = 6
export const V1_COS_TABLE: readonly { readonly deg: number; readonly cos: string }[] = [
  { deg: 0, cos: '1' },
  { deg: 30, cos: '0.8660' },
  { deg: 45, cos: '0.7071' },
  { deg: 60, cos: '0.5' },
  { deg: 90, cos: '0' },
  { deg: 120, cos: '−0.5' },
  { deg: 135, cos: '−0.7071' },
  { deg: 150, cos: '−0.8660' },
  { deg: 180, cos: '−1' },
]

const THETAS = [45, 90, 135] as const
const RADII = [0.7, 0.8, 0.9] as const

export interface V1State extends SignalState {
  readonly thetaDeg: number
  readonly r: number
  readonly c1: number
  readonly c2: number
  readonly radius: number | null
  readonly angleDeg: number | null
  readonly formantHz: number | null
  readonly impulse: readonly number[] | null
  readonly revProbe: ReverseProbe | null
}

export type V1Op =
  | { readonly kind: 'radius'; readonly value: number }
  | { readonly kind: 'angle'; readonly value: number }
  | { readonly kind: 'formant'; readonly value: number }
  | { readonly kind: 'impulse'; readonly values: readonly number[] }
  | { readonly kind: 'reverse' }

export function v1Impulse(state: V1State): number[] {
  return resonatorResponse({ c1: state.c1, c2: state.c2 }, 64)
}

/**
 * 逆回放：从冲激响应前三个样本反解系数（y[0]=1 ⇒ c1=y[1]，c2=y[2]−c1·y[1]），
 * 再用反解出的系数重建 64 点响应，逐点比对。
 */
export function v1Probe(state: V1State): ReverseProbe {
  const y = v1Impulse(state)
  const c1 = y[1] as number
  const c2 = (y[2] as number) - c1 * (y[1] as number)
  const rebuilt = resonatorResponse({ c1, c2 }, y.length)
  let error = 0
  let peak = 0
  for (let i = 0; i < y.length; i++) {
    error = Math.max(error, Math.abs((rebuilt[i] as number) - (y[i] as number)))
    peak = Math.max(peak, Math.abs(y[i] as number))
  }
  const relative = peak === 0 ? 0 : error / peak
  return {
    sent: `${y.length} 点冲激响应`,
    back: '由 y[0]=1、y[1]、y[2] 反解 c1 = y[1]、c2 = y[2] − c1·y[1]，再重建 64 点响应',
    residual: `最大偏差 ${residualText(error)}（峰值的 ${num(relative * 100, 4)}%）`,
    verdict: classifyResidual(relative, 0.01),
  }
}

function makeState(seed: string): V1State {
  const rng = new Rng(`v1:${seed}`)
  const thetaDeg = rng.pick(THETAS)
  const r = rng.pick(RADII)
  const coeffs = resonatorFromPole(r, thetaDeg)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    thetaDeg,
    r,
    c1: coeffs.c1,
    c2: coeffs.c2,
    radius: null,
    angleDeg: null,
    formantHz: null,
    impulse: null,
    revProbe: null,
  }
}

export const v1Formants: Machine<V1State, V1Op, void> = {
  id: 'speech.formants',

  init(seed: string, _assist: AssistConfig): V1State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'radius' }]
    if (state.phase === 1) return [{ kind: 'angle' }]
    if (state.phase === 2) return [{ kind: 'formant' }]
    if (state.phase === 3) return [{ kind: 'impulse' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) return { kind: 'radius', value: state.r }
    if (state.phase === 1) return { kind: 'angle', value: state.thetaDeg }
    if (state.phase === 2) return { kind: 'formant', value: (state.thetaDeg * V1_FS) / 360 }
    if (state.phase === 3) {
      return { kind: 'impulse', values: v1Impulse(state).slice(0, V1_IMPULSE_LENGTH) }
    }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'radius') return fail(state, '现在先求极点半径 r')
      if (Math.abs(op.value - state.r) > 0.005) {
        return fail(state, `寄存器里 c2 = ${state.c2}。二阶反馈系数是 c2 = −r²，所以 r = √(−c2)。`)
      }
      return ok({ ...state, radius: state.r, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'angle') return fail(state, '现在先求极点角 θ')
      if (Math.abs(op.value - state.thetaDeg) > 1e-6) {
        return fail(
          state,
          `c1 = 2r·cosθ，所以 cosθ = c1 / (2r) = ${num(state.c1 / (2 * state.r), 4)}。在余弦表里找这个值对应的角度。`,
        )
      }
      return ok({ ...state, angleDeg: state.thetaDeg, phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'formant') return fail(state, '现在算共振峰频率')
      const expected = (state.thetaDeg * V1_FS) / 360
      if (Math.abs(op.value - expected) > 1) {
        return fail(
          state,
          `极点角 θ = ${state.thetaDeg}° 是绕单位圆一周的比例：F = θ/360° · fs，fs = ${V1_FS} Hz。`,
        )
      }
      return ok({ ...state, formantHz: expected, phase: 3 })
    }

    if (state.phase === 3) {
      if (op.kind !== 'impulse')
        return fail(state, `现在逐拍算冲激响应 y[0..${V1_IMPULSE_LENGTH - 1}]`)
      const expected = v1Impulse(state).slice(0, V1_IMPULSE_LENGTH)
      if (op.values.length !== expected.length) {
        return fail(state, `要写 ${V1_IMPULSE_LENGTH} 个数：y[0] 到 y[${V1_IMPULSE_LENGTH - 1}]。`)
      }
      for (let i = 0; i < expected.length; i++) {
        if (Math.abs((op.values[i] as number) - (expected[i] as number)) > 2e-3) {
          return fail(
            state,
            `y[${i}] 不对。递推式：y[n] = c1·y[n−1] + c2·y[n−2]，冲激输入下 y[0] = 1、y[−1] = y[−2] = 0。`,
          )
        }
      }
      return ok({ ...state, impulse: [...expected], phase: 4 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: v1Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeV1(state)
  },

  reference(state) {
    return referenceOf(v1Formants, state)
  },
}

export function describeV1(state: V1State): SignalView {
  const phases = [
    { title: '极点半径', detail: '由 c2 = −r² 求 r' },
    { title: '极点角', detail: '由 c1 = 2r·cosθ 查余弦表' },
    { title: '共振峰', detail: 'F = θ/360° · fs' },
    { title: '冲激响应', detail: '逐拍递推 y[0..5]' },
    { title: '逆回放', detail: '由响应反解系数并重建' },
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
      { label: '当前状态', value: `共振器寄存器：c1 = ${state.c1}，c2 = ${state.c2}` },
      { label: '本步输入', value: '手写极点半径 r' },
      { label: '输出', value: '一个正小数' },
      { label: '状态怎么变', value: 'c2 = −r² ⇒ r = √(−c2)' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `已求得 r = ${state.radius}` },
      { label: '本步输入', value: '手写极点角 θ（度）' },
      { label: '输出', value: '角度' },
      { label: '状态怎么变', value: 'cosθ = c1 / (2r)，在余弦表里查' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `极点角 θ = ${state.angleDeg}°` },
      { label: '本步输入', value: `手写共振峰频率 F（fs = ${V1_FS} Hz）` },
      { label: '输出', value: 'Hz' },
      { label: '状态怎么变', value: 'F = θ / 360° · fs' },
    )
  } else if (state.phase === 3) {
    rule.push(
      { label: '当前状态', value: `F = ${state.formantHz} Hz` },
      { label: '本步输入', value: `手写 y[0]..y[${V1_IMPULSE_LENGTH - 1}]（冲激输入）` },
      { label: '输出', value: `${V1_IMPULSE_LENGTH} 个样本` },
      { label: '状态怎么变', value: 'y[n] = c1·y[n−1] + c2·y[n−2]，y[0] = 1' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: `冲激响应已写出前 ${V1_IMPULSE_LENGTH} 拍` },
      { label: '本步输入', value: '由 y[0..2] 反解 c1、c2，再重建 64 点' },
      { label: '输出', value: '重建残差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '共振峰',
      detail: `极点的角度就是共振峰：θ = ${state.thetaDeg}° 对应 F = θ/360°·fs；半径 r 越接近 1，峰越尖`,
      tone: 'kept',
    },
    {
      domain: '阻尼',
      detail: `半径 r = √(−c2) 决定衰减快慢；冲激响应按 r^n 衰减`,
      tone: 'kept',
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
      ? '冲激响应和差分系数是一一对应的：前三个样本时域就能反解出 c1、c2，重建 64 点残差为浮点噪声。没有量化、没有丢样本时，这个声道模型精确可逆。'
      : '机器从冲激响应前三个样本反解 c1、c2，再重建 64 点响应，和原响应逐点比。',
  }
}

export const V1_META: SignalMeta = {
  id: 'v1',
  code: 'V1',
  title: '共振峰',
  role: '你是一台二阶声道共振器',
  intro:
    '声道像一对共轭极点：半径 r 决定衰减，角度 θ 决定共振峰频率。寄存器里只有 c1、c2 两个系数，把自己拆开：求 r、查 θ、算共振峰，再逐拍把冲激响应算出来。',
  minutes: 14,
  series: '信号世界 · 语音处理',
}
