/**
 * T0 · 点积打分 —— 你是注意力的第一层：给三个 key 打分并排序。
 *
 * query 是 3 维向量，三个 key 也是 3 维：手算三个整数点积，
 * 再按分数从高到低写出 key 的顺序（平手取小号）。softmax 是后面的事，先把打分算对。
 */

import type { AssistConfig, Machine, StepResult } from '../../core/machine'
import { Rng } from '../../core/prng'
import { rankByScore, scoreKeys } from '../../domains/ai'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface T0State extends LabState {
  readonly q: readonly number[]
  readonly keys: readonly (readonly number[])[]
  readonly scores: readonly number[]
  readonly rank: readonly number[] | null
}

export type T0Op =
  | { readonly kind: 'score'; readonly value: number }
  | { readonly kind: 'rank'; readonly order: readonly number[] }

const VARIANTS: readonly {
  readonly q: readonly number[]
  readonly keys: readonly (readonly number[])[]
}[] = [
  {
    q: [2, 1, 3],
    keys: [
      [1, 2, 1],
      [3, 0, 2],
      [0, 4, 1],
    ],
  },
  {
    q: [1, 3, 2],
    keys: [
      [2, 1, 0],
      [1, 1, 3],
      [4, 0, 1],
    ],
  },
  {
    q: [3, 2, 1],
    keys: [
      [1, 1, 2],
      [0, 3, 1],
      [2, 2, 0],
    ],
  },
]

function t0ExpectedScores(state: T0State): number[] {
  return scoreKeys(state.q, state.keys)
}

function t0ExpectedRank(state: T0State): number[] {
  return rankByScore(t0ExpectedScores(state))
}

function makeState(seed: string): T0State {
  const rng = new Rng(`t0:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as {
    q: readonly number[]
    keys: readonly (readonly number[])[]
  }
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    q: variant.q,
    keys: variant.keys,
    scores: [],
    rank: null,
  }
}

export function t0Finished(state: T0State): boolean {
  return state.rank !== null
}

export const t0Score: Machine<T0State, T0Op, void> = {
  id: 'ai.score',

  init(seed: string, _assist: AssistConfig): T0State {
    return makeState(seed)
  },

  legal(state) {
    if (t0Finished(state)) return []
    if (state.scores.length < 3) return [{ kind: 'score', value: 0 }]
    return [{ kind: 'rank', order: [0, 1, 2] }]
  },

  expected(state): T0Op | null {
    if (t0Finished(state)) return null
    if (state.scores.length < 3) {
      return { kind: 'score', value: t0ExpectedScores(state)[state.scores.length] as number }
    }
    return { kind: 'rank', order: t0ExpectedRank(state) }
  },

  step(state, op): StepResult<T0State, void> {
    if (t0Finished(state)) return fail(state, '这一关已经做完了')
    if (state.scores.length < 3) {
      if (op.kind !== 'score') return fail(state, '先按顺序写出三个点积分数')
      const expected = t0ExpectedScores(state)[state.scores.length] as number
      if (op.value !== expected) {
        return fail(state, '点积 = q 与 key 逐位相乘再求和，全是整数。')
      }
      const scores = [...state.scores, op.value]
      return ok({ ...state, scores, phase: Math.min(scores.length, 2) })
    }
    if (op.kind !== 'rank') return fail(state, '分数齐了：按从高到低写 key 的顺序')
    const expected = t0ExpectedRank(state)
    if (op.order.length !== 3 || op.order.some((v, i) => v !== (expected[i] as number))) {
      return fail(state, '按分数从高到低排；平手时编号小的在前。')
    }
    return ok({ ...state, rank: op.order, finished: true })
  },

  status(state) {
    return t0Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeT0(state)
  },

  reference(state) {
    return referenceOf(t0Score, state)
  },
}

export function describeT0(state: T0State): LabView {
  const rule: RuleRow[] = [
    { label: '输入', value: 'query 向量 q 与三个 key 向量（各 3 维）' },
    { label: '依次要填', value: '三个点积分数 → 按分数从高到低的 key 顺序' },
    { label: '输出', value: '注意力打分与排序；softmax 在 T1 做' },
  ]
  const ledger: LedgerRow[] = [
    { label: 'q', value: state.q.join(' '), tone: 'observe' },
    ...state.keys.map((k, i) => ({
      label: `key${i}`,
      value: k.join(' '),
      tone: 'observe' as const,
    })),
    {
      label: '已填分数',
      value: state.scores.length === 0 ? '—' : state.scores.join(' / '),
    },
    { label: '排序', value: state.rank ? state.rank.map((i) => `k${i}`).join(' → ') : '—' },
  ]
  return {
    phase: Math.min(state.scores.length, 2),
    phases: [
      { title: '三个点积', detail: 'q·k 逐位相乘求和' },
      { title: '排序', detail: '分数高者在前' },
    ],
    rule,
    ledger,
    progress: { done: state.scores.length + (state.rank ? 1 : 0), total: 4 },
    completed: t0Finished(state),
    delegated: state.delegated,
  }
}

export const T0_META: LabMeta = {
  id: 't0',
  code: 'T0',
  title: '点积与相似度',
  role: '你是注意力的打分层：把「谁相关」算成三个整数',
  intro:
    '注意力的一切从点积开始：q 对每个 key 打一个分，分高者被关注。手算三个整数点积，再把 key 按分数排好——softmax 缩放是 T1 的事。',
  minutes: 8,
  series: 'AI',
}
