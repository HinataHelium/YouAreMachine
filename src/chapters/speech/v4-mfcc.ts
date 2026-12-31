/**
 * V4 · MFCC —— 你是一台倒谱系数计算器。
 *
 * 一帧语音 → 功率谱 → 8 个 Mel 频带能量 → 取自然对数 → DCT-II。
 * DCT 把 8 个 log-mel 能量压成倒谱系数：
 *   c[m] = Σ_{k=0..7} x[k]·cos(π·m·(k+0.5)/8)
 * 玩家亲手取 8 个对数、再按三角表算出 c0、c1、c2。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { dct2, filterbankEnergies, idct2, melFilterbank, powerSpectrum } from '../../domains/speech'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from '../signal/common'
import { classifyResidual, fail, num, ok, probeLoss, referenceOf } from '../signal/common'
import { toneFrame } from './v3-mel'

export const V4_FS = 8000
export const V4_N = 64
export const V4_BANDS = 8
export const V4_KEEP = 3
/** DCT-II 余弦基表：m = 1、2 两行，k = 0..7 */
export const V4_DCT_TABLE: readonly { readonly order: number; readonly cos: readonly number[] }[] =
  [
    {
      order: 1,
      cos: Array.from({ length: V4_BANDS }, (_, k) =>
        Number(Math.cos((Math.PI * 1 * (k + 0.5)) / V4_BANDS).toFixed(4)),
      ),
    },
    {
      order: 2,
      cos: Array.from({ length: V4_BANDS }, (_, k) =>
        Number(Math.cos((Math.PI * 2 * (k + 0.5)) / V4_BANDS).toFixed(4)),
      ),
    },
  ]

export interface V4State extends SignalState {
  readonly frame: readonly number[]
  readonly logEnergies: readonly number[] | null
  readonly c0: number | null
  readonly c1: number | null
  readonly c2: number | null
  readonly revProbe: ReverseProbe | null
}

export type V4Op =
  | { readonly kind: 'logs'; readonly values: readonly number[] }
  | { readonly kind: 'c0'; readonly value: number }
  | { readonly kind: 'c1'; readonly value: number }
  | { readonly kind: 'c2'; readonly value: number }
  | { readonly kind: 'reverse' }

export function v4Energies(state: V4State): number[] {
  return filterbankEnergies(
    powerSpectrum(state.frame),
    melFilterbank(V4_FS, V4_N, V4_BANDS).filters,
  )
}

export function v4LogEnergies(state: V4State): number[] {
  return v4Energies(state).map((value) => Math.log(Math.max(value, 1e-12)))
}

export function v4Coefficients(state: V4State): number[] {
  return dct2(v4LogEnergies(state), V4_BANDS)
}

/**
 * 逆回放：只用前 3 个系数 c0..c2 做 IDCT，重建 8 个 log-mel 能量，
 * 与原 log-mel 序列逐带比。丢掉的 c3..c7 是细节，mel 折叠又压平了带内结构。
 */
export function v4Probe(state: V4State): ReverseProbe {
  const logs = v4LogEnergies(state)
  const coeffs = v4Coefficients(state).slice(0, V4_KEEP)
  const rebuilt = idct2(coeffs, V4_BANDS)
  let error = 0
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (let k = 0; k < V4_BANDS; k++) {
    error = Math.max(error, Math.abs((rebuilt[k] as number) - (logs[k] as number)))
    min = Math.min(min, logs[k] as number)
    max = Math.max(max, logs[k] as number)
  }
  const spread = max - min
  const relative = spread === 0 ? 0 : error / spread
  return {
    sent: `前 ${V4_KEEP} 个 MFCC 系数 c0..c${V4_KEEP - 1}`,
    back: `IDCT 重建 ${V4_BANDS} 个 log-mel 能量，与原序列逐带比`,
    residual: `最大偏差 ${num(error, 3)}（log-mel 动态范围的 ${num(relative * 100, 0)}%）`,
    verdict: classifyResidual(relative, 0.5),
  }
}

function makeState(seed: string): V4State {
  // 用独立的随机流造帧，保证 V4 的帧与 V3 不共用同一条流
  const rng = new Rng(`v4:${seed}`)
  const frame = toneFrame(`v4:${seed}:${rng.nextInt(997)}`)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    frame,
    logEnergies: null,
    c0: null,
    c1: null,
    c2: null,
    revProbe: null,
  }
}

