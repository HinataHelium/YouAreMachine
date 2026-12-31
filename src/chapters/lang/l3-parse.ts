/**
 * L3 · 词法 → 后缀 → 栈式求值 —— 你是表达式解释器的三段流水线。
 *
 * 给一个含 +、-、* 和括号的表达式（数字可能多位）：
 *   1. 词法：把字符流切成 token（多位数不能拆开）；
 *   2. 调度场：手写中缀 → 后缀（RPN）的 token 序列；
 *   3. 求值：逐个 RPN token 手写操作数栈。
 *
 * 终局：token、RPN、栈轨迹与值全部和域函数逐项相等。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { type ExprToken, evalRpn, tokenizeExpr, tokenKey, toRpn } from '../../domains/lang'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export const L3_EXPRS: readonly string[] = ['12+3*(4-1)', '2*(3+4)-5', '8-2*3+1', '(1+2)*(3+4)']

export interface L3State extends LabState {
  readonly expr: string
  readonly tokensDone: boolean
  readonly rpnDone: boolean
  /** 求值段：每消费一个 RPN token 后的栈 */
  readonly stacks: readonly (readonly number[])[]
}

export type L3Op =
  | { readonly kind: 'tokens'; readonly text: string }
  | { readonly kind: 'rpn'; readonly text: string }
  | { readonly kind: 'stack'; readonly values: readonly number[] }

function makeState(seed: string): L3State {
  const rng = new Rng(`l3:${seed}`)
  const expr = rng.pick(L3_EXPRS)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    expr,
    tokensDone: false,
    rpnDone: false,
    stacks: [],
  }
}

function parseText(text: string): readonly ExprToken[] {
  const cleaned = text.trim()
  if (cleaned.length === 0) return []
  return tokenizeExpr(cleaned)
}

function tokenListEquals(a: readonly ExprToken[], b: readonly ExprToken[]): boolean {
  return (
    a.length === b.length &&
    a.every((token, index) => tokenKey(token) === tokenKey(b[index] as ExprToken))
  )
}

export function l3RpnOf(state: L3State): readonly ExprToken[] {
  return toRpn(tokenizeExpr(state.expr))
}

export function l3RunOf(state: L3State): ReturnType<typeof evalRpn> {
  return evalRpn(l3RpnOf(state))
}

export const l3Interpreter: Machine<L3State, L3Op, void> = {
  id: 'lang.interpreter',

  init(seed: string, _assist: AssistConfig): L3State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (!state.tokensDone) return [{ kind: 'tokens', text: '' }]
    if (!state.rpnDone) return [{ kind: 'rpn', text: '' }]
    return [{ kind: 'stack', values: [] }]
  },

  expected(state): L3Op | null {
    if (state.finished) return null
    if (!state.tokensDone) {
      return { kind: 'tokens', text: tokenizeExpr(state.expr).map(tokenKey).join(' ') }
    }
    if (!state.rpnDone) {
      return { kind: 'rpn', text: l3RpnOf(state).map(tokenKey).join(' ') }
    }
    const run = l3RunOf(state)
    return { kind: 'stack', values: run.stacks[state.stacks.length] as number[] }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (!state.tokensDone) {
      if (op.kind !== 'tokens') return fail(state, '先做词法分析：把表达式切成 token 流')
      let parsed: readonly ExprToken[]
      try {
        parsed = parseText(op.text)
      } catch {
        return fail(state, '只能包含数字、+、-、*、(、) 和空格')
      }
      const expected = tokenizeExpr(state.expr)
      if (!tokenListEquals(parsed, expected)) {
        return fail(
          state,
          '词法规则：连续数字是一个 token（多位数不能拆开），运算符与括号各是一个 token。用空格隔开写。',
        )
      }
      return ok({ ...state, tokensDone: true, phase: 1 })
    }

    if (!state.rpnDone) {
      if (op.kind !== 'rpn') return fail(state, '现在手写中缀 → 后缀的 token 序列')
      let parsed: readonly ExprToken[]
      try {
        parsed = parseText(op.text)
      } catch {
        return fail(state, '只能包含数字、+、-、*、(、) 和空格')
      }
      const expected = l3RpnOf(state)
      if (!tokenListEquals(parsed, expected)) {
        return fail(
          state,
          '调度场规则：数字直接输出；运算符按优先级（* 高于 +、-）弹栈输出；括号把栈隔离，右括号弹到左括号为止。写出最终的 RPN 序列（不含括号）。',
        )
      }
      return ok({ ...state, rpnDone: true, phase: 2 })
    }

    if (op.kind !== 'stack') return fail(state, '现在手写消费当前 RPN token 后的操作数栈')
    const run = l3RunOf(state)
    const expected = run.stacks[state.stacks.length] as number[]
    const got = op.values
    if (
      got.length !== expected.length ||
      got.some((value, index) => value !== (expected[index] as number))
    ) {
      return fail(
        state,
        '栈式求值：数字压栈；遇到运算符弹出两个操作数（先弹的是右操作数），算完把结果压回去。',
      )
    }
    const stacks = [...state.stacks, got]
    return ok({ ...state, stacks, finished: stacks.length === l3RpnOf(state).length })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeL3(state)
  },

  reference(state) {
    return referenceOf(l3Interpreter, state)
  },
}

