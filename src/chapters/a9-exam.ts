/**
 * A9 · 考试
 *
 * 8 道题，从 6 个维度抽，全部要真算，不给蓝图、不高亮答案。
 * 考场允许查资料（S-box 表、3^k 表、Rcon 序列）—— 考的不是背表，是**知道该用哪一步**。
 *
 * 不做的事：
 *   - 不出"单次查表"题（那考的是手速，A3 已经考过了）
 *   - 每道题都要组合两步以上：给逆元求 S 值、给字求 g 的首字节、给一列求列混合输出
 *
 * 交卷后按维度给分，错的维度直接指回该重看哪一关。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { mixColumns } from '../domains/aes/cipher'
import { inv, mul, xtime } from '../domains/aes/gf'
import { rconSequence } from '../domains/aes/keyexp'
import { SBOX } from '../domains/aes/sbox'

export type A9Dimension = 'field' | 'affine' | 'mixcolumn' | 'keyschedule' | 'decrypt' | 'mode'

export interface DimensionMeta {
  readonly label: string
  readonly level: string
  readonly review: string
}

export const DIMENSIONS: Record<A9Dimension, DimensionMeta> = {
  field: { label: '有限域运算', level: 'A1', review: 'A1 · GF(2⁸) 实验室' },
  affine: { label: 'S-box 构造', level: 'A2', review: 'A2 · 从零推导 S-box' },
  mixcolumn: { label: '列混合', level: 'A5', review: 'A5 · 一轮' },
  keyschedule: { label: '密钥扩展', level: 'A4', review: 'A4 · 密钥扩展' },
  decrypt: { label: '解密顺序', level: 'A7', review: 'A7 · 解密' },
  mode: { label: '分组模式', level: 'A8', review: 'A8 · 分组模式' },
}

export const DIMENSION_ORDER: readonly A9Dimension[] = [
  'field',
  'affine',
  'mixcolumn',
  'keyschedule',
  'decrypt',
  'mode',
]

export interface A9Task {
  readonly id: string
  readonly dimension: A9Dimension
  readonly prompt: string
  /** 题干里要摆出来的字节，例如列混合的 4 个输入 */
  readonly inputs?: readonly number[]
  readonly kind: 'byte' | 'option'
  readonly answer: number
  readonly options?: readonly string[]
  readonly explain: string
}

export interface A9State {
  readonly tasks: readonly A9Task[]
  readonly index: number
  /** 每题对不对，与 tasks 对齐 */
  readonly results: readonly boolean[]
  readonly mistakes: number
  readonly finished: boolean
}

export type A9Op =
  | { readonly kind: 'byte'; readonly value: number }
  | { readonly kind: 'option'; readonly index: number }

export type A9Event = {
  readonly kind: 'graded'
  readonly correct: boolean
  readonly answer: number
}

