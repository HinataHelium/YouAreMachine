/**
 * M0 · 相似度 —— 你是召回层的打分器。
 *
 * 给两个用户在 4 个物品上的评分向量（0 = 没评过）：
 *   1. 点积（整数）；
 *   2. 两个向量的范数平方（整数）；
 *   3. 「评过 > 0」集合的交 / 并大小（整数）。
 * 这五个数完全确定余弦相似度与 Jaccard 系数——不要求开根号，要求算对每个组成部分。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { dot, jaccardCounts, normSq } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface M0State extends LabState {
  readonly vecA: readonly number[]
  readonly vecB: readonly number[]
  readonly stats: readonly number[]
}

export type M0Op = { readonly kind: 'stat'; readonly value: number }

/** 依次要填的五个数：dot、normSqA、normSqB、inter、union */
export const M0_KEYS = ['dot', 'normA', 'normB', 'inter', 'union'] as const
export type M0Key = (typeof M0_KEYS)[number]

export function m0Expected(state: M0State): readonly number[] {
  return [
    dot(state.vecA, state.vecB),
    normSq(state.vecA),
    normSq(state.vecB),
    jaccardCounts(state.vecA, state.vecB).inter,
    jaccardCounts(state.vecA, state.vecB).union,
  ]
}

export function m0Finished(state: M0State): boolean {
  return state.stats.length >= M0_KEYS.length
}

function makeState(seed: string): M0State {
  const rng = new Rng(`m0:${seed}`)
  const vecA = [1 + rng.nextInt(5), rng.nextInt(5), 1 + rng.nextInt(4), rng.nextInt(5)]
  const vecB = [rng.nextInt(5), 1 + rng.nextInt(4), rng.nextInt(5), 1 + rng.nextInt(5)]
  return { phase: 0, mistakes: 0, finished: false, delegated: 0, vecA, vecB, stats: [] }
}

export const m0Similarity: Machine<M0State, M0Op, void> = {
  id: 'rec.similarity',

  init(seed: string, _assist: AssistConfig): M0State {
    return makeState(seed)
  },

  legal(state) {
    if (m0Finished(state)) return []
    return [{ kind: 'stat', value: 0 }]
  },

  expected(state): M0Op | null {
    if (m0Finished(state)) return null
    return { kind: 'stat', value: m0Expected(state)[state.stats.length] as number }
  },

  step(state, op) {
    if (m0Finished(state)) return fail(state, '这一关已经做完了')
    if (op.kind !== 'stat') return fail(state, '写出当前问的那个数')
    const expected = m0Expected(state)[state.stats.length] as number
    const key = M0_KEYS[state.stats.length] as M0Key
    if (op.value !== expected) {
      const message: Record<M0Key, string> = {
        dot: '点积 = 逐位相乘再求和，没评过的位置按 0 算。',
        normA: '范数平方 = 每个分量的平方加起来。',
        normB: '范数平方 = 每个分量的平方加起来。',
        inter: '交集 = 两个向量在同一位置都 > 0 的个数。',
        union: '并集 = 至少一个向量在该位置 > 0 的个数。',
      }
      return fail(state, message[key])
    }
    const stats = [...state.stats, op.value]
    return ok({
      ...state,
      stats,
      finished: stats.length >= M0_KEYS.length,
      phase: Math.min(stats.length, M0_KEYS.length - 1),
    })
  },

  status(state) {
    return m0Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM0(state)
  },

  reference(state) {
    return referenceOf(m0Similarity, state)
  },
}

export function describeM0(state: M0State): LabView {
  const rule: RuleRow[] = [
    { label: '输入', value: '两个用户的评分向量（0 = 没评过）' },
    { label: '依次要填', value: '点积 → 范数平方 A → 范数平方 B → 交集 → 并集' },
    { label: '输出', value: '五个整数完全确定余弦相似度与 Jaccard 系数' },
  ]
  const expected = m0Expected(state)
  const ledger: LedgerRow[] = [
    { label: '向量 A', value: state.vecA.join(' '), tone: 'observe' },
    { label: '向量 B', value: state.vecB.join(' '), tone: 'observe' },
    {
      label: '已填统计量',
      value:
        state.stats.length === 0
          ? '—'
          : state.stats
              .map((v, i) => `${M0_KEYS[i]}=${v}`)
              .join(' ')
              .concat(m0Finished(state) ? '' : ' …'),
    },
    {
      label: '余弦 / Jaccard（机器终局对拍）',
      value: m0Finished(state) ? '由这五个数确定，见终局' : '填完五个数后确定',
      tone: 'observe',
    },
  ]
  void expected
  return {
    phase: state.stats.length,
    phases: [
      { title: '点积', detail: '逐位相乘求和' },
      { title: '范数平方', detail: '各自平方和' },
      { title: 'Jaccard 计数', detail: '评过集合的交与并' },
    ],
    rule,
    ledger,
    progress: { done: state.stats.length, total: M0_KEYS.length },
    completed: m0Finished(state),
    delegated: state.delegated,
  }
}

export const M0_META: LabMeta = {
  id: 'm0',
  code: 'M0',
  title: '相似度',
  role: '你是召回层的打分器：把余弦与 Jaccard 拆成整数部件',
  intro:
    '两个评分向量摆在面前：先算点积，再算各自的范数平方，最后数「评过」集合的交与并。五个整数完全确定余弦相似度与 Jaccard——不开根号，但要每一步都对。',
  minutes: 8,
  series: '推荐算法',
}