export function describeL3(state: L3State): LabView {
  const run = l3RunOf(state)
  const rpn = l3RpnOf(state)
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value: !state.tokensDone
        ? '词法段：还没有写 token 流'
        : !state.rpnDone
          ? '调度场段：还没有写 RPN 序列'
          : `求值段：已消费 ${state.stacks.length} / ${rpn.length} 个 RPN token`,
    },
    {
      label: '本步输入',
      value: !state.tokensDone
        ? '手写 token 流（空格隔开；多位数是一个 token）'
        : !state.rpnDone
          ? '手写后缀序列（空格隔开，不含括号）'
          : '手写消费当前 RPN token 后的栈（数字，空格隔开）',
    },
    { label: '输出', value: 'token 流 → RPN → 栈轨迹，全部摊在账本上' },
    {
      label: '状态怎么变',
      value: '词法逐字符扫描；调度场按优先级弹栈；求值遇运算符弹两个操作数、压回结果',
    },
  ]
  const stackText = state.stacks
    .map((stack, index) => `${tokenKey(rpn[index] as ExprToken)}→[${stack.join(',')}]`)
    .join('  ')
  const ledger: LedgerRow[] = [
    { label: '表达式', value: state.expr, tone: 'observe' },
    {
      label: 'token 流',
      value: state.tokensDone ? tokenizeExpr(state.expr).map(tokenKey).join(' ') : '—',
    },
    {
      label: 'RPN 序列',
      value: state.rpnDone ? rpn.map(tokenKey).join(' ') : '—',
    },
    { label: '栈轨迹（token→栈）', value: stackText === '' ? '—' : stackText },
    {
      label: '终值（机器按最后一栈判定）',
      value: state.finished ? `${run.value}` : '求值中',
      tone: 'observe',
    },
  ]
  return {
    phase: !state.tokensDone ? 0 : !state.rpnDone ? 1 : 2,
    phases: [
      { title: '词法', detail: '字符流 → token 流' },
      { title: '调度场', detail: '中缀 → 后缀（RPN）' },
      { title: '栈式求值', detail: '逐 token 压弹栈' },
    ],
    rule,
    ledger,
    progress: {
      done: state.stacks.length + (state.rpnDone ? 0 : 0),
      total: Math.max(rpn.length, 1),
    },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const L3_META: LabMeta = {
  id: 'l3',
  code: 'L3',
  title: '表达式解释器',
  role: '你是 词法 → 调度场 → 栈式求值 的三段流水线',
  intro:
    '多位数不能拆、优先级不靠背结论靠弹栈。词法写 token 流，调度场写 RPN，求值逐 token 写栈。终局与域函数逐项相等。',
  minutes: 15,
  series: '形式语法',
}
