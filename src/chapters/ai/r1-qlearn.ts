/**
 * R1 · Q-learning —— 三条经验，逐条更新 Q 表。
 *
 * α = γ = 0.5：新 Q = Q + ½(r + ½·maxQ(s′) − Q)。终局状态 maxQ = 0。
 * 每条经验写 TD 目标与新 Q，全部是 0.125 的整数倍。
 */

import { Rng } from '../../core/prng'
import { maxQ, qUpdate } from '../../domains/ai'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface Episode {
  readonly s: number
  readonly a: number
  readonly r: number
  /** 3 = 终局 */
  readonly sNext: number
}

export interface R1State extends NumLevelState {
  readonly qInit: readonly (readonly number[])[]
  readonly episodes: readonly Episode[]
}

interface R1Variant {
  readonly qInit: readonly (readonly number[])[]
  readonly episodes: readonly Episode[]
}

const ALPHA = 0.5
const GAMMA = 0.5

const VARIANTS: readonly R1Variant[] = [
  {
    qInit: [
      [0, 2],
      [4, 0],
      [0, 6],
    ],
    episodes: [
      { s: 0, a: 1, r: 2, sNext: 3 },
      { s: 1, a: 0, r: 4, sNext: 2 },
      { s: 2, a: 1, r: 1, sNext: 3 },
    ],
  },
  {
    qInit: [
      [2, 0],
      [0, 4],
      [4, 2],
    ],
    episodes: [
      { s: 1, a: 1, r: 3, sNext: 3 },
      { s: 0, a: 0, r: 2, sNext: 2 },
      { s: 2, a: 0, r: 1, sNext: 3 },
    ],
  },
  {
    qInit: [
      [0, 0],
      [6, 2],
      [2, 0],
    ],
    episodes: [
      { s: 2, a: 1, r: 2, sNext: 3 },
      { s: 0, a: 1, r: 5, sNext: 1 },
      { s: 1, a: 0, r: 0, sNext: 3 },
    ],
  },
]

/** 依次：每条经验的 TD 目标与新 Q。 */
export const R1_KEYS = ['t1', 'q1', 't2', 'q2', 't3', 'q3'] as const

export function r1ExpectedNums(state: R1State): number[] {
  const q = state.qInit.map((row) => [...row])
  const out: number[] = []
  for (const ep of state.episodes) {
    const maxNext = ep.sNext === 3 ? 0 : maxQ(q[ep.sNext] as number[])
    const { target, next } = qUpdate(q[ep.s]![ep.a] as number, ep.r, maxNext, ALPHA, GAMMA)
    q[ep.s] = [...(q[ep.s] as number[])]
    ;(q[ep.s] as number[])[ep.a] = next
    out.push(target, next)
  }
  return out
}

function makeState(seed: string): R1State {
  const rng = new Rng(`r1:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as R1Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    qInit: variant.qInit,
    episodes: variant.episodes,
  }
}

const R1_HINTS = [
  '目标 = r + 0.5·maxQ(s′)。终局状态 maxQ = 0。',
  '新 Q = Q + 0.5·(目标 − Q)。',
  '目标 = r + 0.5·maxQ(s′)。s′ 不是终局时查当前 Q 表（已含前面的更新）。',
  '新 Q = Q + 0.5·(目标 − Q)。',
  '目标 = r + 0.5·maxQ(s′)。',
  '新 Q = Q + 0.5·(目标 − Q)。',
]

const R1_TOL = [0.001, 0.001, 0.001, 0.001, 0.001, 0.001]

const SPEC: NumMachineSpec<R1State> = {
  machineId: 'ai.qlearn',
  keys: R1_KEYS,
  hints: R1_HINTS,
  tolerances: R1_TOL,
  init: makeState,
  expectedNums: r1ExpectedNums,
  phases: [
    { title: '经验 1', detail: '目标 → 新 Q' },
    { title: '经验 2', detail: 's′ 查当前表' },
    { title: '经验 3', detail: '表已带前两条更新' },
  ],
  rules: [
    { label: '输入', value: 'Q 表初值（3 个状态 × 2 个动作）与三条经验 (s, a, r, s′)' },
    { label: '依次要填', value: '每条经验：TD 目标 → 新 Q' },
    { label: '公式', value: 'Q ← Q + α(r + γ·maxQ(s′) − Q)，α = γ = 0.5；终局 maxQ = 0' },
  ],
  ledger: (state) => [
    {
      label: 'Q 表初值',
      value: state.qInit.map((row, s) => `s${row ? s : s}: [${row.join(',')}]`).join('  '),
      tone: 'observe',
    },
    {
      label: '经验序列',
      value: state.episodes
        .map((ep) => `(${ep.s},${ep.a},${ep.r},${ep.sNext === 3 ? '终' : ep.sNext})`)
        .join('  '),
      tone: 'observe',
    },
    { label: '参数', value: 'α = 0.5  γ = 0.5', tone: 'observe' },
  ],
  meta: {
    id: 'r1',
    code: 'R1',
    title: 'Q-learning',
    role: '你是 Q 表：三条经验，逐条把价值往回传',
    intro:
      '每条经验只更新一个格子：目标 = r + γ·maxQ(s′)，新 Q = Q + α(目标 − Q)。第三条经验查表时，前两条的更新已经在表里——这就是「逐条在线学习」。',
    minutes: 15,
    series: 'AI',
  },
}

export const r1Qlearn = makeNumMachine<R1State>(SPEC)
export const R1_META = SPEC.meta
