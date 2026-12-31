/**
 * M5 · BPR —— 排序学习只要求正样本排在负样本前面。
 *
 * 用户隐因子 p，正物品向量 q_i、负物品向量 q_j（都是 2 维整数）：
 *   1. x = p·(q_i − q_j)（整数，本关保证落在 −2..2）；
 *   2. w = σ(x)——查界面上的 σ 表（整数点的 sigmoid，保留两位）；
 *   3. 一步更新（η = 0.1）：
 *      p′ = p + η·(1−w)·(q_i − q_j)
 *      q_i′ = q_i + η·(1−w)·p
 *      q_j′ = q_j − η·(1−w)·p
 *      写六个新分量。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { bprStep } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface M5State extends LabState {
  readonly p: readonly number[]
  readonly qi: readonly number[]
  readonly qj: readonly number[]
  readonly x: number | null
  readonly w: number | null
  readonly updated: readonly number[] | null
}

export type M5Op =
  | { readonly kind: 'x'; readonly value: number }
  | { readonly kind: 'w'; readonly value: number }
  | { readonly kind: 'update'; readonly values: readonly number[] }

export function m5Finished(state: M5State): boolean {
  return state.updated !== null
}

/** 整数点的 sigmoid，界面按 ROM 表给出（两位小数） */
export const M5_SIGMOID_TABLE: readonly { readonly x: number; readonly w: number }[] = [
  { x: -2, w: 0.12 },
  { x: -1, w: 0.27 },
  { x: 0, w: 0.5 },
  { x: 1, w: 0.73 },
  { x: 2, w: 0.88 },
]

function makeState(seed: string): M5State {
  const rng = new Rng(`m5:${seed}`)
  for (let attempt = 0; attempt < 200; attempt++) {
    const p = [rng.nextInt(3), rng.nextInt(3)]
    const d0 = rng.nextInt(5) - 2
    const d1 = rng.nextInt(5) - 2
    const x = p[0]! * d0 + p[1]! * d1
    if (Math.abs(x) > 2) continue
    const qi = [1 + rng.nextInt(2), 1 + rng.nextInt(2)]
    const qj = [qi[0]! - d0, qi[1]! - d1]
    return {
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
      p,
      qi,
      qj,
      x: null,
      w: null,
      updated: null,
    }
  }
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    p: [1, 1],
    qi: [2, 1],
    qj: [1, 2],
    x: null,
    w: null,
    updated: null,
  }
}

export const m5Bpr: Machine<M5State, M5Op, void> = {
  id: 'rec.bpr',

  init(seed: string, _assist: AssistConfig): M5State {
    return makeState(seed)
  },

  legal(state) {
    if (m5Finished(state)) return []
    if (state.x === null) return [{ kind: 'x', value: 0 }]
    if (state.w === null) return [{ kind: 'w', value: 0 }]
    return [{ kind: 'update', values: [] }]
  },

  expected(state): M5Op | null {
    if (m5Finished(state)) return null
    const step = bprStep(state.p, state.qi, state.qj, 0.1)
    if (state.x === null) return { kind: 'x', value: step.x }
    if (state.w === null) return { kind: 'w', value: step.w }
    return { kind: 'update', values: [...step.p2, ...step.qi2, ...step.qj2] }
  },

  step(state, op) {
    if (m5Finished(state)) return fail(state, '这一关已经做完了')
    const step = bprStep(state.p, state.qi, state.qj, 0.1)

    if (state.x === null) {
      if (op.kind !== 'x') return fail(state, '先算 x = p·(q_i − q_j)')
      if (op.value !== step.x) {
        return fail(state, 'x = 点积：先把 q_i − q_j 逐维相减，再和 p 逐位相乘求和。')
      }
      return ok({ ...state, x: op.value, phase: 1 })
    }

    if (state.w === null) {
      if (op.kind !== 'w') return fail(state, '查 σ 表写出 w（两位小数）')
      if (Math.abs(op.value - step.w) > 0.02) {
        return fail(state, 'w = σ(x)，查界面上的 σ 表（x 是整数，表给到两位小数）。')
      }
      return ok({ ...state, w: op.value, phase: 2 })
    }

    if (op.kind !== 'update') return fail(state, '最后写六个新分量：p′、q_i′、q_j′ 各两维')
    if (op.values.length !== 6) {
      return fail(state, '要写六个数，按 p′0 p′1 q_i′0 q_i′1 q_j′0 q_j′1 的顺序')
    }
    const expected = [...step.p2, ...step.qi2, ...step.qj2]
    const bad = expected.findIndex((v, i) => Math.abs((op.values[i] as number) - v) > 0.05)
    if (bad >= 0) {
      return fail(
        state,
        `第 ${bad + 1} 个分量不对：g = η·(1−w)；p′ += g·(q_i−q_j)，q_i′ += g·p，q_j′ −= g·p。方向别弄反。`,
      )
    }
    return ok({ ...state, updated: [...op.values], finished: true })
  },

  status(state) {
    return m5Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM5(state)
  },

  reference(state) {
    return referenceOf(m5Bpr, state)
  },
}

export function describeM5(state: M5State): LabView {
  const rule: RuleRow[] = [
    { label: '得分差', value: 'x = p·(q_i − q_j)' },
    { label: '权重', value: 'w = σ(x)，查整数点 σ 表（两位小数）' },
    {
      label: '更新（η = 0.1）',
      value: 'g = η·(1−w)；p′ += g·(q_i−q_j)；q_i′ += g·p；q_j′ −= g·p',
    },
  ]
  const ledger: LedgerRow[] = [
    { label: 'p（用户）', value: state.p.join(' '), tone: 'observe' },
    { label: 'q_i（正物品）', value: state.qi.join(' '), tone: 'observe' },
    { label: 'q_j（负物品）', value: state.qj.join(' '), tone: 'observe' },
    { label: 'x', value: state.x === null ? '—' : String(state.x) },
    { label: 'w = σ(x)', value: state.w === null ? '—' : state.w.toFixed(2) },
    {
      label: '新分量（p′ q_i′ q_j′ 各两维）',
      value: state.updated === null ? '—' : state.updated.map((v) => v.toFixed(2)).join('  '),
    },
  ]
  return {
    phase: m5Finished(state) ? 3 : state.x === null ? 0 : state.w === null ? 1 : 2,
    phases: [
      { title: '得分差', detail: 'x = p·(q_i − q_j)' },
      { title: 'σ 权重', detail: '查表取 w' },
      { title: '一步更新', detail: '六个新分量' },
    ],
    rule,
    ledger,
    progress: {
      done: m5Finished(state) ? 3 : state.x === null ? 0 : state.w === null ? 1 : 2,
      total: 3,
    },
    completed: m5Finished(state),
    delegated: state.delegated,
  }
}

export const M5_META: LabMeta = {
  id: 'm5',
  code: 'M5',
  title: 'BPR',
  role: '你只优化一件事：正样本要排在负样本前面',
  intro:
    'x = p·(q_i − q_j) 算出正样本领先多少；σ 查表得到 w；然后用 g = η·(1−w) 同时推 p 靠近正样本、远离负样本。x 是整数，σ 查表，六个新分量手算。',
  minutes: 12,
  series: '推荐算法',
}
