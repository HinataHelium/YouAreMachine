/**
 * E4 · ECDH —— 双方各自算出同一个点。
 *
 * F17 曲线 y² = x³ + 2x + 2，G = (5, 1)，a、b 两人的私钥已点名。
 * Alice 算 A = aG（公钥），Bob 算 B = bG；共享点 S = a·B = b·A。
 * 四个点都要手算——中间就是 E3 的 double-and-add，逆元查 ROM 表。
 */

import { Rng } from '../../core/prng'
import { type Curve, type Point, scalarMul } from '../../domains/ecc'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export const E4_CURVE: Curve = { p: 17, a: 2, b: 2 }
export const E4_G: Point = [5, 1]

export interface E4State extends NumLevelState {
  readonly a: number
  readonly b: number
  readonly G: Point
  readonly curve: Curve
}

interface E4Variant {
  readonly a: number
  readonly b: number
}

const VARIANTS: readonly E4Variant[] = [
  { a: 2, b: 3 },
  { a: 2, b: 5 },
  { a: 3, b: 4 },
  { a: 4, b: 5 },
]

/** 依次：A=aG (x,y)、B=bG (x,y)、S1=a·B (x,y)、S2=b·A (x,y)。 */
export const E4_KEYS = ['ax', 'ay', 'bx', 'by', 's1x', 's1y', 's2x', 's2y'] as const

export function e4ExpectedNums(state: E4State): number[] {
  const { G, curve } = state
  const A = scalarMul(state.a, G, curve) as Point
  const B = scalarMul(state.b, G, curve) as Point
  const S1 = scalarMul(state.a, B, curve) as Point
  const S2 = scalarMul(state.b, A, curve) as Point
  return [A[0], A[1], B[0], B[1], S1[0], S1[1], S2[0], S2[1]]
}

function makeState(seed: string): E4State {
  const rng = new Rng(`e4:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as E4Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    a: variant.a,
    b: variant.b,
    G: E4_G,
    curve: E4_CURVE,
  }
}

const E4_HINTS = [
  'A = a·G：a=2 就是倍点 G，a=3 是倍点再 +G，a=4 是连续两次倍点。写 x。',
  '同一点 A 的 y。',
  'B = b·G：同上，用 b 做标量。写 x。',
  '同一点 B 的 y。',
  'S1 = a·B = a·(bG)：把 B 当作底点，a 做标量。写 x。',
  '同一点 S1 的 y。',
  'S2 = b·A：把 A 当作底点，b 做标量。写 x——它应该和 S1 相同。',
  '同一点 S2 的 y。',
]

const SPEC: NumMachineSpec<E4State> = {
  machineId: 'ecc.ecdh',
  keys: E4_KEYS,
  hints: E4_HINTS,
  tolerances: new Array(E4_KEYS.length).fill(0) as number[],
  init: makeState,
  expectedNums: e4ExpectedNums,
  phases: [
    { title: '公钥', detail: 'A = aG，B = bG' },
    { title: '共享点', detail: 'a·B 与 b·A' },
  ],
  rules: [
    { label: '曲线与基点', value: 'F17：y² = x³ + 2x + 2，G = (5, 1)，G 的阶为 19' },
    { label: '私钥', value: 'Alice 的 a、Bob 的 b 见状态账本；只写点坐标，私钥不出本屏' },
    { label: '依次要填', value: 'A(2) → B(2) → S1=a·B(2) → S2=b·A(2)' },
  ],
  ledger: (state) => [
    { label: 'G', value: `(${state.G[0]},${state.G[1]})　阶 19`, tone: 'observe' },
    { label: '私钥', value: `a=${state.a}　b=${state.b}`, tone: 'observe' },
    {
      label: '模 17 逆元表（1→16）',
      value: '1 9 6 13 7 3 5 15 2 12 14 10 4 11 8 16',
      tone: 'observe',
    },
  ],
  meta: {
    id: 'e4',
    code: 'E4',
    title: 'ECDH',
    role: '你是那一对端点：各自乘私钥，落在同一个点上',
    intro:
      '双方只交换 A = aG 和 B = bG，各自用私钥再乘对方的点：a·(bG) = b·(aG)。攻击者看得到两个点，却算不出乘了几。四个点都手算。',
    minutes: 12,
    series: '椭圆曲线',
  },
}

export const e4Ecdh = makeNumMachine<E4State>(SPEC)
export const E4_META = SPEC.meta
