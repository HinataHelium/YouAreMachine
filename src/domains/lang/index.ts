/**
 * 形式语法纯域：Thompson 正则 → NFA、子集构造、PDA 栈运行、SLR(1) 分析表与解析、
 * 词法分析、调度场算法（中缀 → 后缀）与栈式求值。
 *
 * 全部是纯函数：不 import React、不碰 DOM、不碰 Date、不碰 Math.random。
 * 每个函数都能在 Node 里单独跑测试。
 */

// ---------------------------------------------------------------------------
// L0 · 正则 → NFA（Thompson 构造）与子集构造
// ---------------------------------------------------------------------------

export type LangSym = 'a' | 'b'

export interface Nfa {
  readonly stateCount: number
  /** 每个状态的 ε-转移目标 */
  readonly eps: readonly (readonly number[])[]
  readonly movesA: readonly (readonly number[])[]
  readonly movesB: readonly (readonly number[])[]
  readonly start: number
  readonly accept: number
}

interface Fragment {
  readonly start: number
  readonly accept: number
}

class NfaBuilder {
  readonly eps: number[][] = []
  readonly movesA: number[][] = []
  readonly movesB: number[][] = []

  newState(): number {
    this.eps.push([])
    this.movesA.push([])
    this.movesB.push([])
    return this.eps.length - 1
  }

  char(sym: LangSym): Fragment {
    const start = this.newState()
    const accept = this.newState()
    if (sym === 'a') this.movesA[start].push(accept)
    else this.movesB[start].push(accept)
    return { start, accept }
  }

  concat(left: Fragment, right: Fragment): Fragment {
    this.eps[left.accept].push(right.start)
    return { start: left.start, accept: right.accept }
  }

  alt(left: Fragment, right: Fragment): Fragment {
    const start = this.newState()
    const accept = this.newState()
    this.eps[start].push(left.start, right.start)
    this.eps[left.accept].push(accept)
    this.eps[right.accept].push(accept)
    return { start, accept }
  }

  star(inner: Fragment): Fragment {
    const start = this.newState()
    const accept = this.newState()
    this.eps[start].push(inner.start, accept)
    this.eps[inner.accept].push(inner.start, accept)
    return { start, accept }
  }

  build(root: Fragment): Nfa {
    return {
      stateCount: this.eps.length,
      eps: this.eps,
      movesA: this.movesA,
      movesB: this.movesB,
      start: root.start,
      accept: root.accept,
    }
  }
}

/** 极小正则文法：字符 a/b、连接、`|`、`*`、括号。 */
export function regexToNfa(pattern: string): Nfa {
  const builder = new NfaBuilder()
  let pos = 0

  function peek(): string | null {
    return pos < pattern.length ? (pattern[pos] as string) : null
  }

  function parseAlt(): Fragment {
    let node = parseConcat()
    while (peek() === '|') {
      pos += 1
      node = builder.alt(node, parseConcat())
    }
    return node
  }

  function parseConcat(): Fragment {
    let node = parseStar()
    while (peek() !== null && peek() !== '|' && peek() !== ')') {
      node = builder.concat(node, parseStar())
    }
    return node
  }

  function parseStar(): Fragment {
    let node = parseAtom()
    while (peek() === '*') {
      pos += 1
      node = builder.star(node)
    }
    return node
  }

  function parseAtom(): Fragment {
    const ch = peek()
    if (ch === '(') {
      pos += 1
      const node = parseAlt()
      if (peek() !== ')') throw new Error(`正则括号不匹配：${pattern}`)
      pos += 1
      return node
    }
    if (ch === 'a' || ch === 'b') {
      pos += 1
      return builder.char(ch)
    }
    throw new Error(`正则出现不支持的字符：${ch ?? '结尾'}`)
  }

  const root = parseAlt()
  if (pos !== pattern.length) throw new Error(`正则解析未消费完：${pattern}`)
  return builder.build(root)
}

/** 状态集合的 ε-闭包（升序去重） */
export function epsClosure(states: readonly number[], nfa: Nfa): number[] {
  const seen = new Set<number>()
  const stack = [...states]
  while (stack.length > 0) {
    const state = stack.pop() as number
    if (seen.has(state)) continue
    seen.add(state)
    for (const next of nfa.eps[state] ?? []) stack.push(next)
  }
  return [...seen].sort((x, y) => x - y)
}

/** 对字符 sym 一步转移（不含 ε），升序去重 */
export function symMove(states: readonly number[], sym: LangSym, nfa: Nfa): number[] {
  const table = sym === 'a' ? nfa.movesA : nfa.movesB
  const seen = new Set<number>()
  for (const state of states) {
    for (const next of table[state] ?? []) seen.add(next)
  }
  return [...seen].sort((x, y) => x - y)
}

