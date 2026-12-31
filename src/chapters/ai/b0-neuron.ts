/**
 * B0 · 单神经元 —— 你是链式法则本身。
 *
 * z = w·x + b（整数）→ a = σ(z)（查 ROM 表）→ L = (a−t)² →
 * δ = dL/dz = 2(a−t)·a·(1−a) → 各梯度 δ·x 与 δ → SGD 一步 η = 0.1。
 */

import { Rng } from '../../core/prng'
import { neuronBackward, sgdScalar, sigmoidOf } from '../../domains/ai'
import { dot } from '../../domains/rec'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface B0State extends NumLevelState {
  readonly x: readonly number[]
  readonly w: readonly number[]
  readonly b: number
  readonly target: number
}

interface B0Variant {
  readonly x: readonly number[]
  readonly w: readonly number[]
  readonly b: number
  readonly target: number
}

/** 约束：z = w·x + b 落在 [−3, 4]，a 不饱和。 */
const VARIANTS: readonly B0Variant[] = [
  { x: [2, 1], w: [1, 1], b: -1, target: 0 },
  { x: [1, 3], w: [2, 0], b: -1, target: 0 },
  { x: [2, 2], w: [1, 1], b: -3, target: 1 },
  { x: [1, 2], w: [1, 1], b: -2, target: 1 },
]

/** 依次：z、a、L、δ、dw1、dw2、db、更新后的 w1、w2、b。 */
export const B0_KEYS = ['z', 'a', 'L', 'delta', 'dw1', 'dw2', 'db', 'w1p', 'w2p', 'bp'] as const

export function b0ExpectedNums(state: B0State): number[] {
  const z = dot(state.w, state.x) + state.b
  const a = sigmoidOf(z)
  const { loss, delta, grads } = neuronBackward(z, a, state.target, state.x)
  const eta = 0.1
  return [
    z,
    a,
    loss,
    delta,
    grads[0] as number,
    grads[1] as number,
    delta,
    sgdScalar(state.w[0] as number, grads[0] as number, eta),
    sgdScalar(state.w[1] as number, grads[1] as number, eta),
    sgdScalar(state.b, delta, eta),
  ]
}

function makeState(seed: string): B0State {
  const rng = new Rng(`b0:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as B0Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    x: variant.x,
    w: variant.w,
    b: variant.b,
    target: variant.target,
  }
}

const B0_HINTS = [
  'z = w·x + b，整数。',
  'a = σ(z)，查 σ ROM 表（z 在 −3…4 内）。',
  'L = (a − t)²。',
  'δ = dL/dz = 2(a−t)·a·(1−a)。σ′(z) = a(1−a)，1−a 不在表里就自己减。',
  'dw1 = δ·x0。',
  'dw2 = δ·x1。',
  'db = δ（输入是 1）。',
  'w1′ = w1 − 0.1·dw1（η = 0.1）。',
  'w2′ = w2 − 0.1·dw2。',
  'b′ = b − 0.1·db。',
]

const B0_TOL = [0, 0.01, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02]

const SPEC: NumMachineSpec<B0State> = {
  machineId: 'ai.neuron',
  keys: B0_KEYS,
  hints: B0_HINTS,
  tolerances: B0_TOL,
  init: makeState,
  expectedNums: b0ExpectedNums,
  phases: [
    { title: '前向', detail: 'z → σ → 损失' },
    { title: '链式法则', detail: 'δ → 各梯度' },
    { title: 'SGD 一步', detail: 'η = 0.1' },
  ],
  rules: [
    { label: '输入', value: 'x（2 维）、w（2 维）、偏置 b、目标 t' },
    { label: '依次要填', value: 'z → a → L → δ → 三个梯度 → 三个更新后的参数' },
    {
      label: 'ROM',
      value:
        'σ(−3)=0.047 σ(−2)=0.119 σ(−1)=0.269 σ(0)=0.5 σ(1)=0.731 σ(2)=0.881 σ(3)=0.953 σ(4)=0.982',
    },
  ],
  ledger: (state) => [
    { label: 'x', value: state.x.join(' '), tone: 'observe' },
    { label: 'w / b', value: `${state.w.join(' ')} ／ ${state.b}`, tone: 'observe' },
    { label: '目标 t', value: String(state.target), tone: 'observe' },
    {
      label: 'σ ROM 表',
      value:
        'σ(−3)=0.047 σ(−2)=0.119 σ(−1)=0.269 σ(0)=0.5 σ(1)=0.731 σ(2)=0.881 σ(3)=0.953 σ(4)=0.982',
      tone: 'observe',
    },
  ],
  meta: {
    id: 'b0',
    code: 'B0',
    title: '单神经元',
    role: '你是链式法则本身：一个神经元的完整反向传播',
    intro:
      '前向三个数，反向三个梯度，最后 SGD 一步。链式法则不是背公式：δ = 2(a−t)·σ′(z)，σ′(z) = a(1−a)，每个参数的梯度是 δ 乘上它前面的输入。',
    minutes: 12,
    series: 'AI',
  },
}

export const b0Neuron = makeNumMachine<B0State>(SPEC)
export const B0_META = SPEC.meta
