/**
 * M2 · 物品协同过滤 —— item-item 通常比 user-user 更稳。
 *
 * 同一张评分矩阵，这次换列算：要预测目标用户对目标物品的评分——
 *   1. 找邻居物品：在目标用户评过的物品里，按「列点积」取前 2 个（平手按编号小者先）；
 *   2. 加权：分子 Σ sim·rating、分母 Σ sim（整数）；
 *   3. 预测 = 分子 / 分母（小数，误差 ≤ 0.05）。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { itemCfPredict } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'
import { makeCfInstance } from './cf-common'

export interface M2State extends LabState {
  readonly ratings: readonly (readonly number[])[]
  readonly user: number
  readonly item: number
  readonly neighbors: readonly number[] | null
  readonly num: number | null
  readonly den: number | null
  readonly predict: number | null
}

export type M2Op =
  | { readonly kind: 'neighbors'; readonly values: readonly number[] }
  | { readonly kind: 'ratio'; readonly num: number; readonly den: number }
  | { readonly kind: 'predict'; readonly value: number }

export function m2Finished(state: M2State): boolean {
  return state.predict !== null
}

function makeState(seed: string): M2State {
  const { ratings, user, item } = makeCfInstance(`m2:${seed}`, {
    userUnrated: true,
    minRaters: 1,
    minUserRated: 2,
    requirePositiveDen: true,
    requirePositiveNum: true,
  })
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    ratings,
    user,
    item,
    neighbors: null,
    num: null,
    den: null,
    predict: null,
  }
}

function sameList(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

export const m2ItemCf: Machine<M2State, M2Op, void> = {
  id: 'rec.item-cf',

  init(seed: string, _assist: AssistConfig): M2State {
    return makeState(seed)
  },

  legal(state) {
    if (m2Finished(state)) return []
    if (state.neighbors === null) return [{ kind: 'neighbors', values: [] }]
    if (state.predict === null)
      return [
        { kind: 'ratio', num: 0, den: 0 },
        { kind: 'predict', value: 0 },
      ]
    return []
  },

  expected(state): M2Op | null {
    if (m2Finished(state)) return null
    const prediction = itemCfPredict(state.ratings, state.user, state.item, 2)
    if (state.neighbors === null) {
      return { kind: 'neighbors', values: prediction.neighbors.map((n) => n.id) }
    }
    if (state.num === null) return { kind: 'ratio', num: prediction.num, den: prediction.den }
    return { kind: 'predict', value: prediction.value }
  },

  step(state, op) {
    if (m2Finished(state)) return fail(state, '这一关已经做完了')
    const prediction = itemCfPredict(state.ratings, state.user, state.item, 2)

    if (state.neighbors === null) {
      if (op.kind !== 'neighbors') return fail(state, '先写两个邻居物品的编号（按相似度从高到低）')
      if (
        !sameList(
          op.values,
          prediction.neighbors.map((n) => n.id),
        )
      ) {
        return fail(
          state,
          '邻居物品 = 目标用户评过的物品里，评分列与目标列点积最大的两个；点积并列时编号小的先。别看行，这次看列。',
        )
      }
      return ok({ ...state, neighbors: [...op.values], phase: 1 })
    }

    if (state.num === null) {
      if (op.kind === 'neighbors') return fail(state, '邻居已定，现在写加权分数的分子与分母')
      if (op.kind !== 'ratio') return fail(state, '先写分子与分母，再写预测值')
      if (op.num !== prediction.num || op.den !== prediction.den) {
        return fail(
          state,
          '分子 = Σ sim·rating（sim 是列点积，rating 是目标用户给邻居物品的评分）；分母 = Σ sim。',
        )
      }
      return ok({ ...state, num: op.num, den: op.den, phase: 2 })
    }

    if (op.kind !== 'predict') return fail(state, '最后写预测评分（小数）')
    if (Math.abs(op.value - prediction.value) > 0.05) {
      return fail(state, '预测 = 分子 ÷ 分母。除到小数点后一位就够（误差 ≤ 0.05）。')
    }
    return ok({ ...state, predict: prediction.value, finished: true })
  },

  status(state) {
    return m2Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM2(state)
  },

  reference(state) {
    return referenceOf(m2ItemCf, state)
  },
}

export function describeM2(state: M2State): LabView {
  const prediction = itemCfPredict(state.ratings, state.user, state.item, 2)
  const rule: RuleRow[] = [
    { label: '邻居', value: '目标用户评过的物品里，列点积最大的 2 个；平手取编号小者' },
    { label: '加权', value: '分子 = Σ sim·rating；分母 = Σ sim' },
    { label: '预测', value: '分子 ÷ 分母（误差 ≤ 0.05）' },
  ]
  const ledger: LedgerRow[] = [
    { label: '目标', value: `用户 u${state.user} → 物品 i${state.item}`, tone: 'observe' },
    {
      label: '邻居物品',
      value: state.neighbors === null ? '—' : state.neighbors.map((i) => `i${i}`).join(' '),
    },
    {
      label: '分子 / 分母',
      value: state.num === null ? '—' : `${state.num} / ${state.den}`,
    },
    {
      label: '预测评分',
      value: state.predict === null ? '—' : state.predict.toFixed(2),
    },
    {
      label: '参考邻居（相似度, 评分）',
      value: prediction.neighbors.map((n) => `i${n.id}(${n.sim},${n.rating})`).join(' '),
      tone: 'observe',
    },
  ]
  return {
    phase: state.predict !== null ? 3 : state.neighbors === null ? 0 : state.num === null ? 1 : 2,
    phases: [
      { title: '找邻居物品', detail: '按列点积取前 2' },
      { title: '加权分子分母', detail: 'Σ sim·rating 与 Σ sim' },
      { title: '预测', detail: '分子 ÷ 分母' },
    ],
    rule,
    ledger,
    progress: {
      done: state.predict !== null ? 3 : state.neighbors === null ? 0 : state.num === null ? 1 : 2,
      total: 3,
    },
    completed: m2Finished(state),
    delegated: state.delegated,
  }
}

export const M2_META: LabMeta = {
  id: 'm2',
  code: 'M2',
  title: '物品协同过滤',
  role: '你换成列视角：item-item 比 user-user 更稳',
  intro:
    '同一张评分矩阵，这次把物品当人看：目标用户评过的物品里，找和目标物品列点积最大的两个，按相似度加权他们的评分。列点积、分子、分母、预测值全部手算。',
  minutes: 12,
  series: '推荐算法',
}
