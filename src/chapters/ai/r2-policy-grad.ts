/**
 * R2 · 策略梯度 —— 你是 REINFORCE 的那一步。
 *
 * 两个动作的 softmax 策略：查 exp ROM 表算 π，再算奖励加权的梯度
 * （被选动作 ∂logπ/∂z = 1−π，另一个动作是 −π），最后把 logits 往好方向推一步。
 */

import { Rng } from '../../core/prng'
import { policyGrads, policyProbs, policyUpdate } from '../../domains/ai'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface R2State extends NumLevelState {
  readonly z: readonly number[]
  readonly action: number
  readonly reward: number
}

interface R2Variant {
  readonly z: readonly number[]
  readonly action: number
  readonly reward: number
}

const ETA = 0.1

const VARIANTS: readonly R2Variant[] = [
  { z: [2, 0], action: 0, reward: 2 },
  { z: [0, 2], action: 1, reward: 1 },
  { z: [1, 3], action: 0, reward: 3 },
  { z: [0, 0], action: 0, reward: 1 },
]

/** 依次：π0、π1、两个梯度分量（已乘奖励）、更新后的 z0、z1。 */
export const R2_KEYS = ['pi0', 'pi1', 'g0', 'g1', 'z0p', 'z1p'] as const

export function r2ExpectedNums(state: R2State): number[] {
  const [pi0, pi1] = policyProbs(state.z[0] as number, state.z[1] as number)
  const raw = policyGrads(pi0, state.action)
  const scaled = raw.map((g) => g * state.reward)
  const updated = policyUpdate(state.z, raw, state.reward, ETA)
  return [
    pi0,
    pi1,
    scaled[0] as number,
    scaled[1] as number,
    updated[0] as number,
    updated[1] as number,
  ]
}

function makeState(seed: string): R2State {
  const rng = new Rng(`r2:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as R2Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    z: variant.z,
    action: variant.action,
    reward: variant.reward,
  }
}

const R2_HINTS = [
  'π0 = e^{z0}/(e^{z0}+e^{z1})，exp 查 ROM 表。',
  'π1 = 1 − π0。',
  'g0 = R·∂logπ/∂z0：动作 0 被选时是 R·(1−π0)，否则是 R·(−π0)。',
  'g1 = R·∂logπ/∂z1：动作 1 被选时是 R·(1−π1) = R·π0，否则是 R·(−π1)。',
  'z0′ = z0 + 0.1·g0（沿梯度上升 log π）。',
  'z1′ = z1 + 0.1·g1。',
]

const R2_TOL = [0.02, 0.02, 0.02, 0.02, 0.05, 0.05]

const SPEC: NumMachineSpec<R2State> = {
  machineId: 'ai.policy-grad',
  keys: R2_KEYS,
  hints: R2_HINTS,
  tolerances: R2_TOL,
  init: makeState,
  expectedNums: r2ExpectedNums,
  phases: [
    { title: '策略', detail: 'softmax 查表' },
    { title: '梯度', detail: '奖励加权 ∂logπ' },
    { title: '更新 logits', detail: '往奖励方向推' },
  ],
  rules: [
    { label: '输入', value: '两个 logits、实际选中的动作、拿到的奖励 R' },
    { label: '依次要填', value: 'π0 → π1 → 梯度 g0 → g1（已乘 R）→ 更新后的 z0 → z1' },
    { label: '直觉', value: '被选中的动作概率被推高，没被选中的被压低；推多少由奖励说了算' },
    { label: 'exp ROM 表', value: 'e^0=1  e^1=2.718  e^2=7.389  e^3=20.086  e^4=54.598' },
  ],
  ledger: (state) => [
    { label: 'logits', value: `z0=${state.z[0]}  z1=${state.z[1]}`, tone: 'observe' },
    { label: '选中动作 / 奖励', value: `a${state.action}  R=${state.reward}`, tone: 'observe' },
    {
      label: 'exp ROM 表',
      value: 'e^0=1  e^1=2.718  e^2=7.389  e^3=20.086  e^4=54.598',
      tone: 'observe',
    },
  ],
  meta: {
    id: 'r2',
    code: 'R2',
    title: '策略梯度',
    role: '你是 REINFORCE：奖励加权 log π 的那一步',
    intro:
      '策略梯度只有一句话：把好结果的 log 概率推高，推多远看奖励。两个动作的 softmax 让 ∂logπ 变成 1−π 和 −π 两个数——手算它。',
    minutes: 15,
    series: 'AI',
  },
}

export const r2PolicyGrad = makeNumMachine<R2State>(SPEC)
export const R2_META = SPEC.meta
