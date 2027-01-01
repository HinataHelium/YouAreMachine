/**
 * E3 · 标量乘法 —— double-and-add，每一位决定加不加。
 *
 * F17 曲线 y² = x³ + 2x + 2，G = (5, 1)，4-bit 标量 k（最高位恒为 1）。
 * R 从 G 起步；对剩下的三位从高到低：R = 2R，若该位为 1 再 R = R + G。
 * 每一位写出累加点的坐标——点在跳，你是它跳的那台机器。
 */

import { Rng } from '../../core/prng'
import { type Curve, mod, type Point, pointAdd } from '../../domains/ecc'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export const E3_CURVE: Curve = { p: 17, a: 2, b: 2 }
export const E3_G: Point = [5, 1]

export interface E3State extends NumLevelState {
  readonly k: number
  readonly curve: Curve
  readonly G: Point
}

interface E3Variant {
  readonly k: number
}

/** 4-bit 标量，最高位为 1 → 只需处理低 3 位。 */
const VARIANTS: readonly E3Variant[] = [{ k: 9 }, { k: 11 }, { k: 13 }, { k: 14 }]

export const E3_KEYS = ['x1', 'y1', 'x2', 'y2', 'x3', 'y3'] as const

/** 处理 k 的低 3 位（从高到低）：每步 R = 2R，若位为 1 再 +G；返回每步后的点。 */
export function e3Steps(state: Pick<E3State, 'k' | 'curve' | 'G'>): Point[] {
  const out: Point[] = []
  let R: Point | null = state.G
  for (let bit = 2; bit >= 0; bit--) {
    R = pointAdd(R, R, state.curve)
    if (((state.k >> bit) & 1) === 1) R = pointAdd(R, state.G, state.curve)
    out.push(R as Point)
  }
  return out
}

export function e3ExpectedNums(state: E3State): number[] {
  const steps = e3Steps(state)
  return steps.flatMap((p) => [mod(p[0], state.curve.p), mod(p[1], state.curve.p)])
}

function makeState(seed: string): E3State {
  const rng = new Rng(`e3:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as E3Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    k: variant.k,
    curve: E3_CURVE,
    G: E3_G,
  }
}

const E3_HINTS = [
  '第一位（k 的 bit2）：先 2G（倍点：切线斜率查逆元表），若 bit2=1 再加 G。',
  '同一步的 y。',
  '第二位（bit1）：上一步的点先倍点，若 bit1=1 再加 G。',
  '同一步的 y。',
  '第三位（bit0）：上一步的点先倍点，若 bit0=1 再加 G——终值 = kG。',
  '同一步的 y。',
]

const SPEC: NumMachineSpec<E3State> = {
  machineId: 'ecc.scalar',
  keys: E3_KEYS,
  hints: E3_HINTS,
  tolerances: new Array(E3_KEYS.length).fill(0) as number[],
  init: makeState,
  expectedNums: e3ExpectedNums,
  phases: [
    { title: 'bit2', detail: '2R (+G)' },
    { title: 'bit1', detail: '2R (+G)' },
    { title: 'bit0', detail: '2R (+G)' },
  ],
  rules: [
    { label: '曲线', value: 'F17：y² = x³ + 2x + 2 (mod 17)，G = (5, 1)' },
    { label: '算法', value: 'R ← G；对低 3 位从高到低：R ← 2R；若该位为 1 则 R ← R + G' },
    { label: '依次要填', value: '每一步结束后的 R 的坐标 (x, y)，共 3 步 6 个数' },
  ],
  ledger: (state) => [
    {
      label: 'G / k',
      value: `G=(${state.G[0]},${state.G[1]})　k=${state.k} = ${state.k.toString(2)}₂`,
      tone: 'observe',
    },
    {
      label: '待处理的 3 位',
      value: `${(state.k >> 2) & 1} ${(state.k >> 1) & 1} ${state.k & 1}（从高到低）`,
      tone: 'observe',
    },
    {
      label: '模 17 逆元表（1→16）',
      value: '1 9 6 13 7 3 5 15 2 12 14 10 4 11 8 16',
      tone: 'observe',
    },
  ],
  meta: {
    id: 'e3',
    code: 'E3',
    title: '标量乘法',
    role: '你是 double-and-add：每一位决定加不加',
    intro:
      'k·G 不是把 G 加 k 次，而是把标量写成二进制：每读一位先把累加点翻倍，位为 1 时再加 G。每一步写出累加点的坐标，看着它在 F17 上跳。',
    minutes: 15,
    series: '椭圆曲线',
  },
}

export const e3Scalar = makeNumMachine<E3State>(SPEC)
export const E3_META = SPEC.meta
