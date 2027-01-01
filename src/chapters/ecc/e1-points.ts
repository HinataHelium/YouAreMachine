/**
 * E1 · 有限域上的点集 —— 曲线变成一堆散点，数出群阶。
 *
 * F17 上的曲线 y² = x³ + 2x + 2：对每个 x（0…16）数 y 有几个解（0 / 1 / 2），
 * 再加总得仿射点数，最后别忘了无穷远点。
 */

import { Rng } from '../../core/prng'
import { type Curve, yCounts } from '../../domains/ecc'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export const E1_CURVE: Curve = { p: 17, a: 2, b: 2 }

export interface E1State extends NumLevelState {
  /** 只用于把 x 列表展示给界面；曲线固定 */
  readonly curve: Curve
}

export const E1_KEYS = [
  'c0',
  'c1',
  'c2',
  'c3',
  'c4',
  'c5',
  'c6',
  'c7',
  'c8',
  'c9',
  'c10',
  'c11',
  'c12',
  'c13',
  'c14',
  'c15',
  'c16',
  'affine',
  'group',
] as const

export function e1ExpectedNums(state: E1State): number[] {
  const counts = yCounts(state.curve)
  const affine = counts.reduce((a, b) => a + b, 0)
  return [...counts, affine, affine + 1]
}

function makeState(seed: string): E1State {
  // E1 的曲线固定；seed 只用来让"已填进度"从头开始
  void new Rng(`e1:${seed}`)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    curve: E1_CURVE,
  }
}

const E1_HINTS = [
  ...Array.from(
    { length: 17 },
    (_, x) => `x=${x} 时 y² = x³+2x+2 mod 17 有几个 y 解？写 0、1 或 2。`,
  ),
  '仿射点数 = 每列解的个数之和。',
  '群阶 = 仿射点数 + 1（别忘了无穷远点）。',
]

const SPEC: NumMachineSpec<E1State> = {
  machineId: 'ecc.points',
  keys: E1_KEYS,
  hints: E1_HINTS,
  tolerances: new Array(E1_KEYS.length).fill(0) as number[],
  init: makeState,
  expectedNums: e1ExpectedNums,
  phases: [
    { title: '逐 x 数 y', detail: '0 / 1 / 2 个解' },
    { title: '仿射点数', detail: '全部加起来' },
    { title: '群阶', detail: '再加无穷远点' },
  ],
  rules: [
    { label: '曲线', value: 'F17：y² = x³ + 2x + 2 (mod 17)' },
    { label: '依次要填', value: 'x = 0…16 各自的 y 解个数 → 仿射点数 → 群阶' },
    { label: '捷径', value: '先列出模 17 的平方剩余（0²…8²），再对每个 x 查右端是否在其中' },
  ],
  ledger: (state) => [
    { label: '曲线', value: 'y² = x³ + 2x + 2 (mod 17)', tone: 'observe' },
    {
      label: '模 17 平方剩余',
      value: '0²=0 1²=1 2²=4 3²=9 4²=16 5²=8 6²=2 7²=15 8²=13',
      tone: 'observe',
    },
    {
      label: '已数的列',
      value:
        state.nums.length === 0
          ? '—'
          : state.nums
              .slice(0, 17)
              .map((v, x) => `${x}:${v}`)
              .join(' '),
    },
  ],
  meta: {
    id: 'e1',
    code: 'E1',
    title: '有限域上的点集',
    role: '你是枚举器：对每个 x 数出 y 有几个解',
    intro:
      '把曲线从实数搬到 F17：不再是一条线，而是一堆散点。逐个数出每个 x 对应几个 y，加总得仿射点数，别忘了无穷远点。',
    minutes: 12,
    series: '椭圆曲线',
  },
}

export const e1Points = makeNumMachine<E1State>(SPEC)
export const E1_META = SPEC.meta