/** move 后接 ε-闭包 */
export function symClosure(states: readonly number[], sym: LangSym, nfa: Nfa): number[] {
  return epsClosure(symMove(states, sym, nfa), nfa)
}

export interface SubsetDfa {
  /** 下标 0 是 ε-闭包({start})；可能包含空集（死状态） */
  readonly subsets: readonly (readonly number[])[]
  readonly deltaA: readonly number[]
  readonly deltaB: readonly number[]
  readonly accepts: readonly boolean[]
}

/** 子集构造：按发现顺序给 DFA 状态编号 */
export function subsetConstruct(nfa: Nfa): SubsetDfa {
  const subsets: number[][] = []
  const index = new Map<string, number>()
  const deltaA: number[] = []
  const deltaB: number[] = []
  const accepts: boolean[] = []

  const key = (states: readonly number[]) => states.join(',')

  function intern(states: readonly number[]): number {
    const k = key(states)
    const existing = index.get(k)
    if (existing !== undefined) return existing
    const id = subsets.length
    subsets.push([...states])
    index.set(k, id)
    accepts.push(states.includes(nfa.accept))
    deltaA.push(-1)
    deltaB.push(-1)
    return id
  }

  const startSet = epsClosure([nfa.start], nfa)
  const startId = intern(startSet)
  for (let cursor = 0; cursor < subsets.length; cursor++) {
    const subset = subsets[cursor] as number[]
    const targetA = intern(symClosure(subset, 'a', nfa))
    deltaA[cursor] = targetA
    const targetB = intern(symClosure(subset, 'b', nfa))
    deltaB[cursor] = targetB
  }
  void startId
  return { subsets, deltaA, deltaB, accepts }
}

// ---------------------------------------------------------------------------
// L1 · 下推自动机：S → aSb | ε 的栈式运行
// ---------------------------------------------------------------------------

export interface PdaRun {
  /** 每消费一个输入符号后的栈（元素是压入的符号 'A' 的数量表示不合适，直接存符号串） */
  readonly stacks: readonly (readonly string[])[]
  /** 栈空即接受 */
  readonly accepted: boolean
  /** 遇到 b 但栈空 → 立即拒绝（stacks 到此截断） */
  readonly stuckAt: number | null
}

/** 识别 a^k b^m 的单状态 PDA：读 a 压 A，读 b 弹 A，栈空且输入尽 → 接受。 */
export function pdaRun(input: string): PdaRun {
  const stacks: string[][] = []
  let stack: string[] = []
  for (let i = 0; i < input.length; i++) {
    const sym = input[i]
    if (sym === 'a') {
      stack = [...stack, 'A']
    } else if (sym === 'b') {
      if (stack.length === 0) {
        return { stacks, accepted: false, stuckAt: i }
      }
      stack = stack.slice(0, -1)
    } else {
      throw new Error(`PDA 输入只允许 a/b：${input}`)
    }
    stacks.push([...stack])
  }
  return { stacks, accepted: stack.length === 0, stuckAt: null }
}

/** 最左推导每一步用的产生式（0: S → aSb，1: S → ε），识别 a^k b^k */
export function derivationProductions(k: number): number[] {
  if (k < 0) throw new Error(`k 必须非负：${k}`)
  return [...Array<number>(k).fill(0), 1]
}

// ---------------------------------------------------------------------------
// L2 · SLR(1)：固定文法 E → E + T | T；T → ( E ) | n
// ---------------------------------------------------------------------------

export const LR_PRODUCTIONS: readonly { readonly lhs: string; readonly rhs: readonly string[] }[] =
  [
    { lhs: 'E', rhs: ['E', '+', 'T'] },
    { lhs: 'E', rhs: ['T'] },
    { lhs: 'T', rhs: ['(', 'E', ')'] },
    { lhs: 'T', rhs: ['n'] },
  ]

export const LR_TERMINALS: readonly string[] = ['n', '+', '(', ')', '$']

export interface LrAction {
  readonly type: 'shift' | 'reduce' | 'accept'
  /** shift：目标状态；reduce：产生式编号（1 起） */
  readonly value: number
}

export interface LrTable {
  /** ACTION[state][terminal]；缺省为报错 */
  readonly action: readonly (readonly (LrAction | null)[])[]
  /** GOTO[state][nonterminal]，nonterminal 顺序 E、T */
  readonly goto: readonly (readonly (number | null)[])[]
  readonly stateCount: number
}

interface LrItem {
  readonly prod: number
  readonly dot: number
}

function itemKey(item: LrItem): string {
  return `${item.prod}.${item.dot}`
}

