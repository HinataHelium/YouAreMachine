/**
 * E5 · ECDSA —— 签名不是加密：r 来自随机点，s 把私钥藏进方程。
 *
 * F17 曲线 y² = x³ + 2x + 2，G = (5, 1)，阶 n = 19。公钥 Q = d·G 已公开（在屏幕上）。
 * 玩家手握私钥 d、nonce k 与消息哈希 z：
 *   1) 算 R = k·G（double-and-add），r = R.x mod 19；
 *   2) 签名：w = k⁻¹ mod 19（查 ROM 表）；s = w·(z + r·d) mod 19；
 *   3) 验证：ws = s⁻¹ mod 19，u1 = z·ws，u2 = r·ws，把 u1·G 与 u2·Q 相加，x 应等于 r。
 */

import { Rng } from '../../core/prng'
import { type Curve, ecdsaSign, invMod, mod, type Point, scalarMul } from '../../domains/ecc'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export const E5_CURVE: Curve = { p: 17, a: 2, b: 2 }
export const E5_G: Point = [5, 1]
export const E5_N = 19

export interface E5State extends NumLevelState {
  readonly d: number
  readonly k: number
  readonly z: number
  readonly Q: Point
  readonly curve: Curve
  readonly G: Point
}

interface E5Variant {
  readonly d: number
  readonly k: number
  readonly z: number
}

const VARIANTS: readonly E5Variant[] = [
  { d: 7, k: 3, z: 9 },
  { d: 4, k: 3, z: 7 },
  { d: 5, k: 2, z: 13 },
  { d: 6, k: 4, z: 8 },
]

/** 依次：R=kG (x,y) → r → w=k⁻¹ → s → ws=s⁻¹ → u1 → u2 → 验证点加 (m, x, y)。 */
export const E5_KEYS = ['rx', 'ry', 'r', 'w', 's', 'ws', 'u1', 'u2', 'm', 'x', 'y'] as const

export function e5ExpectedNums(state: E5State): number[] {
  const { curve, G, d, k, z } = state
  const R = scalarMul(k, G, curve) as Point
  const rx = R[0]
  const ry = R[1]
  const r = mod(rx, E5_N)
  const w = invMod(mod(k, E5_N), E5_N)
  const s = mod(w * (z + r * d), E5_N)
  const ws = invMod(s, E5_N)
  const u1 = mod(z * ws, E5_N)
  const u2 = mod(r * ws, E5_N)
  const Q = scalarMul(d, G, curve) as Point
  const U1 = scalarMul(u1, G, curve) as Point
  const U2 = scalarMul(u2, Q, curve) as Point
  const m = mod((U2[1] - U1[1]) * invMod(mod(U2[0] - U1[0], curve.p), curve.p), curve.p)
  const x = mod(m * m - U1[0] - U2[0], curve.p)
  const y = mod(m * (U1[0] - x) - U1[1], curve.p)
  return [rx, ry, r, w, s, ws, u1, u2, m, x, y]
}

function makeState(seed: string): E5State {
  const rng = new Rng(`e5:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as E5Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    d: variant.d,
    k: variant.k,
    z: variant.z,
    Q: scalarMul(variant.d, E5_G, E5_CURVE) as Point,
    curve: E5_CURVE,
    G: E5_G,
  }
}

const E5_HINTS = [
  'R = k·G：用 double-and-add（k 很小，最多两次倍点加一次点加）。写 x。',
  '同一点 R 的 y。',
  'r = R.x mod n，n = 19（R.x < 17，所以就是 R.x）。',
  'w = k⁻¹ mod 19：查模 19 逆元表。',
  's = w·(z + r·d) mod 19。',
  '验证第一步：ws = s⁻¹ mod 19（查表）。签名和验证用的逆元不是同一个。',
  'u1 = z·ws mod 19。',
  'u2 = r·ws mod 19。',
  '验证点加：把 u1·G 与 u2·Q 相加，斜率 m = (y2−y1)·inv(x2−x1) mod 17（逆元查 mod 17 表）。',
  'x3 = m² − x1 − x2 mod 17。',
  'y3 = m·(x1 − x3) − y1 mod 17。x3 应等于 r。',
]

const SPEC: NumMachineSpec<E5State> = {
  machineId: 'ecc.ecdsa',
  keys: E5_KEYS,
  hints: E5_HINTS,
  tolerances: new Array(E5_KEYS.length).fill(0) as number[],
  init: makeState,
  expectedNums: e5ExpectedNums,
  phases: [
    { title: '签名', detail: 'R=kG、r、w、s' },
    { title: '验证准备', detail: 'ws=s⁻¹、u1、u2' },
    { title: '验证点加', detail: 'u1G + u2Q，x 应等于 r' },
  ],
  rules: [
    { label: '曲线与基点', value: 'F17：y² = x³ + 2x + 2，G = (5, 1)，阶 n = 19' },
    { label: '签名', value: 'r = (kG).x mod n；s = k⁻¹(z + r·d) mod n' },
    { label: '验证', value: 'ws = s⁻¹；u1 = z·ws；u2 = r·ws；(u1G + u2Q).x ≡ r (mod n)' },
  ],
  ledger: (state) => [
    { label: '公钥 Q = dG', value: `(${state.Q[0]}, ${state.Q[1]})`, tone: 'observe' },
    {
      label: '私钥 d / nonce k / 哈希 z',
      value: `d=${state.d}　k=${state.k}　z=${state.z}`,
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
    {
      label: '验证点（填完 u1、u2 后可见）',
      value: state.nums.length >= 8 ? e5VerifyPoints(state) : '先写出 u1、u2',
    },
  ],
  meta: {
    id: 'e5',
    code: 'E5',
    title: 'ECDSA',
    role: '你是签名与验证两台机器：一个方程里藏着私钥',
    intro:
      '签名不是加密：r 只是随机点 R = kG 的横坐标，s 把私钥 d 折进一个模 n 的方程。验证时用 ws = s⁻¹ 拼出 u1、u2，把 u1·G 与 u2·Q 相加，横坐标回到 r 就通过。全程手算。',
    minutes: 15,
    series: '椭圆曲线',
  },
}

/** 验证阶段：用玩家填的 u1、u2 算出 u1·G 与 u2·Q（不提前泄露给前面的步骤）。 */
export function e5VerifyPoints(state: E5State): string {
  const u1 = state.nums[6]
  const u2 = state.nums[7]
  if (u1 === undefined || u2 === undefined) return '先写出 u1、u2'
  const U1 = scalarMul(u1, state.G, state.curve)
  const U2 = scalarMul(u2, state.Q, state.curve)
  const fmt = (p: Point | null) => (p === null ? '∞' : `(${p[0]}, ${p[1]})`)
  return `u1·G = ${fmt(U1)}　u2·Q = ${fmt(U2)}`
}

export const e5Ecdsa = makeNumMachine<E5State>(SPEC)
export const E5_META = SPEC.meta

/** 供测试：签名结果（与阶 n 对齐） */
export function e5Sign(state: E5State): { r: number; s: number } {
  return ecdsaSign(state.z, state.d, state.k, state.G, state.curve, E5_N)
}
