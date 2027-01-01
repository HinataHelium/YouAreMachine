/**
 * E2 · 点加与倍点 —— mod 17 手算斜率公式。
 *
 * F17 曲线 y² = x³ + 2x + 2 上给出 P、Q 与 R：
 * 1) 算 P + Q：dx 的逆元（查表）→ 斜率 m → x3 → y3；
 * 2) 算 2R：分母 2y → 逆元 → 切线斜率 m = (3x² + a)·inv → x3 → y3。
 */

import { Rng } from '../../core/prng'
import { type Curve, invMod, mod, type Point } from '../../domains/ecc'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export const E2_CURVE: Curve = { p: 17, a: 2, b: 2 }

export interface E2State extends NumLevelState {
  readonly P: Point
  readonly Q: Point
  readonly R: Point
  readonly curve: Curve
}

interface E2Variant {
  readonly P: Point
  readonly Q: Point
  readonly R: Point
}

const VARIANTS: readonly E2Variant[] = [
  { P: [3, 1], Q: [9, 1], R: [0, 6] },
  { P: [5, 1], Q: [6, 3], R: [5, 1] },
  { P: [10, 6], Q: [5, 16], R: [9, 1] },
  { P: [7, 6], Q: [9, 16], R: [10, 6] },
]

/** 依次：P+Q 的 inv(dx)、m、x3、y3；2R 的分母 2y、inv、m、x3、y3。 */
export const E2_KEYS = [
  'invDx',
  'mAdd',
  'xAdd',
  'yAdd',
  'den',
  'invDen',
  'mDbl',
  'xDbl',
  'yDbl',
] as const

export function e2ExpectedNums(state: E2State): number[] {
  const { p, a } = state.curve
  const [x1, y1] = state.P
  const [x2, y2] = state.Q
  const invDx = invMod(mod(x2 - x1, p), p)
  const mAdd = mod((y2 - y1) * invDx, p)
  const xAdd = mod(mAdd * mAdd - x1 - x2, p)
  const yAdd = mod(mAdd * (x1 - xAdd) - y1, p)

  const [rx, ry] = state.R
  const den = mod(2 * ry, p)
  const invDen = invMod(den, p)
  const mDbl = mod((3 * rx * rx + a) * invDen, p)
  const xDbl = mod(mDbl * mDbl - 2 * rx, p)
  const yDbl = mod(mDbl * (rx - xDbl) - ry, p)
  return [invDx, mAdd, xAdd, yAdd, den, invDen, mDbl, xDbl, yDbl]
}

function makeState(seed: string): E2State {
  const rng = new Rng(`e2:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as E2Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    P: variant.P,
    Q: variant.Q,
    R: variant.R,
    curve: E2_CURVE,
  }
}

const E2_HINTS = [
  'inv(dx)：dx = x2 − x1 mod 17，查 1–16 的逆元表。',
  'm = (y2 − y1)·inv(dx) mod 17。',
  'x3 = m² − x1 − x2 mod 17。',
  'y3 = m·(x1 − x3) − y1 mod 17。',
  '分母 = 2·y mod 17（切线公式的分母）。',
  'inv(分母)：查逆元表。',
  '切线斜率 m = (3x² + a)·inv(2y) mod 17，a = 2。',
  'x3 = m² − 2x mod 17。',
  'y3 = m·(x − x3) − y mod 17。',
]

const SPEC: NumMachineSpec<E2State> = {
  machineId: 'ecc.add',
  keys: E2_KEYS,
  hints: E2_HINTS,
  tolerances: new Array(E2_KEYS.length).fill(0) as number[],
  init: makeState,
  expectedNums: e2ExpectedNums,
  phases: [
    { title: 'P + Q', detail: '割线斜率' },
    { title: '2R', detail: '切线斜率' },
  ],
  rules: [
    { label: '曲线', value: 'F17：y² = x³ + 2x + 2 (mod 17)' },
    { label: '依次要填', value: 'P+Q：inv(dx) → m → x3 → y3；2R：分母 → inv → m → x3 → y3' },
    { label: 'ROM', value: '1–16 的模 17 逆元表在下方状态账本里' },
  ],
  ledger: (state) => [
    {
      label: 'P / Q / R',
      value: `P=(${state.P[0]},${state.P[1]})　Q=(${state.Q[0]},${state.Q[1]})　R=(${state.R[0]},${state.R[1]})`,
      tone: 'observe',
    },
    {
      label: '模 17 逆元表（1→16）',
      value: '1 9 6 13 7 3 5 15 2 12 14 10 4 11 8 16',
      tone: 'observe',
    },
  ],
  meta: {
    id: 'e2',
    code: 'E2',
    title: '点加与倍点',
    role: '你是斜率公式：mod 17 上的割线与切线',
    intro:
      '有限域上没有"弦"可画，但斜率公式照旧成立：点加的斜率是割线，倍点的斜率是切线。模 17 的逆元查表，其余每一步都是乘减取模。',
    minutes: 15,
    series: '椭圆曲线',
  },
}

export const e2Add = makeNumMachine<E2State>(SPEC)
export const E2_META = SPEC.meta