/** prod 0 是增广产生式 S' → E（不在 LR_PRODUCTIONS 里） */
function prodOf(prod: number): { lhs: string; rhs: readonly string[] } {
  return prod === 0
    ? { lhs: "S'", rhs: ['E'] }
    : (LR_PRODUCTIONS[prod - 1] as { lhs: string; rhs: readonly string[] })
}

function closureOf(items: readonly LrItem[]): LrItem[] {
  const set = new Map<string, LrItem>()
  const queue = [...items]
  while (queue.length > 0) {
    const item = queue.pop() as LrItem
    const key = itemKey(item)
    if (set.has(key)) continue
    set.set(key, item)
    const prod = prodOf(item.prod)
    const next = prod.rhs[item.dot]
    if (next === undefined) continue
    for (let p = 0; p < LR_PRODUCTIONS.length; p++) {
      const candidate = LR_PRODUCTIONS[p] as { lhs: string; rhs: readonly string[] }
      if (candidate.lhs === next) queue.push({ prod: p + 1, dot: 0 })
    }
  }
  return [...set.values()].sort((x, y) => x.prod - y.prod || x.dot - y.dot)
}

function gotoOf(items: readonly LrItem[], symbol: string): LrItem[] {
  const moved: LrItem[] = []
  for (const item of items) {
    const prod = prodOf(item.prod)
    if (prod.rhs[item.dot] === symbol) moved.push({ prod: item.prod, dot: item.dot + 1 })
  }
  return moved.length === 0 ? [] : closureOf(moved)
}

function followSet(nonterminal: string): readonly string[] {
  const follow = new Set<string>()
  const changed = (): void => {
    for (const prod of LR_PRODUCTIONS) {
      for (let i = 0; i < prod.rhs.length; i++) {
        if (prod.rhs[i] !== nonterminal) continue
        const next = prod.rhs[i + 1]
        if (next === undefined) {
          if (prod.lhs === nonterminal) continue
          for (const t of followSet(prod.lhs)) follow.add(t)
        } else if (next === nonterminal) {
        } else {
          follow.add(next)
        }
      }
    }
  }
  for (let i = 0; i < 4; i++) changed()
  if (nonterminal === 'E') follow.add('$')
  return [...follow]
}

/** 构造 SLR(1) 分析表。item.prod = 0 表示增广产生式 S' → E。 */
export function buildLrTable(): LrTable {
  const states: LrItem[][] = []
  const index = new Map<string, number>()
  const keyOf = (items: readonly LrItem[]) => items.map(itemKey).join(';')

  function intern(items: readonly LrItem[]): number {
    const closure = closureOf(items)
    const k = keyOf(closure)
    const existing = index.get(k)
    if (existing !== undefined) return existing
    const id = states.length
    states.push(closure)
    index.set(k, id)
    return id
  }

  intern([{ prod: 0, dot: 0 }])

  // 先把整个规范族收完（intern 过程 states 会增长）
  const symbols = ['E', 'T', 'n', '+', '(', ')']
  for (let cursor = 0; cursor < states.length; cursor++) {
    const items = states[cursor] as LrItem[]
    for (const symbol of symbols) {
      const moved = gotoOf(items, symbol)
      if (moved.length > 0) intern(moved)
    }
  }

  const findState = (items: readonly LrItem[]): number => {
    const id = index.get(keyOf(closureOf(items)))
    return id ?? -1
  }

  const action: (LrAction | null)[][] = states.map(() => LR_TERMINALS.map(() => null))
  const goto: (number | null)[][] = states.map(() => [null, null])

  for (let cursor = 0; cursor < states.length; cursor++) {
    const items = states[cursor] as LrItem[]
    for (const symbol of symbols) {
      const target = findState(gotoOf(items, symbol))
      if (target < 0) continue
      if (symbol === 'E') goto[cursor][0] = target
      else if (symbol === 'T') goto[cursor][1] = target
      else {
        const term = symbol as 'n' | '+' | '(' | ')'
        action[cursor][LR_TERMINALS.indexOf(term)] = { type: 'shift', value: target }
      }
    }
  }

  // reduce / accept：对每个状态找完整项（states 已定）
  for (let id = 0; id < states.length; id++) {
    const items = states[id] as LrItem[]
    for (const item of items) {
      if (item.prod === 0) {
        // S' → E·：接受
        action[id][LR_TERMINALS.indexOf('$')] = { type: 'accept', value: 0 }
        continue
      }
      const prod = LR_PRODUCTIONS[item.prod - 1] as { lhs: string; rhs: readonly string[] }
      if (item.dot !== prod.rhs.length) continue
      for (const terminal of followSet(prod.lhs)) {
        const col = LR_TERMINALS.indexOf(terminal)
        action[id][col] = { type: 'reduce', value: item.prod }
      }
    }
  }

  return { action, goto, stateCount: states.length }
}

