/**
 * M6 · NDCG —— 排好队也要按位置打折。
 *
 * 5 个物品的真实相关度（整数 0..3）与模型的排名顺序摆在台面上：
 *   1. 逐位置写 gain = rel / log2(位置+1)——log2 查界面 ROM 表（两位小数），除到三位内；
 *   2. DCG = 五个 gain 之和；
 *   3. 把相关度从高到低重排再算一遍，得到 IDCG；
 *   4. NDCG = DCG ÷ IDCG。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { ndcgOf } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface M6State extends LabState {
  /** 物品编号 → 相关度 */
  readonly rel: readonly number[]
  /** 模型给出的排名：第 k 个位置展示的物品编号 */
  readonly ranking: readonly number[]
  readonly gains: readonly number[] | null
  readonly dcg: number | null
  readonly idcg: number | null
  readonly ndcg: number | null
}

export type M6Op =
  | { readonly kind: 'gains'; readonly values: readonly number[] }
  | { readonly kind: 'dcg'; readonly value: number }
  | { readonly kind: 'idcg'; readonly value: number }
  | { readonly kind: 'ndcg'; readonly value: number }

export function m6Finished(state: M6State): boolean {
  return state.ndcg !== null
}

/** 整数位置的 log2，界面按 ROM 表给出（两位小数） */
export const M6_LOG2_TABLE: readonly { readonly position: number; readonly log2: number }[] = [
  { position: 1, log2: 1 },
  { position: 2, log2: 1.58 },
  { position: 3, log2: 2 },
  { position: 4, log2: 2.32 },
  { position: 5, log2: 2.58 },
]

function makeState(seed: string): M6State {
  const rng = new Rng(`m6:${seed}`)
  for (let attempt = 0; attempt < 200; attempt++) {
    const rel = [rng.nextInt(4), rng.nextInt(4), rng.nextInt(4), rng.nextInt(4), rng.nextInt(4)]
    if (rel.every((r) => r === 0)) continue
    const ranking = rng.shuffle([0, 1, 2, 3, 4])
    // 模型排名不要恰好完美或恰好最差，保证 NDCG 有区分
    const result = ndcgOf(ranking.map((item) => rel[item] as number))
    if (result.value >= 0.99 || result.value <= 0.01) continue
    return {
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
      rel,
      ranking,
      gains: null,
      dcg: null,
      idcg: null,
      ndcg: null,
    }
  }
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    rel: [3, 0, 2, 1, 0],
    ranking: [1, 0, 2, 3, 4],
    gains: null,
    dcg: null,
    idcg: null,
    ndcg: null,
  }
}

function close(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= tolerance
}

