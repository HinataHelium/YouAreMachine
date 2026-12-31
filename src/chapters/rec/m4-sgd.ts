/**
 * M4 · 梯度下降 —— 误差朝你脸上来，你就往梯度反方向挪。
 *
 * 当前隐因子 p、q（2 维整数），真实评分 r，学习率 η = 0.1，正则项关掉：
 *   1. 误差 e = r − p·q（整数）；
 *   2. 一步更新：p' = p + η·e·q，q' = q + η·e·p——写四个新分量
 *      （e 和向量都是整数，乘出来的小数是有限位的）。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { dot, sgdStep } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface M4State extends LabState {
  readonly p: readonly number[]
  readonly q: readonly number[]
  readonly rating: number
  readonly error: number | null
  readonly updated: readonly number[] | null
}

export type M4Op =
  | { readonly kind: 'error'; readonly value: number }
  | { readonly kind: 'update'; readonly values: readonly number[] }

export function m4Finished(state: M4State): boolean {
  return state.updated !== null
}

function makeState(seed: string): M4State {
  const rng = new Rng(`m4:${seed}`)
  const p = [1 + rng.nextInt(3), 1 + rng.nextInt(2)]
  const q = [1 + rng.nextInt(3), 1 + rng.nextInt(2)]
  // 让误差不太小：评分往 p·q ± 1..3 靠
  const base = dot(p, q)
  const rating = Math.min(
    5,
    Math.max(1, base + (rng.nextInt(2) === 0 ? 1 : -1) * (1 + rng.nextInt(3))),
  )
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    p,
    q,
    rating,
    error: null,
    updated: null,
  }
}

export function m4Close(a: number, b: number, tolerance = 0.02): boolean {
  return Math.abs(a - b) <= tolerance
}

export const m4Sgd: Machine<M4State, M4Op, void> = {
  id: 'rec.sgd',

  init(seed: string, _assist: AssistConfig): M4State {
    return makeState(seed)
  },

  legal(state) {
    if (m4Finished(state)) return []
    if (state.error === null) return [{ kind: 'error', value: 0 }]
    return [{ kind: 'update', values: [] }]
  },

  expected(state): M4Op | null {
    if (m4Finished(state)) return null
    const step = sgdStep(state.p, state.q, state.rating, 0.1)
    if (state.error === null) return { kind: 'error', value: step.error }
    return { kind: 'update', values: [...step.p2, ...step.q2] }
  },

  step(state, op) {
    if (m4Finished(state)) return fail(state, '这一关已经做完了')
    const step = sgdStep(state.p, state.q, state.rating, 0.1)

    if (state.error === null) {
      if (op.kind !== 'error') return fail(state, '先算误差：e = r − p·q')
      if (op.value !== step.error) {
        return fail(state, '误差 = 真实评分 − 当前点积 p·q。点积先手算，再相减。')
      }
      return ok({ ...state, error: op.value, phase: 1 })
    }

    if (op.kind !== 'update') return fail(state, '现在写四个新分量：p′ 两维、q′ 两维')
    if (op.values.length !== 4) {
      return fail(state, '要写四个数：p′ 的两维 + q′ 的两维，按 p′0 p′1 q′0 q′1 的顺序')
    }
    const expected = [...step.p2, ...step.q2]
    const bad = expected.findIndex((v, i) => !m4Close(op.values[i] as number, v))
    if (bad >= 0) {
      return fail(
        state,
        `第 ${bad + 1} 个分量不对：p′ = p + η·e·q、q′ = q + η·e·p。η·e 是同一个数，先算出来再分别乘对面的向量。`,
      )
    }
    return ok({ ...state, updated: [...op.values], finished: true })
  },

  status(state) {
    return m4Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM4(state)
  },

  reference(state) {
    return referenceOf(m4Sgd, state)
  },
}

export function describeM4(state: M4State): LabView {
  const rule: RuleRow[] = [
    { label: '误差', value: 'e = r − p·q' },
    { label: '更新', value: 'p′ = p + η·e·q；q′ = q + η·e·p（η = 0.1，正则关闭）' },
    { label: '要填', value: '误差（整数）→ 四个新分量（小数，误差 ≤ 0.02）' },
  ]
  const ledger: LedgerRow[] = [
    { label: '当前 p', value: state.p.join(' '), tone: 'observe' },
    { label: '当前 q', value: state.q.join(' '), tone: 'observe' },
    { label: '真实评分 r', value: String(state.rating), tone: 'observe' },
    { label: '误差 e', value: state.error === null ? '—' : String(state.error) },
    {
      label: '新分量（p′0 p′1 q′0 q′1）',
      value: state.updated === null ? '—' : state.updated.map((v) => v.toFixed(1)).join('  '),
    },
  ]
  return {
    phase: m4Finished(state) ? 2 : state.error === null ? 0 : 1,
    phases: [
      { title: '算误差', detail: 'e = r − p·q' },
      { title: '走一步', detail: 'p′、q′ 四个分量' },
    ],
    rule,
    ledger,
    progress: { done: m4Finished(state) ? 2 : state.error === null ? 0 : 1, total: 2 },
    completed: m4Finished(state),
    delegated: state.delegated,
  }
}

export const M4_META: LabMeta = {
  id: 'm4',
  code: 'M4',
  title: '梯度下降',
  role: '你把误差变成一次参数更新',
  intro:
    '先算误差 e = r − p·q，再各走一步：p 加上 η·e 乘 q 的每个分量，q 加上 η·e 乘 p 的每个分量。η = 0.1，正则关闭——乘出来的都是有限位小数，手算到位。',
  minutes: 12,
  series: '推荐算法',
}