export interface LrStep {
  /** 栈顶状态 */
  readonly state: number
  readonly lookahead: string
  readonly action: LrAction
}

/** SLR 解析轨迹（输入以 $ 结尾） */
export function lrParse(tokens: readonly string[]): readonly LrStep[] {
  const table = buildLrTable()
  const input = [...tokens, '$']
  const stack: number[] = [0]
  const steps: LrStep[] = []
  let pos = 0
  for (let guard = 0; guard < 256; guard++) {
    const state = stack[stack.length - 1] as number
    const lookahead = input[pos] as string
    const col = LR_TERMINALS.indexOf(lookahead)
    const act = table.action[state]?.[col] ?? null
    if (act === null) throw new Error(`SLR 语法错误：状态 ${state} 遇到 ${lookahead}`)
    steps.push({ state, lookahead, action: act })
    if (act.type === 'accept') return steps
    if (act.type === 'shift') {
      stack.push(act.value)
      pos += 1
      continue
    }
    const prod = LR_PRODUCTIONS[act.value - 1] as { lhs: string; rhs: readonly string[] }
    for (let i = 0; i < prod.rhs.length; i++) stack.pop()
    const top = stack[stack.length - 1] as number
    const gotoCol = prod.lhs === 'E' ? 0 : 1
    const target = table.goto[top]?.[gotoCol] ?? null
    if (target === null) throw new Error(`SLR GOTO 缺失：状态 ${top} → ${prod.lhs}`)
    stack.push(target)
  }
  throw new Error('SLR 解析步数超出上限')
}

// ---------------------------------------------------------------------------
// L3 · 词法 → 后缀（调度场）→ 栈式求值
// ---------------------------------------------------------------------------

export type ExprToken =
  | { readonly kind: 'num'; readonly value: number }
  | {
      readonly kind: '+' | '-' | '*' | '(' | ')'
    }

export function tokenizeExpr(text: string): readonly ExprToken[] {
  const matches = text.match(/\d+|[+\-*/()]/g)
  if (matches === null) throw new Error(`词法分析失败：${text}`)
  return matches.map((part) => {
    if (/^\d+$/.test(part)) return { kind: 'num', value: Number.parseInt(part, 10) }
    if (part === '/') throw new Error(`暂不支持除法：${text}`)
    return { kind: part as '+' | '-' | '*' | '(' | ')' }
  })
}

export function tokenKey(token: ExprToken): string {
  return token.kind === 'num' ? `${token.value}` : token.kind
}

const PRECEDENCE: Record<string, number> = { '+': 1, '-': 1, '*': 2 }

/** 调度场算法：中缀 → 后缀（RPN），不含括号 */
export function toRpn(tokens: readonly ExprToken[]): readonly ExprToken[] {
  const output: ExprToken[] = []
  const ops: string[] = []
  for (const token of tokens) {
    if (token.kind === 'num') {
      output.push(token)
      continue
    }
    if (token.kind === '(') {
      ops.push('(')
      continue
    }
    if (token.kind === ')') {
      while (ops.length > 0 && ops[ops.length - 1] !== '(') {
        output.push({ kind: ops.pop() as '+' | '-' | '*' })
      }
      if (ops.pop() !== '(') throw new Error('括号不匹配')
      continue
    }
    const prec = PRECEDENCE[token.kind] as number
    while (ops.length > 0) {
      const top = ops[ops.length - 1] as string
      if (top === '(') break
      if ((PRECEDENCE[top] as number) < prec) break
      output.push({ kind: ops.pop() as '+' | '-' | '*' })
    }
    ops.push(token.kind)
  }
  while (ops.length > 0) {
    const top = ops.pop() as string
    if (top === '(') throw new Error('括号不匹配')
    output.push({ kind: top as '+' | '-' | '*' })
  }
  return output
}

export interface RpnRun {
  /** 每消费一个 RPN token 后的操作数栈 */
  readonly stacks: readonly (readonly number[])[]
  readonly value: number
}

/** 栈式求值 */
export function evalRpn(tokens: readonly ExprToken[]): RpnRun {
  const stacks: number[][] = []
  let stack: number[] = []
  for (const token of tokens) {
    if (token.kind === 'num') {
      stack = [...stack, token.value]
    } else {
      const b = stack[stack.length - 1]
      const a = stack[stack.length - 2]
      if (a === undefined || b === undefined) throw new Error('RPN 操作数不足')
      stack = [
        ...stack.slice(0, -2),
        token.kind === '+' ? a + b : token.kind === '-' ? a - b : a * b,
      ]
    }
    stacks.push([...stack])
  }
  const value = stack[stack.length - 1]
  if (value === undefined || stack.length !== 1) throw new Error('RPN 求值失败：栈没有归一')
  return { stacks, value }
}
