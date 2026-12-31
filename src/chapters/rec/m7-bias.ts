/**
 * M7 · 工程陷阱 —— 冷启动、位置偏差、反馈循环，全是能上手算的账。
 *
 *   1. 冷启动：新用户没有历史，先用全库平均分顶上——手算评分矩阵的平均分；
 *   2. 位置偏差：曝光倾向分数 p ∈ {1, 1/2, 1/4}，逆倾向加权 CTR：
 *      分子 = Σ click/p，分母 = Σ 1/p（p 取倒数后全是整数）；
 *   3. 反馈循环：曝光按播放量占比分配——count_i 涨多少手算出来
 *      （分配数保证是整数）。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { feedbackStep, globalMean, type IpsEvent, ipsCtr } from '../../domains/rec'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface M7State extends LabState {
  readonly matrix: readonly (readonly number[])[]
  readonly events: readonly IpsEvent[]
  readonly counts: readonly number[]
  readonly shows: number
  readonly stats: readonly number[]
  readonly nextCounts: readonly number[] | null
}

export type M7Op =
  | { readonly kind: 'stat'; readonly key: M7Key; readonly value: number }
  | { readonly kind: 'feedback'; readonly values: readonly number[] }

export const M7_KEYS = ['mean', 'ips-num', 'ips-den', 'ips-value'] as const
export type M7Key = (typeof M7_KEYS)[number]

export function m7Finished(state: M7State): boolean {
  return state.nextCounts !== null
}

export function m7ExpectedStats(state: M7State): readonly number[] {
  const ips = ipsCtr(state.events)
  return [globalMean(state.matrix), ips.num, ips.den, ips.value]
}

export function m7ExpectedFeedback(state: M7State): readonly number[] {
  return feedbackStep(state.counts, state.shows)
}

const PROPENSITIES = [1, 0.5, 0.25] as const

function makeState(seed: string): M7State {
  const rng = new Rng(`m7:${seed}`)
  // 冷启动矩阵：5 个已评条目，均值最多两位小数
  const matrix: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  const slots: [number, number][] = [
    [0, 0],
    [0, 2],
    [1, 1],
    [2, 0],
    [2, 2],
  ]
  for (const [r, c] of slots) matrix[r]![c] = 1 + rng.nextInt(4)

  // 位置偏差：三个曝光事件，倾向分数取 {1, 0.5, 0.25} 的一个排列
  const order = rng.shuffle([0, 1, 2])
  const events: IpsEvent[] = order.map((slot) => ({
    click: rng.nextInt(2) === 0 ? 1 : 0,
    propensity: PROPENSITIES[slot] as number,
  })) as IpsEvent[]

  // 反馈循环：播放量 (2,1,1) 的某个排列，曝光数是 4 的倍数 → 分配全是整数
  const counts = rng.shuffle([2, 1, 1])
  const shows = 4 * (1 + rng.nextInt(3))

  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    matrix,
    events,
    counts,
    shows,
    stats: [],
    nextCounts: null,
  }
}

export const m7Bias: Machine<M7State, M7Op, void> = {
  id: 'rec.bias',

  init(seed: string, _assist: AssistConfig): M7State {
    return makeState(seed)
  },

  legal(state) {
    if (m7Finished(state)) return []
    if (state.stats.length < M7_KEYS.length) {
      return [{ kind: 'stat', key: M7_KEYS[state.stats.length] as M7Key, value: 0 }]
    }
    return [{ kind: 'feedback', values: [] }]
  },

  expected(state): M7Op | null {
    if (m7Finished(state)) return null
    if (state.stats.length < M7_KEYS.length) {
      const key = M7_KEYS[state.stats.length] as M7Key
      return { kind: 'stat', key, value: m7ExpectedStats(state)[state.stats.length] as number }
    }
    return { kind: 'feedback', values: [...m7ExpectedFeedback(state)] }
  },

  step(state, op) {
    if (m7Finished(state)) return fail(state, '这一关已经做完了')

    if (state.stats.length < M7_KEYS.length) {
      if (op.kind !== 'stat')
        return fail(state, '按顺序写：平均分 → IPS 分子 → IPS 分母 → IPS 校正 CTR')
      const key = M7_KEYS[state.stats.length] as M7Key
      const expected = m7ExpectedStats(state)[state.stats.length] as number
      if (op.key !== key) return fail(state, '顺序是：平均分 → IPS 分子 → IPS 分母 → IPS 校正 CTR')
      const tolerance = key === 'mean' ? 0.01 : key === 'ips-value' ? 0.05 : 0
      const isFloat = key === 'mean' || key === 'ips-value'
      if (Math.abs(op.value - expected) > tolerance) {
        const message: Record<M7Key, string> = {
          mean: '平均分 = 5 个已评条目的总分 ÷ 5。没评过的位置不算。',
          'ips-num': '分子 = Σ click × (1/p)。1/p 对 p=1、1/2、1/4 就是 1、2、4。',
          'ips-den': '分母 = Σ (1/p)。三次曝光全算，点没点都要算。',
          'ips-value': '校正 CTR = 分子 ÷ 分母。这才是「如果位置公平曝光」时的点击率。',
        }
        return fail(state, message[key])
      }
      void isFloat
      return ok({ ...state, stats: [...state.stats, op.value], phase: state.stats.length + 1 })
    }

    if (op.kind !== 'feedback') return fail(state, '最后写反馈循环后的三个播放量')
    if (op.values.length !== state.counts.length) {
      return fail(state, `要写 ${state.counts.length} 个数，和播放量一一对应`)
    }
    const expected = m7ExpectedFeedback(state)
    const bad = expected.findIndex((v, i) => op.values[i] !== v)
    if (bad >= 0) {
      return fail(
        state,
        `物品 ${bad} 的增量不对：曝光按播放量占比分配——增量 = ${state.shows} × count_i ÷ ${state.counts.reduce((s, c) => s + c, 0)}。这个数是整数。`,
      )
    }
    return ok({ ...state, nextCounts: [...op.values], finished: true })
  },

  status(state) {
    return m7Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeM7(state)
  },

  reference(state) {
    return referenceOf(m7Bias, state)
  },
}

export function describeM7(state: M7State): LabView {
  const rule: RuleRow[] = [
    { label: '冷启动', value: '新用户先用全库平均分（没评过的条目不计入）' },
    { label: '位置偏差', value: '校正 CTR = Σ(click/p) ÷ Σ(1/p)，p ∈ {1, 1/2, 1/4}' },
    { label: '反馈循环', value: '增量 = shows × count_i ÷ Σcount（整数）' },
  ]
  const expected = m7ExpectedStats(state)
  void expected
  const ledger: LedgerRow[] = [
    {
      label: '评分矩阵（0 = 没评过）',
      value: state.matrix.map((row) => row.join(' ')).join(' / '),
      tone: 'observe',
    },
    {
      label: '曝光事件（click, p）',
      value: state.events.map((e) => `(${e.click}, ${e.propensity})`).join(' '),
      tone: 'observe',
    },
    {
      label: '已填统计量',
      value:
        state.stats.length === 0 ? '—' : state.stats.map((v, i) => `${M7_KEYS[i]}=${v}`).join('  '),
    },
    {
      label: `播放量（分配 ${state.shows} 次曝光）`,
      value: state.counts.join(' '),
      tone: 'observe',
    },
    {
      label: '放大后的播放量',
      value: state.nextCounts === null ? '—' : state.nextCounts.join(' '),
    },
  ]
  return {
    phase: m7Finished(state) ? 5 : state.stats.length,
    phases: [
      { title: '冷启动均值', detail: '全库平均分' },
      { title: 'IPS 校正', detail: '分子 / 分母 / 校正 CTR' },
      { title: '反馈循环', detail: '曝光按占比分配' },
    ],
    rule,
    ledger,
    progress: { done: m7Finished(state) ? 5 : state.stats.length, total: 5 },
    completed: m7Finished(state),
    delegated: state.delegated,
  }
}

export const M7_META: LabMeta = {
  id: 'm7',
  code: 'M7',
  title: '工程陷阱',
  role: '你把推荐系统最坑的三笔账亲手算清',
  intro:
    '冷启动没有历史就用全库平均分；位置偏差用逆倾向加权把「位置带来的点击」剥掉；反馈循环会把热门越推越热——曝光按播放量占比分配，增量手算。三段全是整数或有限小数。',
  minutes: 12,
  series: '推荐算法',
}
