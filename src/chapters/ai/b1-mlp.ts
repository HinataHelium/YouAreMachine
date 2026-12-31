/**
 * B1 · 两层网络 —— 2 → 1(ReLU) → 1(σ)，逐节点反向传播。
 *
 * 前向：z_h = w·x（整数）→ a_h = ReLU → z_y = v·a_h（整数）→ y = σ(z_y) → L = ½(y−t)²。
 * 反向：δ_out = (y−t)·y(1−y) → dv = δ_out·a_h → δ_h = δ_out·v·[z_h>0] → dw = δ_h·x。
 * 一个变体故意让 z_h < 0：ReLU 的梯度是 0，整条链到此为止。
 */

import { Rng } from '../../core/prng'
import { mlp211Backward, mlp211Forward } from '../../domains/ai'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface B1State extends NumLevelState {
  readonly x: readonly number[]
  readonly w1: readonly number[]
  readonly v: number
  readonly target: number
}

interface B1Variant {
  readonly x: readonly number[]
  readonly w1: readonly number[]
  readonly v: number
  readonly target: number
}

/** 约束：z_y = v·relu(w·x) 落在 [−3, 4]。第二个变体 z_h < 0。 */
const VARIANTS: readonly B1Variant[] = [
  { x: [1, 2], w1: [1, 0], v: 2, target: 0 },
  { x: [2, 1], w1: [-1, 1], v: 2, target: 1 },
  { x: [1, 3], w1: [1, 1], v: 1, target: 0 },
]

/** 依次：z_h、a_h、z_y、y、L、δ_out、dv、δ_h、dw1、dw2。 */
export const B1_KEYS = ['zh', 'ah', 'zy', 'y', 'L', 'dout', 'dv', 'dh', 'dw1', 'dw2'] as const

export function b1ExpectedNums(state: B1State): number[] {
  const fwd = mlp211Forward(state.x, state.w1, state.v, state.target)
  const back = mlp211Backward(state.x, state.v, state.target, fwd)
  return [
    fwd.zh,
    fwd.ah,
    fwd.zy,
    fwd.y,
    fwd.loss,
    back.deltaOut,
    back.dv,
    back.deltaH,
    back.dw1[0] as number,
    back.dw1[1] as number,
  ]
}

function makeState(seed: string): B1State {
  const rng = new Rng(`b1:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as B1Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    x: variant.x,
    w1: variant.w1,
    v: variant.v,
    target: variant.target,
  }
}

const B1_HINTS = [
  'z_h = w·x（两个权重与两个输入的点积），整数。',
  'a_h = ReLU(z_h)：正数原样，负数归 0。',
  'z_y = v·a_h，整数。',
  'y = σ(z_y)，查 σ ROM 表。',
  'L = ½(y − t)²。',
  'δ_out = (y − t)·y·(1−y)。σ′(z_y) = y(1−y)。',
  'dv = δ_out·a_h。',
  'δ_h = δ_out·v·[z_h > 0]。z_h ≤ 0 时 ReLU 导数是 0。',
  'dw1 = δ_h·x0。',
  'dw2 = δ_h·x1。',
]

const B1_TOL = [0, 0, 0, 0.01, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02]

const SPEC: NumMachineSpec<B1State> = {
  machineId: 'ai.mlp211',
  keys: B1_KEYS,
  hints: B1_HINTS,
  tolerances: B1_TOL,
  init: makeState,
  expectedNums: b1ExpectedNums,
  phases: [
    { title: '前向', detail: '隐层 ReLU → 输出 σ → 损失' },
    { title: '输出层反向', detail: 'δ_out → dv' },
    { title: '隐层反向', detail: 'δ_h → 两个 dw' },
  ],
  rules: [
    { label: '输入', value: 'x（2 维）→ 隐层 1 个 ReLU 单元 → 输出 1 个 σ 单元，目标 t' },
    { label: '依次要填', value: 'z_h → a_h → z_y → y → L → δ_out → dv → δ_h → dw ×2' },
    { label: '注意', value: '有一个变体 z_h < 0：ReLU 导数为 0，后面整条链都是 0' },
    {
      label: 'σ ROM 表',
      value:
        'σ(−3)=0.047 σ(−2)=0.119 σ(−1)=0.269 σ(0)=0.5 σ(1)=0.731 σ(2)=0.881 σ(3)=0.953 σ(4)=0.982',
    },
  ],
  ledger: (state) => [
    { label: 'x', value: state.x.join(' '), tone: 'observe' },
    { label: 'w（隐层权重）', value: state.w1.join(' '), tone: 'observe' },
    { label: 'v（输出权重）', value: String(state.v), tone: 'observe' },
    { label: '目标 t', value: String(state.target), tone: 'observe' },
    {
      label: 'σ ROM 表',
      value:
        'σ(−3)=0.047 σ(−2)=0.119 σ(−1)=0.269 σ(0)=0.5 σ(1)=0.731 σ(2)=0.881 σ(3)=0.953 σ(4)=0.982',
      tone: 'observe',
    },
  ],
  meta: {
    id: 'b1',
    code: 'B1',
    title: '两层网络',
    role: '你是反向传播本身：从损失出发，一个节点一个节点推回去',
    intro:
      '2 → 1(ReLU) → 1(σ) 是能完整手推的最小网络。先走前向，再从 δ_out 往回推：输出层、隐层、两个输入权重。小心那个 ReLU 关死的分支。',
    minutes: 18,
    series: 'AI',
  },
}

export const b1Mlp = makeNumMachine<B1State>(SPEC)
export const B1_META = SPEC.meta
