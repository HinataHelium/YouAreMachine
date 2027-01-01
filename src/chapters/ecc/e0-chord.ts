/**
 * E0 · 曲线上的点加法 —— 弦交第三点，再关于 x 轴反射。
 *
 * 实数曲线 y² = x³ − 4x + 4 上的两个点 P、Q 已给出（就在曲线上）。
 * 手算：斜率 m → 第三交点横坐标 x3 = m² − x1 − x2 → 反射后的 y3。
 */

import { Rng } from '../../core/prng'
import { type Point, realChord } from '../../domains/ecc'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface E0State extends NumLevelState {
  readonly P: Point
  readonly Q: Point
}

interface E0Variant {
  readonly P: Point
  readonly Q: Point
}

/** 四个变体都在 y² = x³ − 4x + 4 上，斜率与交点坐标全是整数。 */
const VARIANTS: readonly E0Variant[] = [
  { P: [0, 2], Q: [2, 2] },
  { P: [1, 1], Q: [2, 2] },
  { P: [-2, 2], Q: [0, 2] },
  { P: [-2, 2], Q: [2, 2] },
]

export const E0_CURVE = { a: -4, b: 4 } as const

export const E0_KEYS = ['m', 'x3', 'y3'] as const

export function e0ExpectedNums(state: E0State): number[] {
  const chord = realChord(state.P, state.Q)
  return [chord.m, chord.x3, chord.y3]
}

function makeState(seed: string): E0State {
  const rng = new Rng(`e0:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as E0Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    P: variant.P,
    Q: variant.Q,
  }
}

const E0_HINTS = [
  '斜率 m = (y2 − y1)/(x2 − x1)。',
  'x3 = m² − x1 − x2（弦与曲线的三次方程根之和 = m²）。',
  '先求交点纵坐标 y = y1 + m·(x3 − x1)，再关于 x 轴反射取相反数。',
]

const SPEC: NumMachineSpec<E0State> = {
  machineId: 'ecc.chord',
  keys: E0_KEYS,
  hints: E0_HINTS,
  tolerances: [0.001, 0.001, 0.001],
  init: makeState,
  expectedNums: e0ExpectedNums,
  phases: [
    { title: '斜率', detail: '两点连线' },
    { title: '第三交点', detail: 'x3 = m² − x1 − x2' },
    { title: '反射', detail: 'y 取相反数' },
  ],
  rules: [
    { label: '曲线', value: 'y² = x³ − 4x + 4（实数）' },
    { label: '输入', value: '曲线上的两点 P、Q' },
    { label: '依次要填', value: '斜率 m → 第三交点横坐标 x3 → 反射后的纵坐标 y3' },
  ],
  ledger: (state) => [
    {
      label: 'P / Q',
      value: `P=(${state.P[0]}, ${state.P[1]})　Q=(${state.Q[0]}, ${state.Q[1]})`,
      tone: 'observe',
    },
    { label: '曲线', value: 'y² = x³ − 4x + 4', tone: 'observe' },
  ],
  meta: {
    id: 'e0',
    code: 'E0',
    title: '曲线上的点加法',
    role: '你是那条弦：连线、交第三点、关于 x 轴反射',
    intro:
      '椭圆曲线的加法不是坐标相加，而是几何作图：过 P、Q 作弦交曲线于第三点，再关于 x 轴反射。先在实数曲线上把这三步算出来。',
    minutes: 10,
    series: '椭圆曲线',
  },
}

export const e0Chord = makeNumMachine<E0State>(SPEC)
export const E0_META = SPEC.meta
