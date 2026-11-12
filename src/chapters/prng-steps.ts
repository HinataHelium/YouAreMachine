/**
 * PRNG 家族的五个关卡（P0–P4）。
 *
 * 五个关卡的骨架完全一样：一串「填值 / 选择」的步骤。
 * 所以用一个通用机器 + 五个题目构造器，而不是各写一套。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import {
  hex32,
  lcgNext,
  pcgOutput,
  pcgShift,
  temper,
  temperSteps,
  undoLastTemper,
  xorshiftSteps,
} from '../domains/prng'

export interface PrngStep {
  readonly kind: 'value' | 'option'
  readonly prompt: string
  readonly answer: number
  readonly options?: readonly string[]
  readonly explain: string
}

export interface PrngState {
  readonly steps: readonly PrngStep[]
  readonly index: number
  readonly mistakes: number
  readonly finished: boolean
}

export type PrngOp =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'option'; readonly index: number }

function makeMachine(
  id: string,
  build: (rng: Rng) => PrngStep[],
): Machine<PrngState, PrngOp, void> {
  return {
    id,
    init(seed: string, _assist: AssistConfig): PrngState {
      const rng = new Rng(`${id}:${seed}`)
      return { steps: build(rng), index: 0, mistakes: 0, finished: false }
    },
    legal(state: PrngState): readonly Op[] {
      const step = state.steps[state.index]
      if (!step) return []
      return step.kind === 'value' ? [{ kind: 'value' }] : [{ kind: 'option' }]
    },
    expected(state: PrngState): PrngOp | null {
      const step = state.steps[state.index]
      if (!step) return null
      return step.kind === 'value'
        ? { kind: 'value', value: step.answer }
        : { kind: 'option', index: step.answer }
    },
    step(state: PrngState, op: PrngOp): StepResult<PrngState, void> {
      const step = state.steps[state.index]
      if (!step) {
        return { ok: false, state, misstep: { kind: 'illegal', message: '这一关做完了' } }
      }

      const same =
        step.kind === 'value'
          ? op.kind === 'value' && op.value === step.answer
          : op.kind === 'option' && op.index === step.answer

      if (!same) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message:
              step.kind === 'value'
                ? `应该是 0x${hex32(step.answer)}`
                : `不是这个。正确答案：${step.options?.[step.answer] ?? ''}`,
            divergenceAt: state.index,
          },
        }
      }

      const index = state.index + 1
      return {
        ok: true,
        state: { ...state, index, finished: index >= state.steps.length },
        events: [],
      }
    },
    status(state: PrngState) {
      return state.finished ? 'solved' : 'running'
    },
    view(state: PrngState): ViewModel {
      return { index: state.index, total: state.steps.length, mistakes: state.mistakes }
    },
    reference(state: PrngState): readonly PrngOp[] {
      return state.steps
        .slice(state.index)
        .map((step) =>
          step.kind === 'value'
            ? { kind: 'value', value: step.answer }
            : { kind: 'option', index: step.answer },
        )
    },
  }
}

// ---------------------------------------------------------------------------
// P0 · LCG
// ---------------------------------------------------------------------------

export function buildP0(rng: Rng): PrngStep[] {
  const x0 = rng.nextU32()
  const x1 = lcgNext(x0)
  const x2 = lcgNext(x1)
  return [
    {
      kind: 'value',
      prompt: `x₀ = 0x${hex32(x0)}。用 a = 1664525、c = 1013904223 算出 x₁（模 2³²）。`,
      answer: x1,
      explain: 'x₁ = (a·x₀ + c) mod 2³²。乘法和加法都在模 2³² 下做，超出就截断。',
    },
    {
      kind: 'value',
      prompt: `x₁ = 0x${hex32(x1)}。继续算 x₂。`,
      answer: x2,
      explain: '同一条式子再走一次 —— LCG 的全部状态就是一个 32 位字。',
    },
    {
      kind: 'option',
      prompt: '这个 LCG 连续输出的最低位是什么模式？',
      options: ['0 1 0 1 交替', '一直是 0', '看起来随机'],
      answer: 0,
      explain: 'a 和 c 都是奇数，所以最低位每步必翻转。低位几乎没有随机性。',
    },
    {
      kind: 'option',
      prompt: '为什么 LCG 的低位质量差？',
      options: ['因为 a 太小', '因为模 2³² 时，第 k 位只由低 k 位决定', '因为 c 是常数'],
      answer: 1,
      explain: '第 k 位的演化完全不依赖更高位，于是低位自成一个小周期。',
    },
  ]
}

// ---------------------------------------------------------------------------
// P1 · Xorshift
// ---------------------------------------------------------------------------

export function buildP1(rng: Rng): PrngStep[] {
  const x0 = rng.nextU32()
  const steps = xorshiftSteps(x0)
  const list: PrngStep[] = steps.map((step, index) => ({
    kind: 'value',
    prompt: `第 ${index + 1} 步：${step.label}。当前值 0x${hex32(step.before)}。`,
    answer: step.after,
    explain:
      index === 0
        ? '左移 13 位后异或：把高位移下来的位混进低位。'
        : index === 1
          ? '右移 17 位后异或 —— 往另一个方向混。'
          : '最后左移 5 位再异或，把前面两步的结果彻底搅开。',
  }))

  list.push({
    kind: 'option',
    prompt: '一个 32 位状态的 Xorshift，周期最长能到多少？',
    options: ['2³² − 1', '2⁶⁴ − 1', '2¹²⁸ − 1'],
    answer: 0,
    explain: '状态只有一个字，非零状态最多 2³²−1 个。周期永远不可能超过状态空间。',
  })
  return list
}

// ---------------------------------------------------------------------------
// P2 · PCG
// ---------------------------------------------------------------------------

export function buildP2(rng: Rng): PrngStep[] {
  const state = lcgNext(rng.nextU32())
  const shifted = pcgShift(state)
  const output = pcgOutput(state)
  return [
    {
      kind: 'value',
      prompt: `PCG 的内部状态是 0x${hex32(state)}。输出函数第一步：x ← x ⊕ (x >>> 18)。`,
      answer: shifted,
      explain: '右移异或把高位的信息抹到低位上 —— 这一步是可逆的。',
    },
    {
      kind: 'value',
      prompt: `现在是 0x${hex32(shifted)}。第二步：循环左移 27 位。`,
      answer: output,
      explain: '循环移位把已经搅匀的位再转一圈。这就是 PCG 的"输出置换"。',
    },
    {
      kind: 'option',
      prompt: 'PCG 为什么要在 LCG 之外再加一道输出函数？',
      options: ['为了让状态更大', '为了把 LCG 低位差的问题在输出端补回来', '为了加快速度'],
      answer: 1,
      explain:
        '状态推进还是便宜的 LCG，但输出前过一道置换，低位的规律就看不出来了。状态与输出解耦是 PCG 的核心。',
    },
  ]
}

// ---------------------------------------------------------------------------
// P3 · MT19937 的 tempering
// ---------------------------------------------------------------------------

export function buildP3(rng: Rng): PrngStep[] {
  const word = rng.nextU32()
  const steps = temperSteps(word)
  const list: PrngStep[] = steps.map((step, index) => ({
    kind: 'value',
    prompt: `tempering 第 ${index + 1} 步：${step.label}。输入 0x${hex32(step.before)}。`,
    answer: step.after,
    explain:
      index === 0
        ? '右移 11 位后异或：高位影响低位。'
        : index === 1
          ? '左移 7 位、与掩码 0x9d2c5680 相与后再异或 —— 掩码决定哪些位参与。'
          : index === 2
            ? '左移 15 位、与掩码 0xefc60000 相与后再异或。'
            : '最后右移 18 位异或。四步都是可逆的位运算，所以 tempering 不能当加密用。',
  }))

  list.push({
    kind: 'option',
    prompt: '为什么拿到 624 个输出就能恢复整个 MT19937 状态？',
    options: [
      '因为 tempering 不可逆，所以能直接读出状态',
      '因为 tempering 可逆，每个输出都能反推出一个状态字，624 个正好铺满状态',
      '因为 MT 用的是固定种子',
    ],
    answer: 1,
    explain:
      'tempering 是四个可逆的位运算。反推回去，一个输出 = 一个状态字；MT 的状态正好 624 个字，一个不多一个不少。',
  })
  return list
}

// ---------------------------------------------------------------------------
// P4 · CSPRNG
// ---------------------------------------------------------------------------

export function buildP4(rng: Rng): PrngStep[] {
  const out = temper(rng.nextU32())
  const back = undoLastTemper(out)
  return [
    {
      kind: 'value',
      prompt: `某个 MT 输出的最后一步是 y ^= y >>> 18。给定输出 0x${hex32(out)}，撤销这一步之后的 y 是多少？`,
      answer: back,
      explain: 'y ⊕ (y>>>18) 这一步是自逆的：再做一次就回去了。所以 tempering 只是打散，不是加密。',
    },
    {
      kind: 'option',
      prompt: '为什么 MT19937 不能当密码学随机数？',
      options: [
        '因为它太慢',
        '因为它是 GF(2) 线性的：624 个输出就能反解出整个状态',
        '因为它的周期太短',
      ],
      answer: 1,
      explain:
        'MT 的 twist 与 tempering 全是异或和移位，整体是 GF(2) 上的线性变换。线性意味着可解：拿到足够多的输出就是一组线性方程。',
    },
    {
      kind: 'option',
      prompt: '一个合格的 CSPRNG 还需要什么？',
      options: [
        '只要统计性质好就行',
        '不可预测，并且拿到当前状态也推不出过去和未来',
        '只要周期足够长',
      ],
      answer: 1,
      explain:
        'CSPRNG 要求"下一位不可预测"（区分优势可忽略），通常还要求前向安全（回溯抗性）。ChaCha20 配新 nonce 就是常见的 DRBG 构造。',
    },
  ]
}

export const p0Lcg = makeMachine('prng.p0', buildP0)
export const p1Xorshift = makeMachine('prng.p1', buildP1)
export const p2Pcg = makeMachine('prng.p2', buildP2)
export const p3Mt = makeMachine('prng.p3', buildP3)
export const p4Csprng = makeMachine('prng.p4', buildP4)

export interface PrngLevelMeta {
  readonly id: string
  readonly code: string
  readonly title: string
  readonly intro: string
}

export const PRNG_LEVELS: readonly (PrngLevelMeta & {
  machine: Machine<PrngState, PrngOp, void>
})[] = [
  {
    id: 'p0',
    code: 'P0',
    title: 'LCG',
    intro: '一行公式就是一个随机数发生器。问题也全在这"一行"里。',
    machine: p0Lcg,
  },
  {
    id: 'p1',
    code: 'P1',
    title: 'Xorshift',
    intro: '三次移位异或，够快，也够小 —— 小到周期上限被状态空间卡死。',
    machine: p1Xorshift,
  },
  {
    id: 'p2',
    code: 'P2',
    title: 'PCG',
    intro: '状态推进还是 LCG，但输出前过一道置换 —— 状态与输出解耦。',
    machine: p2Pcg,
  },
  {
    id: 'p3',
    code: 'P3',
    title: 'MT19937 的 tempering',
    intro: '624 个字的状态 + 四步位运算。统计性质极好，代价是它整体是线性的。',
    machine: p3Mt,
  },
  {
    id: 'p4',
    code: 'P4',
    title: 'CSPRNG',
    intro: '它只是打散，不是加密 —— 这就是为什么 MT 当不了密码学随机数。',
    machine: p4Csprng,
  },
]
