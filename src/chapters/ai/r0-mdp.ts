/**
 * R0 · 马尔可夫决策 —— 你是回报与备份本身。
 *
 * 手算一条轨迹的折扣回报 G（γ = 0.5，能整除）、
 * 一个状态的 Bellman 备份（两个等概率结果），再按 Q 值选贪心动作。
 */

import { Rng } from '../../core/prng'
import { bellmanBackup, discountedReturn } from '../../domains/ai'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface R0State extends NumLevelState {
  readonly rewards: readonly number[]
  readonly brRewards: readonly number[]
  readonly nextValues: readonly number[]
  readonly qValues: readonly number[]
}

interface R0Variant {
  readonly rewards: readonly number[]
  readonly brRewards: readonly number[]
  readonly nextValues: readonly number[]
  readonly qValues: readonly number[]
}

const GAMMA = 0.5

const VARIANTS: readonly R0Variant[] = [
  {
    rewards: [1, 0, 2, 4],
    brRewards: [2, 0],
    nextValues: [4, 2],
    qValues: [3, 5],
  },
  {
    rewards: [2, 1, 0, 3],
    brRewards: [1, 3],
    nextValues: [2, 0],
    qValues: [4, 1],
  },
  {
    rewards: [0, 4, 1, 1],
    brRewards: [0, 2],
    nextValues: [6, 2],
    qValues: [2, 3],
  },
]

/** 依次：轨迹折扣回报 G、Bellman 备份 V、贪心动作编号。 */
export const R0_KEYS = ['G', 'V', 'best'] as const

export function r0ExpectedNums(state: R0State): number[] {
  const g = discountedReturn(state.rewards, GAMMA)
  const v = bellmanBackup([0.5, 0.5], state.brRewards, state.nextValues, GAMMA)
  const best = (state.qValues[0] as number) > (state.qValues[1] as number) ? 0 : 1
  return [g, v, best]
}

function makeState(seed: string): R0State {
  const rng = new Rng(`r0:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as R0Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    rewards: variant.rewards,
    brRewards: variant.brRewards,
    nextValues: variant.nextValues,
    qValues: variant.qValues,
  }
}

const R0_HINTS = [
  'G = r0 + 0.5·r1 + 0.25·r2 + 0.125·r3，γ = 0.5。',
  'V = 0.5·(r_a + 0.5·V_a′) + 0.5·(r_b + 0.5·V_b′)，两个结果各占一半概率。',
  '贪心动作 = Q 值大的那个，写编号 0 或 1。',
]

const R0_TOL = [0.001, 0.01, 0]

const SPEC: NumMachineSpec<R0State> = {
  machineId: 'ai.mdp',
  keys: R0_KEYS,
  hints: R0_HINTS,
  tolerances: R0_TOL,
  init: makeState,
  expectedNums: r0ExpectedNums,
  phases: [
    { title: '折扣回报', detail: '越远越打对折' },
    { title: 'Bellman 备份', detail: '期望 × 折扣' },
    { title: '贪心动作', detail: 'Q 大者胜' },
  ],
  rules: [
    {
      label: '输入',
      value: '四步轨迹的即时奖励；一个状态的两个等概率分支（奖励与后继价值）；两个动作的 Q 值',
    },
    { label: '依次要填', value: 'G → V → 贪心动作编号' },
    { label: '注意', value: 'γ = 0.5：G 是 0.125 的整数倍；V 是 0.5 的整数倍' },
  ],
  ledger: (state) => [
    { label: '轨迹奖励', value: state.rewards.join(' → '), tone: 'observe' },
    {
      label: 'Bellman 分支',
      value: `各 ½ 概率：r=${state.brRewards.join('/')}，V′=${state.nextValues.join('/')}`,
      tone: 'observe',
    },
    { label: 'Q 值', value: `a0=${state.qValues[0]}  a1=${state.qValues[1]}`, tone: 'observe' },
  ],
  meta: {
    id: 'r0',
    code: 'R0',
    title: '马尔可夫决策',
    role: '你是回报与备份本身：折扣、期望、贪心',
    intro:
      '强化学习的一切从 G 开始：奖励越远越打对折。Bellman 备份把「未来价值」折回现在。最后按 Q 值选动作——这就是策略。',
    minutes: 10,
    series: 'AI',
  },
}

export const r0Mdp = makeNumMachine<R0State>(SPEC)
export const R0_META = SPEC.meta
