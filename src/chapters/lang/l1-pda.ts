/**
 * L1 · 下推自动机 —— 你是 PDA 的栈控制器。
 *
 * 文法 S → aSb | ε（识别 a^k b^k）。
 *   1. 先写出最左推导每一步用的产生式编号（0: S → aSb，1: S → ε）；
 *   2. 再当栈控制器：逐个输入符号手写「消费这个符号之后的栈」
 *      （读 a 压 A，读 b 弹 A，栈内容以 A 的个数表示）。
 *
 * 种子可能给出 a^k b^m（m ≠ k）——那台 PDA 会诚实地走到拒绝，你照样逐符号写栈。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { derivationProductions, pdaRun } from '../../domains/lang'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface L1State extends LabState {
  readonly input: string
  readonly inLanguage: boolean
  /** 最左推导用的产生式序列（仅 inLanguage 时有） */
  readonly productions: readonly number[] | null
  /** 每消费一个符号后的栈（A 的个数） */
  readonly stacks: readonly number[]
}

export type L1Op =
  | { readonly kind: 'prods'; readonly values: readonly number[] }
  | { readonly kind: 'stack'; readonly value: number }

export function l1ExpectedStacks(state: L1State): readonly number[] {
  const run = pdaRun(state.input)
  return run.stacks.map((stack) => stack.length)
}

function makeState(seed: string): L1State {
  const rng = new Rng(`l1:${seed}`)
  const k = 3 + rng.nextInt(3) // 3..5
  const balanced = rng.nextInt(2) === 0
  const m = balanced ? k : 1 + rng.nextInt(k - 1) // m < k → 拒绝
  const input = 'a'.repeat(k) + 'b'.repeat(m)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    input,
    inLanguage: balanced,
    productions: balanced ? null : null,
    stacks: [],
  }
}

function listEquals(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

export function l1Finished(state: L1State): boolean {
  return state.stacks.length === state.input.length
}

export const l1Pda: Machine<L1State, L1Op, void> = {
  id: 'lang.pda',

  init(seed: string, _assist: AssistConfig): L1State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.inLanguage && state.productions === null) return [{ kind: 'prods', values: [] }]
    return [{ kind: 'stack', value: 0 }]
  },

  expected(state): L1Op | null {
    if (l1Finished(state)) return null
    const expectedStacks = l1ExpectedStacks(state)
    if (state.inLanguage && state.productions === null) {
      return { kind: 'prods', values: derivationProductions(state.input.length / 2) }
    }
    return { kind: 'stack', value: expectedStacks[state.stacks.length] as number }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.inLanguage && state.productions === null) {
      if (op.kind !== 'prods') return fail(state, '先写最左推导的产生式序列')
      if (!listEquals(op.values, derivationProductions(state.input.length / 2))) {
        return fail(
          state,
          '最左推导：栈控制器开跑前，先把每个 S 展开用的产生式按顺序写出来——有多少个 a 就展开多少次 S → aSb，最后收一次 S → ε。',
        )
      }
      return ok({ ...state, productions: [...op.values], phase: 1 })
    }

    if (op.kind !== 'stack') return fail(state, '现在手写消费当前符号后的栈（A 的个数）')
    const expectedStacks = l1ExpectedStacks(state)
    const index = state.stacks.length
    const expectedValue = expectedStacks[index] as number
    if (op.value !== expectedValue) {
      const sym = state.input[index] as string
      return fail(
        state,
        sym === 'a'
          ? `第 ${index + 1} 个符号是 a：压栈，栈里 A 的个数 = 之前的个数 + 1。`
          : `第 ${index + 1} 个符号是 b：弹栈，栈里 A 的个数 = 之前的个数 − 1；栈空还弹就是卡死（本例输入保证不会发生）。`,
      )
    }
    const stacks = [...state.stacks, op.value]
    return ok({ ...state, stacks, finished: stacks.length === state.input.length })
  },

  status(state) {
    return l1Finished(state) ? 'solved' : 'running'
  },

  view(state) {
    return describeL1(state)
  },

  reference(state) {
    return referenceOf(l1Pda, state)
  },
}

export function describeL1(state: L1State): LabView {
  const run = pdaRun(state.input)
  const accepted = l1Finished(state) && run.accepted
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value:
        state.productions === null && state.inLanguage
          ? '推导段：还没有写产生式序列'
          : `栈控制段：已消费 ${state.stacks.length} / ${state.input.length} 个符号`,
    },
    {
      label: '本步输入',
      value:
        state.productions === null && state.inLanguage
          ? '一次写出最左推导的产生式编号（0: S→aSb，1: S→ε），共 (a 的个数 + 1) 个'
          : '手写消费当前符号后的栈（A 的个数）',
    },
    { label: '输出', value: '栈内容逐符号摊在账本上' },
    {
      label: '状态怎么变',
      value: '读 a → 压 A；读 b → 弹 A；输入耗尽且栈空 → 接受',
    },
  ]
  const stackText = state.stacks.map((count, index) => `${state.input[index]}→${count}`).join(' ')
  const ledger: LedgerRow[] = [
    { label: '输入串', value: state.input, tone: 'observe' },
    { label: '文法', value: 'S → aSb | ε', tone: 'observe' },
    {
      label: '推导产生式',
      value: state.productions === null ? '—' : state.productions.join(' '),
    },
    { label: '栈轨迹（符号→A 个数）', value: stackText === '' ? '—' : stackText },
    {
      label: '判决（由机器按栈空判定）',
      value: l1Finished(state) ? (accepted ? '接受（栈空）' : '拒绝（栈未空）') : '运行中',
      tone: 'observe',
    },
  ]
  return {
    phase: state.productions === null ? 0 : 1,
    phases: [
      { title: '最左推导', detail: 'S → aSb | ε 一步步展开' },
      { title: '栈控制', detail: '逐符号压栈 / 弹栈' },
    ],
    rule,
    ledger,
    progress: { done: state.stacks.length, total: state.input.length },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const L1_META: LabMeta = {
  id: 'l1',
  code: 'L1',
  title: '下推自动机',
  role: '你是识别 a^k b^k 的 PDA 栈控制器',
  intro:
    '先写最左推导的产生式序列，再逐符号手写栈（读 a 压 A、读 b 弹 A）。种子可能给出不在语言里的串——PDA 会诚实地拒绝，你照样写完整个栈轨迹。',
  minutes: 12,
  series: '形式语法',
}
