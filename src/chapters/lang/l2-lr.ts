/**
 * L2 · SLR 分析表 —— 你是 LR 分析器的驱动程序。
 *
 * 文法（SLR(1)，分析表已摊在界面上，只读）：
 *   1: E → E + T      2: E → T      3: T → ( E )      4: T → n
 *
 * 每一步：看栈顶状态和向前看符号，查表并手写动作编码：
 *   shift sX → 写 100+X；reduce rY → 写 Y；接受 → 写 9。
 * 机器按你的动作搬状态栈，账本实时摊出栈内容。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { buildLrTable, type LrAction, type LrStep, lrParse } from '../../domains/lang'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export const L2_EXPRS: readonly string[] = ['n+n+n', '(n+n)+n', 'n+(n+n)', '((n)+n)+n']

export const L2_ACC = 9
export const L2_SHIFT_BASE = 100

export const TABLE = buildLrTable()

export interface L2State extends LabState {
  readonly expr: string
  readonly tokens: readonly string[]
  readonly steps: readonly LrStep[]
  readonly stepIndex: number
  /** 机器维护的状态栈（账本展示用） */
  readonly stack: readonly number[]
}

export type L2Op = { readonly kind: 'step'; readonly value: number }

export function l2EncodeAction(action: LrAction): number {
  if (action.type === 'accept') return L2_ACC
  if (action.type === 'shift') return L2_SHIFT_BASE + action.value
  return action.value
}

export function l2ActionText(action: LrAction): string {
  if (action.type === 'accept') return 'acc'
  if (action.type === 'shift') return `s${action.value}`
  return `r${action.value}`
}

function makeState(seed: string): L2State {
  const rng = new Rng(`l2:${seed}`)
  const expr = rng.pick(L2_EXPRS)
  const tokens = expr.match(/n|[+()]/g) as string[]
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    expr,
    tokens,
    steps: lrParse(tokens),
    stepIndex: 0,
    stack: [0],
  }
}

export const l2Parser: Machine<L2State, L2Op, void> = {
  id: 'lang.lr',

  init(seed: string, _assist: AssistConfig): L2State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    return [{ kind: 'step', value: 0 }]
  },

  expected(state): L2Op | null {
    if (state.finished) return null
    const step = state.steps[state.stepIndex] as LrStep
    return { kind: 'step', value: l2EncodeAction(step.action) }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')
    if (op.kind !== 'step') return fail(state, '现在按分析表写这一步的动作编码')
    const step = state.steps[state.stepIndex] as LrStep
    if (op.value !== l2EncodeAction(step.action)) {
      return fail(
        state,
        `查表：栈顶状态 ${step.state} × 向前看 ${step.lookahead === '$' ? '$（结束符）' : step.lookahead}。ACTION[s${step.state}][${step.lookahead === '$' ? '$' : step.lookahead}] 才是这一步的动作：shift 写 100+目标状态，reduce 写产生式编号，接受写 9。`,
      )
    }
    const action = step.action
    if (action.type === 'accept') {
      return ok({ ...state, stepIndex: state.stepIndex + 1, finished: true })
    }
    if (action.type === 'shift') {
      return ok({
        ...state,
        stepIndex: state.stepIndex + 1,
        stack: [...state.stack, action.value],
      })
    }
    // reduce：弹出产生式右部长度，再按 GOTO 压入
    const prod = (
      [
        { lhs: 'E', rhs: ['E', '+', 'T'] },
        { lhs: 'E', rhs: ['T'] },
        { lhs: 'T', rhs: ['(', 'E', ')'] },
        { lhs: 'T', rhs: ['n'] },
      ] as const
    )[action.value - 1] as { lhs: string; rhs: readonly string[] }
    const popped = [...state.stack].slice(0, state.stack.length - prod.rhs.length)
    const top = popped[popped.length - 1] as number
    const gotoCol = prod.lhs === 'E' ? 0 : 1
    const target = TABLE.goto[top]?.[gotoCol] ?? null
    if (target === null) return fail(state, '内部错误：GOTO 缺失')
    return ok({
      ...state,
      stepIndex: state.stepIndex + 1,
      stack: [...popped, target],
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeL2(state)
  },

  reference(state) {
    return referenceOf(l2Parser, state)
  },
}

export function describeL2(state: L2State): LabView {
  const step = state.steps[state.stepIndex] as LrStep | undefined
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value:
        step === undefined
          ? '已接受'
          : `第 ${state.stepIndex + 1} 步 · 栈顶状态 ${step.state} · 向前看 ${step.lookahead}`,
    },
    {
      label: '本步输入',
      value: '手写动作编码：shift sX → 100+X，reduce rY → Y，接受 → 9',
    },
    { label: '输出', value: '机器按你的动作搬状态栈，栈内容见账本' },
    {
      label: '状态怎么变',
      value: 'shift：压入目标状态并读下一个符号；reduce：弹出产生式右部长度，GOTO 后压入',
    },
  ]
  const ledger: LedgerRow[] = [
    { label: '输入串', value: state.expr, tone: 'observe' },
    {
      label: '文法',
      value: '1: E→E+T · 2: E→T · 3: T→(E) · 4: T→n',
      tone: 'observe',
    },
    {
      label: '状态栈',
      value: state.stack.map((value) => `s${value}`).join(' '),
    },
    {
      label: '动作轨迹',
      value:
        state.stepIndex === 0
          ? '—'
          : state.steps
              .slice(0, state.stepIndex)
              .map((done) => l2ActionText(done.action))
              .join(' '),
      tone: 'observe',
    },
  ]
  return {
    phase: 0,
    phases: [{ title: 'SLR 驱动', detail: '查表 → shift / reduce / acc' }],
    rule,
    ledger,
    progress: { done: state.stepIndex, total: state.steps.length },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const L2_META: LabMeta = {
  id: 'l2',
  code: 'L2',
  title: 'SLR 分析表',
  role: '你是 LR 分析器的驱动程序',
  intro:
    '分析表是只读的 ROM。每一步看栈顶状态与向前看符号，手写动作编码（shift 100+X / reduce 产生式号 / acc 9），机器搬栈，直到 acc。',
  minutes: 15,
  series: '形式语法',
}
