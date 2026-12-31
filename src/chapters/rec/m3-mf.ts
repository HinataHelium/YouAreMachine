/**
 * M3 · 矩阵分解 —— 隐因子就是两个向量的点积。
 *
 * 用户 u 的隐因子 p（2 维整数）、物品 i 的隐因子 q（2 维整数）、
 * 全局均值 μ、用户偏置 b_u、物品偏置 b_i 全部摆在台面上：
 *   1. 点积 p·q（整数）；
 *   2. 预测 = μ + b_u + b_i + p·q（整数）；
 *   3. 误差 = 真实评分 − 预测（整数，可能是负的）。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { dot, mfPredict } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface M3State extends LabState {
  readonly p: readonly number[]
  readonly q: readonly number[]
  readonly mu: number
  readonly bu: number
  readonly bi: number
  readonly rating: number
  readonly values: readonly number[]
}

export type M3Op = { readonly kind: 'value'; readonly key: M3Key; readonly value: number }

export const M3_KEYS = ['dot', 'pred', 'err'] as const
export type M3Key = (typeof M3_KEYS)[number]

export function m3Finished(state: M3State): boolean {
  return state.values.length >= M3_KEYS.length
}

function makeState(seed: string): M3State {
  const rng = new Rng(`m3:${seed}`)
  const p = [1 + rng.nextInt(3), rng.nextInt(4)]
  const q = [1 + rng.nextInt(2), 1 + rng.nextInt(3)]
  const rating = 1 + rng.nextInt(5)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    p,
    q,
    mu: rng.nextInt(3),
    bu: rng.nextInt(3) - 1,
    bi: rng.nextInt(3) - 1,
    rating,
    values: [],
  }
}

export function m3Expected(state: M3State): readonly number[] {
  const pred = mfPredict(state.p, state.q, state.mu, state.bu, state.bi)
  return [dot(state.p, state.q), pred, state.rating - pred]
}

export const m3Mf: Machine<M3State, M3Op, void> = {
  id: 'rec.mf',

  init(seed: string, _assist: AssistConfig): M3State {
    return makeState(seed)
  },

  legal(state) {
    if (m3Finished(state)) return []
    const key = M3_KEYS[state.values.length] as M3Key
    return [{ kind: 'value', key, value: 0 }]
  },

  expected(state): M3Op | null {
    if (m3Finished(state)) return null
    const key = M3_KEYS[state.values.length] as M3Key
    return { kind: 'value', key, value: m3Expected(state)[state.values.length] as number }
  },

  step(state, op) {
    if (m3Finished(state)) return fail(state, '这一关已经做完了')
    if (op.kind !== 'value') return fail(state, '写出当前问的那个数')
    const key = M3_KEYS[state.values.length] as M3Key
    const expected = m3Expected(state)[state.values.length] as number
    if (op.key !== key) return fail(state, '顺序是：点积 → 预测 → 误差')
    if (op.value !== expected) {
      const message: Record<M3Key, string> = {
        dot: '点积 = 两个二维向量逐位相乘再求和。',
        pred: '预测 = μ + b_u + b_i + 点积。三个偏置是带符号的整数，看清正负。',
        err: '误差 = 真实评分 − 预测。可能是负数。',
      }
      return fail(state, message[key])
    }
    const values = [...state.values, op.value]
    return ok({ ...state, values, finished: values.length >= M3_KEYS.length, phase: values.length })
  },

  status(state) {
    return m3Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM3(state)
  },

  reference(state) {
    return referenceOf(m3Mf, state)
  },
}

export function describeM3(state: M3State): LabView {
  const rule: RuleRow[] = [
    { label: '预测公式', value: 'pred = μ + b_u + b_i + p·q' },
    { label: '误差', value: 'err = 真实评分 − pred（可为负）' },
    { label: '要填', value: '点积 → 预测 → 误差，全是整数' },
  ]
  const labels: Record<M3Key, string> = { dot: '点积', pred: '预测', err: '误差' }
  const ledger: LedgerRow[] = [
    { label: 'p（用户隐因子）', value: state.p.join(' '), tone: 'observe' },
    { label: 'q（物品隐因子）', value: state.q.join(' '), tone: 'observe' },
    {
      label: '偏置',
      value: `μ=${state.mu}  b_u=${state.bu}  b_i=${state.bi}`,
      tone: 'observe',
    },
    { label: '真实评分', value: String(state.rating), tone: 'observe' },
    {
      label: '已填',
      value:
        state.values.length === 0
          ? '—'
          : state.values.map((v, i) => `${labels[M3_KEYS[i] as M3Key]}=${v}`).join('  '),
    },
  ]
  return {
    phase: state.values.length,
    phases: [
      { title: '点积', detail: 'p·q' },
      { title: '预测', detail: 'μ + b_u + b_i + 点积' },
      { title: '误差', detail: '真实评分 − 预测' },
    ],
    rule,
    ledger,
    progress: { done: state.values.length, total: M3_KEYS.length },
    completed: m3Finished(state),
    delegated: state.delegated,
  }
}

export const M3_META: LabMeta = {
  id: 'm3',
  code: 'M3',
  title: '矩阵分解',
  role: '你是一台只会点积的预测器',
  intro:
    '隐因子不是玄学：预测 = 全局均值 + 用户偏置 + 物品偏置 + 两个隐因子向量的点积。点积、预测、误差三步全是整数，误差可能是负的——评分比预测差的时候它就是负的。',
  minutes: 10,
  series: '推荐算法',
}
