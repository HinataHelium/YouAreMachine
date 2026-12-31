/**
 * L0 · 子集构造 —— 你是 NFA→DFA 的确定化器。
 *
 * 给一个正则（Thompson 构造出的 ε-NFA 已摊在界面上）：
 *   1. 写出开始状态的 ε-闭包（DFA 的 0 号状态）；
 *   2. 按发现顺序，对每个子集写出读 a、读 b 之后的 ε-闭包（新子集自动入队）；
 *   3. 最后标出所有包含 NFA 接受态的子集编号。
 *
 * 全程手写状态集合，终局与 `subsetConstruct` 的发现顺序逐项相等。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { epsClosure, type Nfa, regexToNfa, symClosure } from '../../domains/lang'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export const L0_PATTERNS: readonly string[] = ['(a|b)*abb', '(a|b)*a(a|b)', '(a|b)*bb']

export interface L0State extends LabState {
  readonly pattern: string
  readonly nfa: Nfa
  /** 已发现的 DFA 子集（发现顺序，升序去重的 NFA 状态列表） */
  readonly subsets: readonly (readonly number[])[]
  readonly deltaA: readonly number[]
  readonly deltaB: readonly number[]
  /** 下一个要写转移行的子集下标 */
  readonly cursor: number
  readonly acceptsDone: boolean
}

export type L0Op =
  | { readonly kind: 'start'; readonly values: readonly number[] }
  | { readonly kind: 'row'; readonly a: readonly number[]; readonly b: readonly number[] }
  | { readonly kind: 'accepts'; readonly values: readonly number[] }

function makeState(seed: string): L0State {
  const rng = new Rng(`l0:${seed}`)
  const pattern = rng.pick(L0_PATTERNS)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    pattern,
    nfa: regexToNfa(pattern),
    subsets: [],
    deltaA: [],
    deltaB: [],
    cursor: 0,
    acceptsDone: false,
  }
}

export function l0Expected(state: L0State): L0Op {
  if (state.subsets.length === 0) {
    return { kind: 'start', values: epsClosure([state.nfa.start], state.nfa) }
  }
  if (state.cursor < state.subsets.length) {
    const subset = state.subsets[state.cursor] as readonly number[]
    return {
      kind: 'row',
      a: symClosure(subset, 'a', state.nfa),
      b: symClosure(subset, 'b', state.nfa),
    }
  }
  return {
    kind: 'accepts',
    values: state.subsets
      .map((subset, id) => (subset.includes(state.nfa.accept) ? id : -1))
      .filter((id) => id >= 0),
  }
}

function listEquals(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

export function l0ListText(values: readonly number[]): string {
  return values.length === 0 ? '∅' : values.join(' ')
}

function internSubset(state: L0State, states: readonly number[]): { next: L0State; id: number } {
  const existing = state.subsets.findIndex((subset) => listEquals(subset, states))
  if (existing >= 0) return { next: state, id: existing }
  return {
    next: { ...state, subsets: [...state.subsets, [...states]] },
    id: state.subsets.length,
  }
}

export const l0Subset: Machine<L0State, L0Op, void> = {
  id: 'lang.subset',

  init(seed: string, _assist: AssistConfig): L0State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.subsets.length === 0) return [{ kind: 'start', values: [] }]
    if (state.cursor < state.subsets.length) return [{ kind: 'row', a: [], b: [] }]
    return [{ kind: 'accepts', values: [] }]
  },

  expected(state) {
    if (state.finished) return null
    return l0Expected(state)
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')
    const expected = l0Expected(state)

    if (expected.kind === 'start') {
      if (op.kind !== 'start')
        return fail(state, '第一步：写出开始状态的 ε-闭包（DFA 的 0 号子集）')
      if (!listEquals(op.values, expected.values)) {
        return fail(
          state,
          'ε-闭包：从给定状态出发，沿 ε 边能到的所有状态（含自身），升序去重。NFA 的 ε 转移表见界面。',
        )
      }
      return ok({ ...state, subsets: [op.values] })
    }

    if (expected.kind === 'row') {
      if (op.kind !== 'row') return fail(state, '现在写当前子集读 a、读 b 后的 ε-闭包')
      if (!listEquals(op.a, expected.a) || !listEquals(op.b, expected.b)) {
        return fail(
          state,
          '子集构造一行：先对子集里每个状态查符号转移（a 列 / b 列），把结果并起来，再对并集求 ε-闭包，升序去重。两个空泡都写 ∅。',
        )
      }
      const withA = internSubset(state, op.a)
      const withB = internSubset(withA.next, op.b)
      return ok({
        ...withB.next,
        deltaA: [...withB.next.deltaA, withA.id],
        deltaB: [...withB.next.deltaB, withB.id],
        cursor: state.cursor + 1,
      })
    }

    if (op.kind !== 'accepts') return fail(state, '最后一列：写出所有含 NFA 接受态的子集编号')
    if (!listEquals(op.values, expected.values)) {
      return fail(
        state,
        '接受子集：DFA 子集里只要含有 NFA 的接受态（界面表中标 ★ 的状态），它就是接受态。按子集编号升序写。',
      )
    }
    return ok({ ...state, acceptsDone: true, finished: true })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeL0(state)
  },

  reference(state) {
    return referenceOf(l0Subset, state)
  },
}