export const m6Ndcg: Machine<M6State, M6Op, void> = {
  id: 'rec.ndcg',

  init(seed: string, _assist: AssistConfig): M6State {
    return makeState(seed)
  },

  legal(state) {
    if (m6Finished(state)) return []
    if (state.gains === null) return [{ kind: 'gains', values: [] }]
    if (state.dcg === null) return [{ kind: 'dcg', value: 0 }]
    if (state.idcg === null) return [{ kind: 'idcg', value: 0 }]
    return [{ kind: 'ndcg', value: 0 }]
  },

  expected(state): M6Op | null {
    if (m6Finished(state)) return null
    const result = ndcgOf(state.ranking.map((item) => state.rel[item] as number))
    if (state.gains === null) return { kind: 'gains', values: [...result.gains] }
    if (state.dcg === null) return { kind: 'dcg', value: result.dcg }
    if (state.idcg === null) return { kind: 'idcg', value: result.idcg }
    return { kind: 'ndcg', value: result.value }
  },

  step(state, op) {
    if (m6Finished(state)) return fail(state, '这一关已经做完了')
    const result = ndcgOf(state.ranking.map((item) => state.rel[item] as number))

    if (state.gains === null) {
      if (op.kind !== 'gains') return fail(state, '先按位置写五个 gain：rel ÷ log2(位置+1)')
      if (op.values.length !== 5) return fail(state, '要写五个数，一个位置一个')
      const bad = result.gains.findIndex((g, i) => !close(op.values[i] as number, g, 0.02))
      if (bad >= 0) {
        return fail(
          state,
          `位置 ${bad + 1} 的 gain 不对：该位置展示的是物品 ${state.ranking[bad]}，相关度 ${state.rel[state.ranking[bad] as number]}，除以 log2(${bad + 1})（查 ROM 表）。`,
        )
      }
      return ok({ ...state, gains: [...op.values], phase: 1 })
    }

    if (state.dcg === null) {
      if (op.kind !== 'dcg') return fail(state, '把五个 gain 加起来得 DCG')
      if (!close(op.value, result.dcg, 0.05)) return fail(state, 'DCG = 五个 gain 之和。加一遍。')
      return ok({ ...state, dcg: op.value, phase: 2 })
    }

    if (state.idcg === null) {
      if (op.kind !== 'idcg') return fail(state, '把相关度从高到低重排，再算一遍和，得 IDCG')
      if (!close(op.value, result.idcg, 0.05)) {
        return fail(state, 'IDCG：把五个相关度降序排列，逐位置除以同一个 log2 表再加总。')
      }
      return ok({ ...state, idcg: op.value, phase: 3 })
    }

    if (op.kind !== 'ndcg') return fail(state, '最后 NDCG = DCG ÷ IDCG')
    if (!close(op.value, result.value, 0.05)) {
      return fail(state, 'NDCG = DCG ÷ IDCG。除到两位小数（误差 ≤ 0.05）。')
    }
    return ok({ ...state, ndcg: result.value, finished: true })
  },

  status(state) {
    return m6Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM6(state)
  },

  reference(state) {
    return referenceOf(m6Ndcg, state)
  },
}

export function describeM6(state: M6State): LabView {
  const rule: RuleRow[] = [
    { label: '位置增益', value: 'gain(k) = rel(第 k 位展示的物品) ÷ log2(k+1)' },
    { label: 'DCG', value: '五个 gain 求和' },
    { label: 'IDCG', value: '相关度降序重排后同样求和' },
    { label: 'NDCG', value: 'DCG ÷ IDCG（误差 ≤ 0.05）' },
  ]
  const rankedRel = state.ranking.map((item) => state.rel[item] as number)
  const ledger: LedgerRow[] = [
    { label: '相关度（物品 0..4）', value: state.rel.join(' '), tone: 'observe' },
    { label: '模型排名（位置 → 物品）', value: state.ranking.join(' '), tone: 'observe' },
    { label: '排名后的相关度序列', value: rankedRel.join(' '), tone: 'observe' },
    {
      label: 'gain 序列',
      value: state.gains === null ? '—' : state.gains.map((g) => g.toFixed(2)).join('  '),
    },
    {
      label: 'DCG / IDCG',
      value:
        state.dcg === null ? '—' : `${state.dcg.toFixed(2)} / ${state.idcg?.toFixed(2) ?? '?'}`,
    },
    { label: 'NDCG', value: state.ndcg === null ? '—' : state.ndcg.toFixed(2) },
  ]
  return {
    phase: m6Finished(state)
      ? 4
      : state.gains === null
        ? 0
        : state.dcg === null
          ? 1
          : state.idcg === null
            ? 2
            : 3,
    phases: [
      { title: '位置增益', detail: '五个 gain' },
      { title: 'DCG', detail: '求和' },
      { title: 'IDCG', detail: '降序重排再求和' },
      { title: 'NDCG', detail: '相除' },
    ],
    rule,
    ledger,
    progress: {
      done: m6Finished(state)
        ? 4
        : state.gains === null
          ? 0
          : state.dcg === null
            ? 1
            : state.idcg === null
              ? 2
              : 3,
      total: 4,
    },
    completed: m6Finished(state),
    delegated: state.delegated,
  }
}

export const M6_META: LabMeta = {
  id: 'm6',
  code: 'M6',
  title: 'NDCG',
  role: '你把一次排名变成一个可比的分数',
  intro:
    '排在前面才算数：每个位置的 gain 要除以 log2(位置+1)——位置越靠后折得越狠。先算 DCG，再把相关度降序重排算 IDCG，相除就是 NDCG。log2 查表，其余手算。',
  minutes: 10,
  series: '推荐算法',
}
