/**
 * E6 · 曲线陷阱 —— nonce 重用、无效曲线、小子群。
 *
 * 三段手算：
 *   1) 同一 nonce 签了两条消息：(r, s1, z1) 与 (r, s2, z2) 摆在一起——k = (z1−z2)/(s1−s2)，
 *      d = (s1·k − z1)/r（模 n = 19）；
 *   2) 一个点 (x, y) 给出来：算 y² 与 x³+2x+2 mod 17，判断是否在曲线上（1/0）——
 *      不验曲线的验证器会接受任意点，攻击者就能用一条弱曲线把私钥钓出来；
 *   3) 一条合数阶曲线上给了 P：算 2P 的 x，再数出 P 的阶——
 *      阶只有 3 或 4 的点会把共享秘密关进 3 个候选里。
 */

import { Rng } from '../../core/prng'
import {
  type Curve,
  ecdsaSign,
  invMod,
  mod,
  type Point,
  pointOrder,
  scalarMul,
} from '../../domains/ecc'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export const E6_CURVE: Curve = { p: 17, a: 2, b: 2 }
export const E6_G: Point = [5, 1]
export const E6_N = 19

export interface E6State extends NumLevelState {
  readonly r: number
  readonly s1: number
  readonly s2: number
  readonly z1: number
  readonly z2: number
  readonly point: Point
  readonly smallCurve: Curve
  readonly smallPoint: Point
}

interface E6Variant {
  readonly d: number
  readonly k: number
  readonly z1: number
  readonly z2: number
  /** 待检点：是否在 E6_CURVE 上由种子决定 */
  readonly point: Point
  readonly smallCurve: Curve
  readonly smallPoint: Point
}

const VARIANTS: readonly E6Variant[] = [
  {
    d: 7,
    k: 5,
    z1: 9,
    z2: 4,
    point: [2, 3],
    smallCurve: { p: 17, a: 5, b: 5 },
    smallPoint: [10, 1],
  },
  {
    d: 3,
    k: 8,
    z1: 11,
    z2: 6,
    point: [3, 1],
    smallCurve: { p: 17, a: 4, b: 1 },
    smallPoint: [10, 2],
  },
  {
    d: 5,
    k: 4,
    z1: 7,
    z2: 2,
    point: [6, 4],
    smallCurve: { p: 17, a: 4, b: 1 },
    smallPoint: [15, 6],
  },
]

/** 依次：nonce k → 私钥 d → 待检点 y² → x³+2x+2 → 是否在曲线(1/0) → 2P 的 x → P 的阶。 */
export const E6_KEYS = ['k', 'd', 'lhs', 'rhs', 'valid', 'x2p', 'order'] as const

export function e6ExpectedNums(state: E6State): number[] {
  const k = mod((state.z1 - state.z2) * invMod(mod(state.s1 - state.s2, E6_N), E6_N), E6_N)
  const d = mod((state.s1 * k - state.z1) * invMod(mod(state.r, E6_N), E6_N), E6_N)
  const curve = E6_CURVE
  const [px, py] = state.point
  const lhs = mod(py * py, curve.p)
  const rhs = mod(px * px * px + curve.a * px + curve.b, curve.p)
  const valid = lhs === rhs ? 1 : 0
  const doubled = scalarMul(2, state.smallPoint, state.smallCurve)
  const x2p = doubled === null ? -1 : doubled[0]
  const order = pointOrder(state.smallPoint, state.smallCurve)
  return [k, d, lhs, rhs, valid, x2p, order]
}

function makeState(seed: string): E6State {
  const rng = new Rng(`e6:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as E6Variant
  const sig1 = ecdsaSign(variant.z1, variant.d, variant.k, E6_G, E6_CURVE, E6_N)
  const sig2 = ecdsaSign(variant.z2, variant.d, variant.k, E6_G, E6_CURVE, E6_N)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    r: sig1.r,
    s1: sig1.s,
    s2: sig2.s,
    z1: variant.z1,
    z2: variant.z2,
    point: variant.point,
    smallCurve: variant.smallCurve,
    smallPoint: variant.smallPoint,
  }
}

const E6_HINTS = [
  '同一 k 签两次：k = (z1 − z2)·inv(s1 − s2) mod 19（逆元查模 19 表）。',
  'd = (s1·k − z1)·inv(r) mod 19。',
  '待检点：算 y² mod 17。',
  '待检点：算 x³ + 2x + 2 mod 17。',
  '两边相等写 1（在曲线上），否则写 0。',
  '合数阶曲线上算 2P 的横坐标：切线斜率 m = (3x² + a)·inv(2y)，x2 = m² − 2x；本关 a 看账本。',
  '算 P 的阶：最小 k 使 kP = ∞。2P 若与 P 同 x（符号相反），则 3P = ∞。',
]

const E6_TOL = new Array(E6_KEYS.length).fill(0) as number[]

const SPEC: NumMachineSpec<E6State> = {
  machineId: 'ecc.traps',
  keys: E6_KEYS,
  hints: E6_HINTS,
  tolerances: E6_TOL,
  init: makeState,
  expectedNums: e6ExpectedNums,
  phases: [
    { title: 'nonce 重用', detail: '两份签名反解 k、d' },
    { title: '无效曲线', detail: '点真的在曲线上吗' },
    { title: '小子群', detail: '2P 与阶' },
  ],
  rules: [
    { label: '曲线与基点', value: 'F17：y² = x³ + 2x + 2，G = (5, 1)，阶 n = 19' },
    { label: '依次要填', value: 'k → d → y² → 右端 → valid → 2P.x → P 的阶' },
    {
      label: '为什么',
      value:
        '同一个 k 签两次 → 两式相减把 k 解出来；不验曲线 → 攻击者换弱曲线；小阶点 → 共享秘密只剩几个候选',
    },
  ],
  ledger: (state) => [
    {
      label: '两份签名（同一 r）',
      value: `r=${state.r}　s1=${state.s1}（z1=${state.z1}）　s2=${state.s2}（z2=${state.z2}）`,
      tone: 'observe',
    },
    {
      label: '待检点',
      value: `(${state.point[0]}, ${state.point[1]})　曲线上：${state.point[0]}³+2·${state.point[0]}+2`,
      tone: 'observe',
    },
    {
      label: '小子群曲线',
      value: `y² = x³ + ${state.smallCurve.a}x + ${state.smallCurve.b} (mod 17)　P = (${state.smallPoint[0]}, ${state.smallPoint[1]})`,
      tone: 'observe',
    },
    {
      label: '模 19 逆元表（1→18）',
      value: Array.from({ length: 18 }, (_, i) => invMod(i + 1, 19)).join(' '),
      tone: 'observe',
    },
    {
      label: '模 17 逆元表（1→16）',
      value: '1 9 6 13 7 3 5 15 2 12 14 10 4 11 8 16',
      tone: 'observe',
    },
  ],
  meta: {
    id: 'e6',
    code: 'E6',
    title: '曲线陷阱',
    role: '你是攻击者，也是审计者：三处会漏私钥的地方',
    intro:
      '同一个 nonce 签两次，两式相减就把 k 与私钥 d 解出来；验证器不检查点是否在曲线上，攻击者就换一条弱曲线；曲线阶含小因子，一个 3 阶点能把共享秘密关进三个候选。三段都是手算。',
    minutes: 15,
    series: '椭圆曲线',
  },
}

export const e6Traps = makeNumMachine<E6State>(SPEC)
export const E6_META = SPEC.meta
