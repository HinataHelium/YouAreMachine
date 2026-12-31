/**
 * T1 · 单头注意力 —— 你是 softmax 那一拍。
 *
 * 两个 token，d_k = 4：手算两个原始分数（整数点积），除以 √4 = 2，
 * 查 exp ROM 表做二元 softmax 得权重，再加权 V 得输出。
 */

import { Rng } from '../../core/prng'
import { attendOut, softmaxTwo } from '../../domains/ai'
import { dot } from '../../domains/rec'
import type { LabMeta } from '../lab/common'
import { approx, makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface T1State extends NumLevelState {
  readonly q: readonly number[]
  readonly keys: readonly (readonly number[])[]
  readonly values: readonly (readonly number[])[]
}

interface T1Variant {
  readonly q: readonly number[]
  readonly keys: readonly (readonly number[])[]
  readonly values: readonly (readonly number[])[]
}

/** 约束：q·k 都是偶数（缩放后 0–4），且不相等。 */
const VARIANTS: readonly T1Variant[] = [
  {
    q: [1, 1, 2, 0],
    keys: [
      [1, 3, 0, 2],
      [2, 2, 1, 0],
    ],
    values: [
      [2, 0],
      [1, 3],
    ],
  },
  {
    q: [2, 1, 0, 1],
    keys: [
      [1, 2, 3, 0],
      [0, 4, 1, 2],
    ],
    values: [
      [3, 1],
      [0, 2],
    ],
  },
  {
    q: [1, 2, 1, 0],
    keys: [
      [3, 1, 1, 2],
      [1, 0, 3, 2],
    ],
    values: [
      [1, 2],
      [2, 2],
    ],
  },
  {
    q: [3, 1, 0, 1],
    keys: [
      [1, 1, 2, 2],
      [0, 2, 4, 0],
    ],
    values: [
      [2, 3],
      [1, 0],
    ],
  },
]

/** 依次：原始分数 ×2 → 缩放分数 ×2 → softmax 权重 ×2 → 输出 ×2。 */
export const T1_KEYS = ['s0', 's1', 'x0', 'x1', 'w0', 'w1', 'y0', 'y1'] as const

export function t1ExpectedNums(state: T1State): number[] {
  const raw = state.keys.map((k) => dot(state.q, k))
  const scaled = raw.map((s) => s / 2)
  const [w0, w1] = softmaxTwo(scaled[0] as number, scaled[1] as number)
  const y = attendOut([w0, w1], state.values)
  return [
    raw[0] as number,
    raw[1] as number,
    scaled[0] as number,
    scaled[1] as number,
    w0,
    w1,
    y[0] as number,
    y[1] as number,
  ]
}

function makeState(seed: string): T1State {
  const rng = new Rng(`t1:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as T1Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    q: variant.q,
    keys: variant.keys,
    values: variant.values,
  }
}

const T1_HINTS = [
  '原始分数 = q 与 key0 的点积，整数。',
  '原始分数 = q 与 key1 的点积，整数。',
  '缩放 = 原始分数 ÷ √4，即除以 2。',
  '缩放 = 原始分数 ÷ 2。',
  'w0 = e^{x0}/(e^{x0}+e^{x1})，exp 查界面 ROM 表（x 在 0–4 内）。',
  'w1 = 1 − w0。',
  'y0 = w0·v0[0] + w1·v1[0]，加权求和。',
  'y1 = w0·v0[1] + w1·v1[1]。',
]

const T1_TOL = [0, 0, 0, 0, 0.02, 0.02, 0.05, 0.05]

const SPEC: NumMachineSpec<T1State> = {
  machineId: 'ai.attention',
  keys: T1_KEYS,
  hints: T1_HINTS,
  tolerances: T1_TOL,
  init: makeState,
  expectedNums: t1ExpectedNums,
  phases: [
    { title: '原始分数', detail: 'q·k 点积' },
    { title: '缩放', detail: '÷ √d_k = ÷ 2' },
    { title: 'softmax', detail: 'exp ROM 表归一' },
    { title: '加权 V', detail: 'Σ w·v' },
  ],
  rules: [
    { label: '输入', value: 'q、k0、k1（4 维），v0、v1（2 维）' },
    { label: '依次要填', value: '原始分数 ×2 → 缩放 ×2 → 权重 ×2 → 输出 ×2' },
    { label: 'ROM', value: 'exp 表只到 e^4；缩放分数已保证落在 0–4' },
  ],
  ledger: (state) => [
    { label: 'q', value: state.q.join(' '), tone: 'observe' },
    { label: 'k0 / k1', value: state.keys.map((k) => k.join(' ')).join(' ｜ '), tone: 'observe' },
    { label: 'v0 / v1', value: state.values.map((v) => v.join(' ')).join(' ｜ '), tone: 'observe' },
    {
      label: 'exp ROM 表',
      value: 'e^0=1  e^1=2.718  e^2=7.389  e^3=20.086  e^4=54.598',
      tone: 'observe',
    },
  ],
  meta: {
    id: 't1',
    code: 'T1',
    title: '单头注意力',
    role: '你是 softmax 那一拍：分数 → 缩放 → 归一 → 加权',
    intro:
      '两个 token 抢一次注意力：点积打分、除以 √d_k、查 exp 表归一化，最后用权重把两个 V 加起来。每一步都是手算，exp 表只查不算。',
    minutes: 20,
    series: 'AI',
  } satisfies LabMeta,
}

export const t1Attention = makeNumMachine<T1State>(SPEC)
export const T1_META = SPEC.meta

/** UI 用：给定的缩放分数是否在 ROM 范围内（只做展示守卫）。 */
export function t1InRomRange(state: T1State, index: number): boolean {
  const expected = t1ExpectedNums(state)
  return (
    approx(expected[index] as number, Math.round(expected[index] as number), 0) &&
    expected[index]! >= 0 &&
    expected[index]! <= 4
  )
}