export function describeL0(state: L0State): LabView {
  const expected = l0Expected(state)
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value:
        state.subsets.length === 0
          ? '还没有 DFA 状态'
          : `已发现 ${state.subsets.length} 个子集 · 正在给子集 ${state.cursor} 写转移行`,
    },
    {
      label: '本步输入',
      value:
        expected.kind === 'start'
          ? '手写开始状态的 ε-闭包（空格分隔状态号）'
          : expected.kind === 'row'
            ? '手写读 a 后的 ε-闭包 和 读 b 后的 ε-闭包（空泡写 0 或留空）'
            : '手写所有接受子集的编号',
    },
    {
      label: '输出',
      value:
        expected.kind === 'row'
          ? `子集 ${state.cursor} 的 a 行、b 行（新子集按发现顺序入队）`
          : expected.kind === 'start'
            ? 'DFA 0 号子集'
            : 'DFA 接受集合',
    },
    {
      label: '状态怎么变',
      value: '闭包 → 发现新子集就入队 → 逐行填 δ(a)、δ(b) → 标接受',
    },
  ]
  const nfaRows = state.nfa.eps.map((_, id) => ({
    id,
    eps: state.nfa.eps[id] ?? [],
    a: state.nfa.movesA[id] ?? [],
    b: state.nfa.movesB[id] ?? [],
    accept: id === state.nfa.accept,
  }))
  const ledger: LedgerRow[] = [
    {
      label: 'NFA 转移表（只读）',
      value: nfaRows
        .map(
          (row) =>
            `${row.accept ? '★' : ' '}q${row.id}: ε→${l0ListText(row.eps)} a→${l0ListText(row.a)} b→${l0ListText(row.b)}`,
        )
        .join(' · '),
      tone: 'observe',
    },
    {
      label: '已发现的子集',
      value:
        state.subsets.length === 0
          ? '—'
          : state.subsets
              .map(
                (subset, id) =>
                  `S${id}={${l0ListText(subset)}} a→${state.deltaA[id] ?? '?'} b→${state.deltaB[id] ?? '?'}`,
              )
              .join(' · '),
    },
    { label: '正则', value: state.pattern, tone: 'observe' },
  ]
  return {
    phase: 0,
    phases: [{ title: '子集构造', detail: 'ε-闭包 → 逐行确定性化 → 标接受' }],
    rule,
    ledger,
    progress: { done: state.cursor, total: Math.max(state.cursor + 1, state.subsets.length) },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const L0_META: LabMeta = {
  id: 'l0',
  code: 'L0',
  title: '子集构造',
  role: '你是把 ε-NFA 确定化成 DFA 的子集构造器',
  intro:
    '正则已摊成 ε-NFA。逐个子集写出读 a、读 b 后的 ε-闭包（新子集按发现顺序入队），最后标出接受子集。终局与参考实现逐项相等。',
  minutes: 15,
  series: '形式语法',
}
