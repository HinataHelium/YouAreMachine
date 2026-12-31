/**
 * T2 · 多头与位置编码 —— 你是把「位置」加进向量里的那一拍。
 *
 * 4 维 embedding 已经切成两个头（每头 2 维）：手算每个头与自己的查询的点积，
 * 再按 λ = [1, 2] 的正弦/余弦 ROM 表写位置 1 的编码，最后写 embedding + PE。
 */

import { Rng } from '../../core/prng'
import { posEncode, splitHeads } from '../../domains/ai'
import { dot } from '../../domains/rec'
import { makeNumMachine, type NumLevelState, type NumMachineSpec } from './common'

export interface T2State extends NumLevelState {
  readonly emb: readonly number[]
  readonly qh: readonly (readonly number[])[]
}

interface T2Variant {
  readonly emb: readonly number[]
  readonly qh: readonly (readonly number[])[]
}

const VARIANTS: readonly T2Variant[] = [
  {
    emb: [2, 1, 3, 0],
    qh: [
      [1, 1],
      [1, 2],
    ],
  },
  {
    emb: [1, 3, 0, 2],
    qh: [
      [2, 1],
      [0, 1],
    ],
  },
  {
    emb: [3, 0, 1, 2],
    qh: [
      [1, 2],
      [2, 0],
    ],
  },
  {
    emb: [0, 2, 2, 1],
    qh: [
      [1, 0],
      [1, 1],
    ],
  },
]

/** 依次：头分数 ×2 → PE(1) ×4 → 输出 ×4。 */
export const T2_KEYS = ['sc0', 'sc1', 'p0', 'p1', 'p2', 'p3', 'o0', 'o1', 'o2', 'o3'] as const

export const T2_WAVELENGTHS: readonly number[] = [1, 2]

export function t2ExpectedNums(state: T2State): number[] {
  const heads = splitHeads(state.emb)
  const scores = heads.map((h, i) => dot(h, state.qh[i] as readonly number[]))
  const pe = posEncode(1, T2_WAVELENGTHS)
  const out = state.emb.map((v, i) => v + (pe[i] as number))
  return [
    scores[0] as number,
    scores[1] as number,
    pe[0] as number,
    pe[1] as number,
    pe[2] as number,
    pe[3] as number,
    out[0] as number,
    out[1] as number,
    out[2] as number,
    out[3] as number,
  ]
}

function makeState(seed: string): T2State {
  const rng = new Rng(`t2:${seed}`)
  const variant = VARIANTS[rng.nextInt(VARIANTS.length)] as T2Variant
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    nums: [],
    emb: variant.emb,
    qh: variant.qh,
  }
}

const T2_HINTS = [
  'sc0 = 头0（emb 前两维）与 qh0 的点积，整数。',
  'sc1 = 头1（emb 后两维）与 qh1 的点积，整数。',
  'PE(1, dim0) = sin(1/1)，查 sin ROM 表。',
  'PE(1, dim1) = cos(1/1)，查 cos ROM 表。',
  'PE(1, dim2) = sin(1/2) = sin(0.5)，查表。',
  'PE(1, dim3) = cos(1/2) = cos(0.5)，查表。',
  'o0 = emb[0] + PE(1, dim0)。',
  'o1 = emb[1] + PE(1, dim1)。',
  'o2 = emb[2] + PE(1, dim2)。',
  'o3 = emb[3] + PE(1, dim3)。',
]

const T2_TOL = [0, 0, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02]

const SPEC: NumMachineSpec<T2State> = {
  machineId: 'ai.heads-pe',
  keys: T2_KEYS,
  hints: T2_HINTS,
  tolerances: T2_TOL,
  init: makeState,
  expectedNums: t2ExpectedNums,
  phases: [
    { title: '每头打分', detail: '点积，各自独立' },
    { title: '位置编码', detail: 'sin/cos 查表' },
    { title: '相加', detail: 'embedding + PE' },
  ],
  rules: [
    { label: '输入', value: 'emb（4 维，已切成两个头）与每头的查询 qh0、qh1' },
    { label: '依次要填', value: '两个头分数 → PE(1) 四个分量 → emb + PE(1) 四个分量' },
    {
      label: 'ROM',
      value: 'sin(1)=0.841 cos(1)=0.540 sin(0.5)=0.479 cos(0.5)=0.878；PE(0)=[0,1,0,1]',
    },
  ],
  ledger: (state) => [
    { label: 'emb', value: state.emb.join(' '), tone: 'observe' },
    {
      label: '头切分',
      value: `头0 = [${state.emb[0]}, ${state.emb[1]}]  头1 = [${state.emb[2]}, ${state.emb[3]}]`,
      tone: 'observe',
    },
    { label: 'qh0 / qh1', value: state.qh.map((q) => q.join(' ')).join(' ｜ '), tone: 'observe' },
    {
      label: 'sin/cos ROM 表',
      value: 'sin(1)=0.841  cos(1)=0.540  sin(0.5)=0.479  cos(0.5)=0.878',
      tone: 'observe',
    },
  ],
  meta: {
    id: 't2',
    code: 'T2',
    title: '多头与位置编码',
    role: '你是把位置写进向量的那一拍：每头独立打分，PE 查表相加',
    intro:
      '多头不是魔法：把 4 维切成两个 2 维，各自打分。位置也不是魔法：正弦/余弦查表后逐维加进 embedding。PE(0) 已经给出，你写位置 1。',
    minutes: 15,
    series: 'AI',
  },
}

export const t2HeadsPe = makeNumMachine<T2State>(SPEC)
export const T2_META = SPEC.meta
