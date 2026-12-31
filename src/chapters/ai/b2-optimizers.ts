/**
 * B2 · 优化器 —— 同一个梯度，三种走法。
 *
 * SGD 直接走；Momentum 把历史速度攒起来；Adam 还要除以梯度大小的滑动平均并做偏修正。
 * Adam 从第 2 步开始（第 1 步的 m̂、v̂ 与 w 已给定），偏修正分母 1−β^t 由 ROM 表给出。
 */

import { Rng } from '../../core/prng'
import { adamStep, momentumStep, sgdScalar } from '../../domains/ai'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface B2State extends NumLevelState {
  readonly w0: number
  readonly g1: number
  readonly g2: number
  /** Adam 第 1 步之后的 w（给定，不要求填） */
  readonly w1a: number
  /** Adam 第 1 步的一二阶矩（给定） */
  readonly m1a: number
  readonly v1a: number
}

interface B2Variant {
  readonly w0: number
  readonly g1: number
  readonly g2: number
}

const ETA = 0.1
const BETA1 = 0.9
const BETA2 = 0.5
const CORR1 = 0.19 // 1 − 0.9²
const CORR2 = 0.75 // 1 − 0.5²
const EPS = 0.5

const VARIANTS: readonly B2Variant[] = [
  { w0: 2, g1: 2, g2: -1 },
  { w0: 3, g1: 1, g2: 2 },
  { w0: 1, g1: 2, g2: 1 },
  { w0: 2, g1: 1, g2: -2 },
]

/** 依次：SGD 两步 → 动量的 m1/w1/m2/w2 → Adam 的 m2/v2/m̂/v̂/w。 */
export const B2_KEYS = [
  'w1s',
  'w2s',
  'm1',
  'w1m',
  'm2',
  'w2m',
  'm2a',
  'v2a',
  'mh2',
  'vh2',
  'w2a',
] as const

export function b2ExpectedNums(state: B2State): number[] {
  const sgd1 = sgdScalar(state.w0, state.g1, ETA)
  const sgd2 = sgdScalar(sgd1, state.g2, ETA)
  const mo1 = momentumStep(state.w0, 0, state.g1, ETA, BETA1)
  const mo2 = momentumStep(mo1.w, mo1.m, state.g2, ETA, BETA1)
  const ad = adamStep(
    state.w1a,
    state.m1a,
    state.v1a,
    state.g2,
    ETA,
    BETA1,
    BETA2,
    CORR1,
    CORR2,
    EPS,
  )
  return [sgd1, sgd2, mo1.m, mo1.w, mo2.m, mo2.w, ad.m, ad.v, ad.mhat, ad.vhat, ad.w]
}

/** √ ROM：本变体可能出现的 √v̂ 值（含第 1 步，供第 2 步查表）。 */
export function b2SqrtRom(
  state: B2State,
): readonly { readonly x: number; readonly sqrt: number }[] {
  const vhat1 = state.v1a / CORR2
  const vh2For = (g2sq: number) => (BETA2 * state.v1a + (1 - BETA2) * g2sq) / CORR2
  const rows = [
    { x: vhat1, sqrt: Math.sqrt(vhat1) },
    { x: vh2For(1), sqrt: Math.sqrt(vh2For(1)) },
    { x: vh2For(4), sqrt: Math.sqrt(vh2For(4)) },
  ]
  const seen = new Set<string>()
  return rows.filter((r) => {
    const key = r.x.toFixed(3)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function makeState(seed: string): B2State {
  const rng = new Rng(`b2:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as B2Variant
  const first = adamStep(variant.w0, 0, 0, variant.g1, ETA, BETA1, BETA2, 1 - BETA1, 1 - BETA2, EPS)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    w0: variant.w0,
    g1: variant.g1,
    g2: variant.g2,
    w1a: first.w,
    m1a: first.m,
    v1a: first.v,
  }
}

const B2_HINTS = [
  'SGD 第 1 步：w − 0.1·g1。',
  'SGD 第 2 步：上一步结果 − 0.1·g2。',
  '动量 m1 = 0.9·0 + g1（初速为 0）。',
  'w1m = w0 − 0.1·m1。',
  'm2 = 0.9·m1 + g2（速度要攒历史）。',
  'w2m = w1m − 0.1·m2。',
  'm2 = 0.9·m1a + 0.1·g2（β1 = 0.9）。',
  'v2 = 0.5·v1a + 0.5·g2²（β2 = 0.5，平方项）。',
  'm̂ = m2 / 0.19（偏修正 1 − 0.9²，查 ROM 表）。',
  'v̂ = v2 / 0.75（偏修正 1 − 0.5²，查 ROM 表）。',
  'w2a = w1a − 0.1·m̂/(√v̂ + 0.5)，√v̂ 查 √ ROM 表。',
]

const B2_TOL = [0.02, 0.02, 0, 0.02, 0.02, 0.02, 0.02, 0.02, 0.05, 0.05, 0.05]

const SPEC: NumMachineSpec<B2State> = {
  machineId: 'ai.optimizers',
  keys: B2_KEYS,
  hints: B2_HINTS,
  tolerances: B2_TOL,
  init: makeState,
  expectedNums: b2ExpectedNums,
  phases: [
    { title: 'SGD', detail: '走一步看一步' },
    { title: 'Momentum', detail: '速度攒历史' },
    { title: 'Adam', detail: '偏修正 + 自适应步长' },
  ],
  rules: [
    { label: '输入', value: '初始 w、两个方向的梯度 g1、g2（同一参数的两个时刻）' },
    { label: '依次要填', value: 'SGD ×2 → Momentum ×4 → Adam 第 2 步 ×5' },
    { label: 'ROM', value: '偏修正分母 0.19（=1−0.9²）、0.75（=1−0.5²）；√v̂ 见下方 √ 表' },
  ],
  ledger: (state) => [
    {
      label: 'w0 与梯度',
      value: `w0=${state.w0}  g1=${state.g1}  g2=${state.g2}`,
      tone: 'observe',
    },
    {
      label: 'Adam 第 1 步（给定）',
      value: `m1a=${round3(state.m1a)}  v1a=${round3(state.v1a)}  m̂1=${round3(state.m1a / 0.1)}  v̂1=${round3(state.v1a / 0.5)}  w1a=${round3(state.w1a)}`,
      tone: 'observe',
    },
    {
      label: '√ ROM 表',
      value: b2SqrtRom(state)
        .map((r) => `√${round3(r.x)}=${round3(r.sqrt)}`)
        .join('  '),
      tone: 'observe',
    },
    { label: '偏修正 ROM', value: '1−0.9²=0.19   1−0.5²=0.75', tone: 'observe' },
  ],
  meta: {
    id: 'b2',
    code: 'B2',
    title: '优化器',
    role: '你是参数更新那一拍：SGD、Momentum、Adam 各走两步',
    intro:
      '同一个梯度，三种走法：SGD 只看眼前；Momentum 把速度攒起来冲过小沟坎；Adam 再除以梯度大小的滑动平均，让大梯度变小步。偏修正和 √v̂ 都在 ROM 表里，你只负责算对每一个中间量。',
    minutes: 12,
    series: 'AI',
  },
}

function round3(v: number): string {
  return String(Math.round(v * 1000) / 1000)
}

export const b2Optimizers = makeNumMachine<B2State>(SPEC)
export const B2_META = SPEC.meta