function buildTasks(rng: Rng): A9Task[] {
  const tasks: A9Task[] = []

  // ---- 1. xtime：要记得"左移 + 最高位为 1 就异或 0x1b" ----
  const xa = rng.nextInt(256)
  tasks.push({
    id: 'xtime',
    dimension: 'field',
    prompt: `0x${hex(xa)} 乘以 x 等于多少？`,
    kind: 'byte',
    answer: xtime(xa),
    explain: `左移一位；最高位是 ${(xa & 0x80) !== 0 ? 1 : 0}，${(xa & 0x80) !== 0 ? '所以还要异或 0x1b' : '不用折回'}。`,
  })

  // ---- 2. 任意乘法：要拆成 xtime 累加，或用对数表 ----
  const ma = rng.nextInt(256)
  const mb = 1 + rng.nextInt(255)
  tasks.push({
    id: 'mul',
    dimension: 'field',
    prompt: `0x${hex(ma)} ⊗ 0x${hex(mb)} 等于多少？`,
    kind: 'byte',
    answer: mul(ma, mb),
    explain:
      '把乘数拆成 2 的幂之和，逐项 a·xⁱ（也就是反复 xtime）再异或；或者用 3^k 表把乘法变成指数加法。',
  })

  // ---- 3. 仿射：给逆元求 S 值，必须真的做 5 次循环移位 ----
  const ax = rng.nextInt(256)
  const axInv = inv(ax)
  tasks.push({
    id: 'affine',
    dimension: 'affine',
    prompt: `0x${hex(ax)} 的逆元是 0x${hex(axInv)}。那么 S[0x${hex(ax)}] 是多少？`,
    kind: 'byte',
    answer: SBOX[ax] as number,
    explain:
      '把逆元 b 做仿射：b ⊕ rotl(b,1) ⊕ rotl(b,2) ⊕ rotl(b,3) ⊕ rotl(b,4) ⊕ 0x63。注意是循环左移。',
  })

  // ---- 4/5. 列混合：给一列，求某一行 ----
  for (const round of [0, 1]) {
    const column = round === 0 ? rng.nextInt(4) : (rng.nextInt(3) + 2) % 4
    const row = rng.nextInt(4)
    const inputs = [0, 1, 2, 3].map(() => rng.nextInt(256))
    const state = new Uint8Array(16)
    inputs.forEach((byte, index) => {
      state[index + 4 * column] = byte
    })
    const mixed = Array.from(mixColumns(state))
    tasks.push({
      id: `mix-${round}`,
      dimension: 'mixcolumn',
      prompt: `这一列做 MixColumns，第 ${row} 行的输出是多少？`,
      inputs,
      kind: 'byte',
      answer: mixed[row + 4 * column] as number,
      explain:
        '每行是 4 个乘积再异或：系数矩阵第 r 行是 [2,3,1,1]/[1,2,3,1]/[1,1,2,3]/[3,1,1,2] 循环，其中 2·a = xtime(a)，3·a = 2·a ⊕ a。',
    })
  }

  // ---- 6. 密钥扩展：给一个字，求 g 的首字节 ----
  const word = [0, 1, 2, 3].map(() => rng.nextInt(256))
  const rcon = rconSequence(10)[rng.nextInt(6)] as number
  tasks.push({
    id: 'schedule',
    dimension: 'keyschedule',
    prompt: `w = 0x${word.map(hex).join('')}，Rcon = 0x${hex(rcon)}。g(w) 的第 1 个字节是多少？`,
    kind: 'byte',
    answer: (SBOX[word[1] as number] as number) ^ rcon,
    explain:
      'g 的三步：RotWord（4 个字节循环左移一位，所以取原来的第 2 个字节）→ SubWord（查 S-box）→ 第 1 个字节异或 Rcon。',
  })

  // ---- 7. 解密顺序 ----
  tasks.push({
    id: 'decrypt-order',
    dimension: 'decrypt',
    prompt: '从 X_r 还原 X_{r-1}，解密一轮的第一步是什么？',
    kind: 'option',
    options: ['InvSubBytes', 'InvShiftRows', 'InvMixColumns', 'AddRoundKey'],
    answer: 3,
    explain:
      '加密一轮最外层是 AddRoundKey，所以要最先剥掉它。它自己是自己的逆，所以第一步仍是 AddRoundKey。',
  })

  // ---- 8. 分组模式 ----
  tasks.push({
    id: 'ctr-diff',
    dimension: 'mode',
    prompt: 'CTR 模式下，只改动明文第 0 块的一个比特，会有多少个密文块发生变化？',
    kind: 'option',
    options: ['1 块', '16 块', '0 块'],
    answer: 0,
    explain:
      'CTR 的密文 = 明文 ⊕ 密钥流，逐位异或。改一个比特只改对应密文的一个比特，其余块不受影响。',
  })

  return rng.shuffle(tasks)
}

export const a9Exam: Machine<A9State, A9Op, A9Event> = {
  id: 'aes.a9',

  init(seed: string, _assist: AssistConfig): A9State {
    const rng = new Rng(`a9:${seed}`)
    return { tasks: buildTasks(rng), index: 0, results: [], mistakes: 0, finished: false }
  },

  legal(state: A9State): readonly Op[] {
    const task = state.tasks[state.index]
    if (!task) return []
    return task.kind === 'byte' ? [{ kind: 'byte' }] : [{ kind: 'option' }]
  },

  expected(state: A9State): A9Op | null {
    const task = state.tasks[state.index]
    if (!task) return null
    return task.kind === 'byte'
      ? { kind: 'byte', value: task.answer }
      : { kind: 'option', index: task.answer }
  },

  step(state: A9State, op: A9Op): StepResult<A9State, A9Event> {
    const task = state.tasks[state.index]
    if (!task) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '已经交卷了' } }
    }

    let correct = false
    if (task.kind === 'byte') {
      if (op.kind !== 'byte') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '这题要填一个字节' } }
      }
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 255) {
        return { ok: false, state, misstep: { kind: 'illegal', message: '答案必须是 0..255' } }
      }
      correct = op.value === task.answer
    } else {
      if (op.kind !== 'option') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '这题要选一个选项' } }
      }
      correct = op.index === task.answer
    }

    // 考试不会拦住你：答了就记分，往下走
    const index = state.index + 1
    return {
      ok: true,
      state: {
        ...state,
        index,
        results: [...state.results, correct],
        mistakes: correct ? state.mistakes : state.mistakes + 1,
        finished: index >= state.tasks.length,
      },
      events: [{ kind: 'graded', correct, answer: task.answer }],
    }
  },

  status(state: A9State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A9State): ViewModel {
    return {
      index: state.index,
      total: state.tasks.length,
      correct: state.results.filter(Boolean).length,
      mistakes: state.mistakes,
    }
  },

  reference(state: A9State): readonly A9Op[] {
    return state.tasks
      .slice(state.index)
      .map((task) =>
        task.kind === 'byte'
          ? { kind: 'byte', value: task.answer }
          : { kind: 'option', index: task.answer },
      )
  },
}

/** 交卷统计：每个维度对了几题、共几题 */
export interface DimensionScore {
  readonly dimension: A9Dimension
  readonly correct: number
  readonly total: number
}

export function scoreByDimension(state: A9State): DimensionScore[] {
  return DIMENSION_ORDER.map((dimension) => {
    let correct = 0
    let total = 0
    state.tasks.forEach((task, index) => {
      if (task.dimension !== dimension) return
      total++
      if (state.results[index] === true) correct++
    })
    return { dimension, correct, total }
  }).filter((entry) => entry.total > 0)
}

export function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
