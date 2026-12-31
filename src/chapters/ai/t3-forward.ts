/**
 * T3 · 一层前向 —— 你是 Transformer 的一层：LN → 注意力 → 残差 → FFN。
 *
 * 单 token，注意力退化为恒等（权重 1，输出 = 给定的 v）：
 * 手算 LN 的均值/方差/归一化值，加 γβ，加上注意力输出得残差，
 * 过 ReLU 隐层与第二个矩阵。种子保证全程整数。
 */

import { Rng } from '../../core/prng'
import { layerNorm, relu } from '../../domains/ai'
import { dot } from '../../domains/rec'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface T3State extends NumLevelState {
  readonly x: readonly number[]
  readonly gamma: readonly number[]
  readonly beta: readonly number[]
  readonly v: readonly number[]
  readonly w1: readonly (readonly number[])[]
  readonly w2: readonly (readonly number[])[]
}

interface T3Variant {
  readonly x: readonly number[]
  readonly gamma: readonly number[]
  readonly beta: readonly number[]
  readonly v: readonly number[]
  readonly w1: readonly (readonly number[])[]
  readonly w2: readonly (readonly number[])[]
}

const VARIANTS: readonly T3Variant[] = [
  {
    x: [1, 5],
    gamma: [1, 2],
    beta: [0, 1],
    v: [1, 0],
    w1: [
      [1, -1],
      [0, 2],
    ],
    w2: [
      [1, 1],
      [2, 0],
    ],
  },
  {
    x: [2, 4],
    gamma: [2, 1],
    beta: [1, 0],
    v: [0, 2],
    w1: [
      [1, 1],
      [-1, 2],
    ],
    w2: [
      [0, 1],
      [1, 1],
    ],
  },
  {
    x: [0, 6],
    gamma: [1, 1],
    beta: [2, 0],
    v: [2, 1],
    w1: [
      [2, 0],
      [1, 1],
    ],
    w2: [
      [1, 2],
      [1, 0],
    ],
  },
]

/** 依次：μ、σ²、x̂ ×2、LN 输出 ×2、残差 ×2、隐层 ×2、FFN 输出 ×2。 */
export const T3_KEYS = [
  'mu',
  'var',
  'xh0',
  'xh1',
  'l0',
  'l1',
  'r0',
  'r1',
  'h0',
  'h1',
  'o0',
  'o1',
] as const

export function t3ExpectedNums(state: T3State): number[] {
  const ln = layerNorm(state.x, state.gamma, state.beta)
  const res = ln.y.map((v, i) => v + (state.v[i] as number))
  const hidden = state.w1.map((row) => relu(dot(row, res)))
  const out = state.w2.map((row) => dot(row, hidden))
  return [
    ln.mean,
    ln.variance,
    ln.xhat[0] as number,
    ln.xhat[1] as number,
    ln.y[0] as number,
    ln.y[1] as number,
    res[0] as number,
    res[1] as number,
    hidden[0] as number,
    hidden[1] as number,
    out[0] as number,
    out[1] as number,
  ]
}

function makeState(seed: string): T3State {
  const rng = new Rng(`t3:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as T3Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    x: variant.x,
    gamma: variant.gamma,
    beta: variant.beta,
    v: variant.v,
    w1: variant.w1,
    w2: variant.w2,
  }
}

const T3_HINTS = [
  'μ = 两个分量的平均。',
  'σ² = 各分量与均值之差的平方的平均（总体方差）。',
  'x̂0 = (x0 − μ)/σ。种子保证 σ 是整数。',
  'x̂1 = (x1 − μ)/σ。',
  'l0 = γ0·x̂0 + β0。',
  'l1 = γ1·x̂1 + β1。',
  'r0 = l0 + v0（单 token 注意力输出就是 v）。',
  'r1 = l1 + v1。',
  'h0 = ReLU(w1 第 0 行与残差的点积)。',
  'h1 = ReLU(w1 第 1 行与残差的点积)。',
  'o0 = w2 第 0 行与隐层的点积。',
  'o1 = w2 第 1 行与隐层的点积。',
]

const T3_TOL = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]

const SPEC: NumMachineSpec<T3State> = {
  machineId: 'ai.block-forward',
  keys: T3_KEYS,
  hints: T3_HINTS,
  tolerances: T3_TOL,
  init: makeState,
  expectedNums: t3ExpectedNums,
  phases: [
    { title: 'LayerNorm', detail: 'μ → σ² → x̂ → γβ' },
    { title: '注意力与残差', detail: '单 token 输出 = v' },
    { title: 'FFN', detail: 'ReLU 隐层 → 第二个矩阵' },
  ],
  rules: [
    { label: '输入', value: 'x（2 维）、γ/β、注意力输出 v（已给定）、两个 2×2 矩阵' },
    { label: '依次要填', value: 'μ → σ² → x̂ ×2 → LN ×2 → 残差 ×2 → 隐层 ×2 → 输出 ×2' },
    { label: '注意', value: '单 token 注意力权重恒为 1，所以输出就是 v；本关全程整数' },
  ],
  ledger: (state) => [
    { label: 'x', value: state.x.join(' '), tone: 'observe' },
    { label: 'γ / β', value: state.gamma.join(' '), tone: 'observe' },
    { label: '注意力输出 v', value: state.v.join(' '), tone: 'observe' },
    {
      label: 'w1（FFN 第一层）',
      value: state.w1.map((r) => r.join(' ')).join(' ｜ '),
      tone: 'observe',
    },
    {
      label: 'w2（FFN 第二层）',
      value: state.w2.map((r) => r.join(' ')).join(' ｜ '),
      tone: 'observe',
    },
  ],
  meta: {
    id: 't3',
    code: 'T3',
    title: '一层前向',
    role: '你是 Transformer 的一层：LN → 注意力 → 残差 → FFN，逐个中间值',
    intro:
      '把一层拆开看：LayerNorm 的均值方差、归一化、γβ 缩放；注意力在单 token 下退化为恒等；残差相加；FFN 两层矩阵夹一个 ReLU。全程整数，没有一个数可以蒙。',
    minutes: 18,
    series: 'AI',
  },
}

export const t3Forward = makeNumMachine<T3State>(SPEC)
export const T3_META = SPEC.meta