export const v4Mfcc: Machine<V4State, V4Op, void> = {
  id: 'speech.mfcc',

  init(seed: string, _assist: AssistConfig): V4State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'logs' }]
    if (state.phase === 1) return [{ kind: 'c0' }]
    if (state.phase === 2) return [{ kind: 'c1' }]
    if (state.phase === 3) return [{ kind: 'c2' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) return { kind: 'logs', values: v4LogEnergies(state) }
    const coeffs = v4Coefficients(state)
    if (state.phase === 1) return { kind: 'c0', value: coeffs[0] as number }
    if (state.phase === 2) return { kind: 'c1', value: coeffs[1] as number }
    if (state.phase === 3) return { kind: 'c2', value: coeffs[2] as number }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'logs') return fail(state, '现在取 8 个频带能量的自然对数')
      const expected = v4LogEnergies(state)
      if (op.values.length !== V4_BANDS) {
        return fail(state, `有 ${V4_BANDS} 个频带：E_0..E_${V4_BANDS - 1}，逐个取自然对数。`)
      }
      for (let k = 0; k < V4_BANDS; k++) {
        if (Math.abs((op.values[k] as number) - (expected[k] as number)) > 0.01) {
          return fail(
            state,
            `第 ${k} 个频带：对数取自然对数 ln(E_k)，不是常用对数；E_${k} 见频带能量表。`,
          )
        }
      }
      return ok({ ...state, logEnergies: [...expected], phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'c0') return fail(state, '现在算 c0')
      const expected = v4Coefficients(state)[0] as number
      if (Math.abs(op.value - expected) > 0.12) {
        return fail(
          state,
          `c0 = Σ_{k=0..${V4_BANDS - 1}} x[k]·cos(0) = 8 个 log 能量直接相加。用你刚才写出的对数逐个加。`,
        )
      }
      return ok({ ...state, c0: expected, phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'c1') return fail(state, '现在算 c1')
      const expected = v4Coefficients(state)[1] as number
      if (Math.abs(op.value - expected) > 0.12) {
        return fail(
          state,
          `c1 = Σ x[k]·cos(π(k+0.5)/8)。余弦基表在下面；8 项带符号相加，注意 cos 为负的 k。`,
        )
      }
      return ok({ ...state, c1: expected, phase: 3 })
    }

    if (state.phase === 3) {
      if (op.kind !== 'c2') return fail(state, '现在算 c2')
      const expected = v4Coefficients(state)[2] as number
      if (Math.abs(op.value - expected) > 0.12) {
        return fail(state, `c2 = Σ x[k]·cos(2π(k+0.5)/8)。查 m = 2 那一行余弦值再乘加。`)
      }
      return ok({ ...state, c2: expected, phase: 4 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: v4Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeV4(state)
  },

  reference(state) {
    return referenceOf(v4Mfcc, state)
  },
}

export function describeV4(state: V4State): SignalView {
  const phases = [
    { title: '取对数', detail: '8 个频带能量逐个取 ln' },
    { title: 'c0', detail: 'Σ x[k]（m = 0）' },
    { title: 'c1', detail: 'Σ x[k]·cos(π(k+0.5)/8)' },
    { title: 'c2', detail: 'Σ x[k]·cos(2π(k+0.5)/8)' },
    { title: '逆回放', detail: 'c0..c2 做 IDCT 重建 log-mel' },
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
      { label: '当前状态', value: `${V4_BANDS} 个 Mel 频带能量已经算好（见下表）` },
      { label: '本步输入', value: `手写 ${V4_BANDS} 个 ln(E_k)` },
      { label: '输出', value: `${V4_BANDS} 个小对数` },
      { label: '状态怎么变', value: 'x[k] = ln(E_k)，取自然对数' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `${V4_BANDS} 个 log 能量已写出` },
      { label: '本步输入', value: '手写 c0' },
      { label: '输出', value: '一个系数' },
      { label: '状态怎么变', value: 'c[m] = Σ x[k]·cos(π·m·(k+0.5)/M)，m = 0' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `c0 = ${num(state.c0 as number, 3)}` },
      { label: '本步输入', value: '手写 c1' },
      { label: '输出', value: '一个系数' },
      { label: '状态怎么变', value: '查 m = 1 余弦表，乘加 8 项' },
    )
  } else if (state.phase === 3) {
    rule.push(
      { label: '当前状态', value: `c1 = ${num(state.c1 as number, 3)}` },
      { label: '本步输入', value: '手写 c2' },
      { label: '输出', value: '一个系数' },
      { label: '状态怎么变', value: '查 m = 2 余弦表，乘加 8 项' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: '前 3 个 MFCC 系数 c0、c1、c2 已写出' },
      { label: '本步输入', value: `只用 c0..c${V4_KEEP - 1} 做 IDCT 重建 log-mel` },
      { label: '输出', value: '与原始 log-mel 的最大偏差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '包络',
      detail: '前几个倒谱系数描述频谱包络的整体形状（声道），后面的系数才是细节',
      tone: 'kept',
    },
    {
      domain: '细节',
      detail: '只留 c0..c2 等于截断倒谱，再叠上 Mel 滤波器组的带内折叠，高频细节回不来',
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
      ? `c0..c2 保住了 log-mel 的粗略形状，但被截掉的 c3..c7 正是带内细节；同时 Mel 折叠本身也压平了频谱 —— 部分可逆。`
      : `机器只用 c0..c${V4_KEEP - 1} 做 IDCT，重建 ${V4_BANDS} 个 log-mel 能量，和原始序列逐带比。`,
  }
}

export const V4_META: SignalMeta = {
  id: 'v4',
  code: 'V4',
  title: 'MFCC',
  role: '你是一台倒谱系数计算器',
  intro:
    '一帧语音 → 功率谱 → 8 个 Mel 频带能量 → 取自然对数 → DCT-II。亲手把 8 个对数算出来，再按余弦基表做三次乘加得到 c0、c1、c2——这就是 MFCC 的前三个系数。',
  minutes: 18,
  series: '信号世界 · 语音处理',
}
