/**
 * ChaCha20 的五关（C0–C4）。
 *
 * 和 AES 那一章最大的不同：这里一次查表都没有。
 * 所以每一关的判分都只有三种运算 —— 32 位加法（会进位）、循环移位、异或。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import {
  add32,
  CONSTANTS,
  chachaRounds,
  DIAGONAL_GROUPS,
  hex32,
  initialState,
  quarterSteps,
  wordFromBytes,
} from '../domains/chacha'

// ---------------------------------------------------------------------------
// C0 · 装配状态
// ---------------------------------------------------------------------------

export type C0Op =
  | { readonly kind: 'word'; readonly value: number }
  | { readonly kind: 'option'; readonly index: number }

export interface C0Task {
  readonly kind: 'word' | 'option'
  readonly prompt: string
  readonly bytes?: readonly number[]
  readonly answer: number
  readonly options?: readonly string[]
  readonly explain: string
}

export interface C0State {
  readonly key: readonly number[]
  readonly nonce: readonly number[]
  readonly counter: number
  readonly tasks: readonly C0Task[]
  readonly index: number
  readonly mistakes: number
  readonly finished: boolean
}

function buildC0(key: readonly number[]): C0Task[] {
  const firstFour = key.slice(0, 4)
  const fifthFour = key.slice(16, 20)

  return [
    {
      kind: 'word',
      prompt: '常量 "expa" 的小端字是多少？',
      bytes: [0x65, 0x78, 0x70, 0x61],
      answer: CONSTANTS[0] as number,
      explain:
        '"expa" 的四个字节是 65 78 70 61，小端拼字要反过来：0x61707865。整个常量串 "expand 32-byte k" 拆成四份正好填满 c0–c3。',
    },
    {
      kind: 'word',
      prompt: '把密钥的第 1–4 个字节装成一个 32-bit 字（小端）',
      bytes: firstFour,
      answer: wordFromBytes(firstFour, 0),
      explain: '小端：第一个字节是最低位。b0 | b1<<8 | b2<<16 | b3<<24。',
    },
    {
      kind: 'word',
      prompt: '把密钥的第 17–20 个字节装成一个 32-bit 字（小端）',
      bytes: fifthFour,
      answer: wordFromBytes(fifthFour, 0),
      explain: '这是第 5 个密钥字（c8），32 字节密钥一共要拆成 8 个这样的字。',
    },
    {
      kind: 'option',
      prompt: '32 位计数器 counter 放在哪一组字里？',
      options: ['c0', 'c4', 'c12', 'c15'],
      answer: 2,
      explain:
        'c12 是计数器，c13–c15 是 12 字节 nonce。c0–c3 是常量，c4–c11 是 8 个密钥字 —— 16 个字刚好分完。',
    },
  ]
}

export const c0State: Machine<C0State, C0Op, void> = {
  id: 'chacha.c0',
  init(seed: string, _assist: AssistConfig): C0State {
    const rng = new Rng(`c0:${seed}`)
    // 密钥只生成一次：界面显示的和判分用的必须是同一份
    const key = Array.from(rng.bytes(32))
    const nonce = Array.from(rng.bytes(12))
    const counter = 1 + rng.nextInt(99)
    return {
      key,
      nonce,
      counter,
      tasks: buildC0(key),
      index: 0,
      mistakes: 0,
      finished: false,
    }
  },
  legal(state: C0State): readonly Op[] {
    const task = state.tasks[state.index]
    if (!task) return []
    return task.kind === 'word' ? [{ kind: 'word' }] : [{ kind: 'option' }]
  },
  expected(state: C0State): C0Op | null {
    const task = state.tasks[state.index]
    if (!task) return null
    return task.kind === 'word'
      ? { kind: 'word', value: task.answer }
      : { kind: 'option', index: task.answer }
  },
  step(state: C0State, op: C0Op): StepResult<C0State, void> {
    const task = state.tasks[state.index]
    if (!task) return { ok: false, state, misstep: { kind: 'illegal', message: '这一关做完了' } }
    const value = op.kind === 'word' ? op.value : op.index
    const expected = task.answer
    if (value !== expected) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message: `不是这个。正确答案是 ${task.kind === 'word' ? `0x${hex32(expected)}` : (task.options?.[expected] ?? '')}`,
          divergenceAt: state.index,
        },
      }
    }
    const index = state.index + 1
    return {
      ok: true,
      state: { ...state, index, finished: index >= state.tasks.length },
      events: [],
    }
  },
  status(state: C0State) {
    return state.finished ? 'solved' : 'running'
  },
  view(state: C0State): ViewModel {
    return { index: state.index, total: state.tasks.length }
  },
  reference(state: C0State): readonly C0Op[] {
    return state.tasks
      .slice(state.index)
      .map((task) =>
        task.kind === 'word'
          ? { kind: 'word', value: task.answer }
          : { kind: 'option', index: task.answer },
      )
  },
}

// ---------------------------------------------------------------------------
// C1 · Quarter Round
// ---------------------------------------------------------------------------

export interface C1State {
  readonly start: readonly number[]
  readonly step: number
  readonly mistakes: number
}

export type C1Op = { readonly kind: 'value'; readonly value: number }

export const c1Quarter: Machine<C1State, C1Op, void> = {
  id: 'chacha.c1',
  init(seed: string, _assist: AssistConfig): C1State {
    const rng = new Rng(`c1:${seed}`)
    const key = Array.from(rng.bytes(32))
    const nonce = Array.from(rng.bytes(12))
    // 取状态的 c0–c3，正好是常量 —— 第一个 Quarter Round 作用的就是这四个字
    const words = initialState(key, 1, nonce).slice(0, 4)
    return { start: words, step: 0, mistakes: 0 }
  },
  legal(state: C1State): readonly Op[] {
    return state.step >= 12 ? [] : [{ kind: 'value' }]
  },
  expected(state: C1State): C1Op | null {
    if (state.step >= 12) return null
    const steps = quarterSteps(
      state.start[0] as number,
      state.start[1] as number,
      state.start[2] as number,
      state.start[3] as number,
    ).steps
    return { kind: 'value', value: (steps[state.step] as { after: number }).after }
  },
  step(state: C1State, op: C1Op): StepResult<C1State, void> {
    if (state.step >= 12) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '12 步已经走完了' } }
    }
    const expected = (this.expected(state) as C1Op).value
    if (op.value !== expected) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message: `应该是 0x${hex32(expected)}`,
          divergenceAt: state.step,
        },
      }
    }
    return { ok: true, state: { ...state, step: state.step + 1 }, events: [] }
  },
  status(state: C1State) {
    return state.step >= 12 ? 'solved' : 'running'
  },
  view(state: C1State): ViewModel {
    return { step: state.step, total: 12 }
  },
  reference(state: C1State): readonly C1Op[] {
    const steps = quarterSteps(
      state.start[0] as number,
      state.start[1] as number,
      state.start[2] as number,
      state.start[3] as number,
    ).steps
    return steps.slice(state.step).map((entry) => ({ kind: 'value', value: entry.after }))
  },
}

// ---------------------------------------------------------------------------
// C2 · 对角轮的配对
// ---------------------------------------------------------------------------

export interface C2State {
  readonly groups: readonly (readonly number[])[]
  readonly mistakes: number
}

export type C2Op = { readonly kind: 'group'; readonly indices: readonly number[] }

export const c2Double: Machine<C2State, C2Op, void> = {
  id: 'chacha.c2',
  init(_seed: string, _assist: AssistConfig): C2State {
    return { groups: [], mistakes: 0 }
  },
  legal(state: C2State): readonly Op[] {
    return state.groups.length >= 4 ? [] : [{ kind: 'group' }]
  },
  expected(state: C2State): C2Op | null {
    const group = DIAGONAL_GROUPS[state.groups.length]
    return group ? { kind: 'group', indices: [...group] } : null
  },
  step(state: C2State, op: C2Op): StepResult<C2State, void> {
    const group = DIAGONAL_GROUPS[state.groups.length]
    if (!group) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '四组都选完了' } }
    }
    if (op.indices.length !== 4) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '一组是 4 个字' } }
    }
    const same = group.every((value, index) => value === op.indices[index])
    if (!same) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message: `第 ${state.groups.length + 1} 组应该是 ${group.join(', ')}`,
          divergenceAt: state.groups.length,
        },
      }
    }
    return {
      ok: true,
      state: { ...state, groups: [...state.groups, [...op.indices]] },
      events: [],
    }
  },
  status(state: C2State) {
    return state.groups.length >= 4 ? 'solved' : 'running'
  },
  view(state: C2State): ViewModel {
    return { groups: state.groups.length, total: 4 }
  },
  reference(state: C2State): readonly C2Op[] {
    return DIAGONAL_GROUPS.slice(state.groups.length).map((group) => ({
      kind: 'group',
      indices: [...group],
    }))
  },
}

// ---------------------------------------------------------------------------
// C3 · 加回原状
// ---------------------------------------------------------------------------

export const C3_SPOTS: readonly number[] = [0, 5, 12]

export interface C3State {
  readonly key: readonly number[]
  readonly nonce: readonly number[]
  readonly counter: number
  readonly index: number
  readonly mistakes: number
  readonly finished: boolean
}

export type C3Op =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'option'; readonly index: number }

export const C3_QUESTION = {
  prompt: '如果最后不加回初始状态，会怎样？',
  options: ['什么都没变', '整轮变成可逆置换，能从输出倒推输入', '密钥流会变短'],
  answer: 1,
  explain:
    '20 轮全是可逆运算（加、异或、移位都可逆），所以每轮整体是一个置换。加回初始状态把它变成"单向"的 —— 知道输入也算不出输出被搅成了什么。',
}

export const c3Feedforward: Machine<C3State, C3Op, void> = {
  id: 'chacha.c3',
  init(seed: string, _assist: AssistConfig): C3State {
    const rng = new Rng(`c3:${seed}`)
    return {
      key: Array.from(rng.bytes(32)),
      nonce: Array.from(rng.bytes(12)),
      counter: 1 + rng.nextInt(99),
      index: 0,
      mistakes: 0,
      finished: false,
    }
  },
  legal(state: C3State): readonly Op[] {
    if (state.finished) return []
    return state.index < C3_SPOTS.length ? [{ kind: 'value' }] : [{ kind: 'option' }]
  },
  expected(state: C3State): C3Op | null {
    if (state.finished) return null
    if (state.index < C3_SPOTS.length) {
      const layers = chachaRounds(state.key, state.counter, state.nonce)
      const at = C3_SPOTS[state.index] as number
      return {
        kind: 'value',
        value: add32(layers.afterRounds[at] as number, layers.initial[at] as number),
      }
    }
    return { kind: 'option', index: C3_QUESTION.answer }
  },
  step(state: C3State, op: C3Op): StepResult<C3State, void> {
    if (state.finished) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '这一关做完了' } }
    }
    const expected = this.expected(state) as C3Op
    const same =
      op.kind === expected.kind &&
      (op.kind === 'value'
        ? op.value === (expected as { value: number }).value
        : op.index === (expected as { index: number }).index)

    if (!same) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message:
            expected.kind === 'value'
              ? `应该是 0x${hex32((expected as { value: number }).value)}`
              : '再想想：那一堆加法/异或/移位，全都能倒回去。',
          divergenceAt: state.index,
        },
      }
    }

    const index = state.index + 1
    return {
      ok: true,
      state: { ...state, index, finished: index > C3_SPOTS.length },
      events: [],
    }
  },
  status(state: C3State) {
    return state.finished ? 'solved' : 'running'
  },
  view(state: C3State): ViewModel {
    return { index: state.index, total: C3_SPOTS.length + 1 }
  },
  reference(state: C3State): readonly C3Op[] {
    const ops: C3Op[] = []
    let cursor = state
    for (let guard = 0; guard < 16; guard++) {
      const next = this.expected(cursor)
      if (next === null) break
      const result = this.step(cursor, next)
      if (!result.ok) break
      ops.push(next)
      cursor = result.state
    }
    return ops
  },
}

// ---------------------------------------------------------------------------
// C4 · ARX vs S-box
// ---------------------------------------------------------------------------

export interface C4Question {
  readonly id: string
  readonly prompt: string
  readonly options: readonly string[]
  readonly answer: number
  readonly explain: string
}

export const C4_QUESTIONS: readonly C4Question[] = [
  {
    id: 'no-table',
    prompt: 'ChaCha20 为什么完全不需要查表？',
    options: ['因为它的密钥更短', '因为它只用加法、循环移位、异或', '因为它不用密钥'],
    answer: 1,
    explain:
      'ARX：Add（32 位加法，会进位）、Rotate（循环移位）、Xor。全部是寄存器内的算术，没有任何内存查表。',
  },
  {
    id: 'rot-consts',
    prompt: '四个旋转量 16 / 12 / 8 / 7 有什么共同用意？',
    options: [
      '都是素数',
      '都是 4 的倍数（除了 7）',
      '前三者让字节与半字重排能用 SIMD 一条指令完成',
    ],
    answer: 2,
    explain:
      '16 是半字交换、8 是字节旋转，都能映射到 SSE/NEON 的重排指令；12 和 7 补上剩下的扩散。这是为向量化挑的。',
  },
  {
    id: 'timing',
    prompt: '在共享缓存的机器上，哪种实现更不容易被缓存时序攻击？',
    options: ['AES 的 S-box 查表', 'ChaCha20 的 ARX', '两者一样'],
    answer: 1,
    explain:
      '表项落在哪个缓存行取决于下标，而下标来自密钥/明文 —— 攻击者能通过缓存命中时间反推。ARX 没有表，这条侧信道直接不存在。',
  },
]

export interface C4State {
  readonly index: number
  readonly mistakes: number
  readonly finished: boolean
}

export type C4Op = { readonly kind: 'option'; readonly index: number }

export const c4Arx: Machine<C4State, C4Op, void> = {
  id: 'chacha.c4',
  init(_seed: string, _assist: AssistConfig): C4State {
    return { index: 0, mistakes: 0, finished: false }
  },
  legal(state: C4State): readonly Op[] {
    return state.finished ? [] : [{ kind: 'option' }]
  },
  expected(state: C4State): C4Op | null {
    const question = C4_QUESTIONS[state.index]
    return question ? { kind: 'option', index: question.answer } : null
  },
  step(state: C4State, op: C4Op): StepResult<C4State, void> {
    const question = C4_QUESTIONS[state.index]
    if (!question) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '三问都答完了' } }
    }
    if (op.index !== question.answer) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: { kind: 'wrong-value', message: '再想想。', divergenceAt: state.index },
      }
    }
    const index = state.index + 1
    return {
      ok: true,
      state: { ...state, index, finished: index >= C4_QUESTIONS.length },
      events: [],
    }
  },
  status(state: C4State) {
    return state.finished ? 'solved' : 'running'
  },
  view(state: C4State): ViewModel {
    return { index: state.index, total: C4_QUESTIONS.length }
  },
  reference(state: C4State): readonly C4Op[] {
    return C4_QUESTIONS.slice(state.index).map((question) => ({
      kind: 'option',
      index: question.answer,
    }))
  },
}
