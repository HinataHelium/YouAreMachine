/**
 * M1 · 用户协同过滤 —— 你是给目标用户出预测的推荐器。
 *
 * 评分矩阵摆在面前（0 = 没评过）。要预测目标用户对目标物品的评分：
 *   1. 找邻居：在评过目标物品的用户里，按「评分行点积」取前 2 个（平手按编号小者先）；
 *   2. 加权：分子 Σ sim·rating、分母 Σ sim（都是整数）；
 *   3. 预测 = 分子 / 分母（小数，误差 ≤ 0.05）。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { userCfPredict } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'
import { makeCfInstance } from './cf-common'

export interface M1State extends LabState {
  readonly ratings: readonly (readonly number[])[]
  readonly user: number
  readonly item: number
  readonly neighbors: readonly number[] | null
  readonly num: number | null
  readonly den: number | null
  readonly predict: number | null
}

export type M1Op =
  | { readonly kind: 'neighbors'; readonly values: readonly number[] }
  | { readonly kind: 'ratio'; readonly num: number; readonly den: number }
  | { readonly kind: 'predict'; readonly value: number }

export function m1Finished(state: M1State): boolean {
  return state.predict !== null
}

function makeState(seed: string): M1State {
  const { ratings, user, item } = makeCfInstance(`m1:${seed}`, {
    userUnrated: true,
    minRaters: 2,
    minUserRated: 1,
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

export const m1UserCf: Machine<M1State, M1Op, void> = {
  id: 'rec.user-cf',

  init(seed: string, _assist: AssistConfig): M1State {
    return makeState(seed)
  },

  legal(state) {
    if (m1Finished(state)) return []
    if (state.neighbors === null) return [{ kind: 'neighbors', values: [] }]
    if (state.predict === null)
      return [
        { kind: 'ratio', num: 0, den: 0 },
        { kind: 'predict', value: 0 },
      ]
    return []
  },

  expected(state): M1Op | null {
    if (m1Finished(state)) return null
    const prediction = userCfPredict(state.ratings, state.user, state.item, 2)
    if (state.neighbors === null) {
      return { kind: 'neighbors', values: prediction.neighbors.map((n) => n.id) }
    }
    if (state.num === null) return { kind: 'ratio', num: prediction.num, den: prediction.den }
    return { kind: 'predict', value: prediction.value }
  },

  step(state, op) {
    if (m1Finished(state)) return fail(state, '这一关已经做完了')
    const prediction = userCfPredict(state.ratings, state.user, state.item, 2)

    if (state.neighbors === null) {
      if (op.kind !== 'neighbors') return fail(state, '先写两个邻居用户的编号（按相似度从高到低）')
      if (
        !sameList(
          op.values,
          prediction.neighbors.map((n) => n.id),
        )
      ) {
        return fail(
          state,
          '邻居 = 评过目标物品的用户里，评分行与目标行点积最大的两个；点积并列时编号小的先。只看评过目标物品的人。',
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
          '分子 = Σ sim·rating（sim 是点积，rating 是邻居对该物品的评分）；分母 = Σ sim。都是整数。',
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
    return m1Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM1(state)
  },

  reference(state) {
    return referenceOf(m1UserCf, state)
  },
}

export function describeM1(state: M1State): LabView {
  const prediction = userCfPredict(state.ratings, state.user, state.item, 2)
  const rule: RuleRow[] = [
    { label: '邻居', value: '评过目标物品的用户里，行点积最大的 2 个；平手取编号小者' },
    { label: '加权', value: '分子 = Σ sim·rating；分母 = Σ sim' },
    { label: '预测', value: '分子 ÷ 分母（误差 ≤ 0.05）' },
  ]
  const ledger: LedgerRow[] = [
    { label: '目标', value: `用户 u${state.user} → 物品 i${state.item}`, tone: 'observe' },
    {
      label: '邻居',
      value: state.neighbors === null ? '—' : state.neighbors.map((u) => `u${u}`).join(' '),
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
      value: prediction.neighbors.map((n) => `u${n.id}(${n.sim},${n.rating})`).join(' '),
      tone: 'observe',
    },
  ]
  return {
    phase: state.predict !== null ? 3 : state.neighbors === null ? 0 : state.num === null ? 1 : 2,
    phases: [
      { title: '找邻居', detail: '按行点积取前 2' },
      { title: '加权分子分母', detail: 'Σ sim·rating 与 Σ sim' },
      { title: '预测', detail: '分子 ÷ 分母' },
    ],
    rule,
    ledger,
    progress: {
      done: state.predict !== null ? 3 : state.neighbors === null ? 0 : state.num === null ? 1 : 2,
      total: 3,
    },
    completed: m1Finished(state),
    delegated: state.delegated,
  }
}

export const M1_META: LabMeta = {
  id: 'm1',
  code: 'M1',
  title: '用户协同过滤',
  role: '你是给目标用户出预测的推荐器',
  intro:
    '评分矩阵摆在面前：找评过目标物品的用户里和目标行点积最大的两个，用他们的评分按相似度加权，分子除以分母就是预测。邻居、分子、分母、预测值全部手算。',
  minutes: 12,
  series: '推荐算法',
}
