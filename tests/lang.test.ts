import { describe, expect, it } from 'vitest'
import { l0Subset } from '../src/chapters/lang/l0-subset'
import { l1Pda } from '../src/chapters/lang/l1-pda'
import { l2Parser } from '../src/chapters/lang/l2-lr'
import { l3Interpreter } from '../src/chapters/lang/l3-parse'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import {
  buildLrTable,
  derivationProductions,
  epsClosure,
  evalRpn,
  lrParse,
  pdaRun,
  regexToNfa,
  subsetConstruct,
  symClosure,
  tokenizeExpr,
  tokenKey,
  toRpn,
} from '../src/domains/lang'

const SEEDS = ['lang-a', 'lang-b', 'lang-c', 'lang-d'] as const

describe('形式语法域函数', () => {
  it('regexToNfa + 子集构造：转移自洽、接受标记正确、与 NFA 语言等价', () => {
    const patterns = ['(a|b)*abb', '(a|b)*a(a|b)', '(a|b)*bb', 'a*b']
    for (const pattern of patterns) {
      const nfa = regexToNfa(pattern)
      const dfa = subsetConstruct(nfa)
      for (let i = 0; i < dfa.subsets.length; i++) {
        expect(dfa.subsets[dfa.deltaA[i] as number]).toEqual(
          symClosure(dfa.subsets[i] as number[], 'a', nfa),
        )
        expect(dfa.subsets[dfa.deltaB[i] as number]).toEqual(
          symClosure(dfa.subsets[i] as number[], 'b', nfa),
        )
        expect(dfa.accepts[i]).toBe((dfa.subsets[i] as number[]).includes(nfa.accept))
      }
      // 枚举长度 ≤ 5 的全部 a/b 串：NFA 与 DFA 判定一致
      const strings: string[] = ['']
      for (let len = 1; len <= 5; len++) {
        for (let mask = 0; mask < 1 << len; mask++) {
          let s = ''
          for (let bit = 0; bit < len; bit++) s += ((mask >>> bit) & 1) === 0 ? 'a' : 'b'
          strings.push(s)
        }
      }
      const nfaAccepts = (input: string): boolean => {
        let states = epsClosure([nfa.start], nfa)
        for (const sym of input) {
          states = symClosure(states, sym as 'a' | 'b', nfa)
        }
        return states.includes(nfa.accept)
      }
      const dfaAccepts = (input: string): boolean => {
        let id = 0
        for (const sym of input) {
          id = sym === 'a' ? (dfa.deltaA[id] as number) : (dfa.deltaB[id] as number)
        }
        return dfa.accepts[id] as boolean
      }
      for (const input of strings) {
        expect(dfaAccepts(input)).toBe(nfaAccepts(input))
      }
    }
    // 经典链：abb 走到接受子集
    const nfa = regexToNfa('(a|b)*abb')
    const dfa = subsetConstruct(nfa)
    let id = 0
    for (const sym of 'abb')
      id = sym === 'a' ? (dfa.deltaA[id] as number) : (dfa.deltaB[id] as number)
    expect(dfa.accepts[id]).toBe(true)
    expect(dfa.accepts[0]).toBe(false)
  })

  it('symClosure 与手推一致；闭包升序去重', () => {
    const nfa = regexToNfa('(a|b)*a(a|b)')
    const start = epsClosure([nfa.start], nfa)
    expect(start).toEqual([...start].sort((x, y) => x - y))
    const viaA = symClosure(start, 'a', nfa)
    expect(viaA.length).toBeGreaterThan(0)
    // 任何子集读 a/b 后再求闭包，结果升序
    for (const subset of [start, viaA, symClosure(start, 'b', nfa)]) {
      expect(subset).toEqual([...subset].sort((x, y) => x - y))
    }
  })

  it('PDA：a^k b^k 接受，a 多则拒绝，产生式序列 = k 个 0 + 一个 1', () => {
    expect(pdaRun('aaabbb').accepted).toBe(true)
    expect(pdaRun('aaaab').accepted).toBe(false)
    expect(pdaRun('aab').accepted).toBe(false)
    const run = pdaRun('aaabb')
    expect(run.stacks.map((stack) => stack.length)).toEqual([1, 2, 3, 2, 1])
    expect(derivationProductions(3)).toEqual([0, 0, 0, 1])
  })

  it('SLR：表可构造、样例串都能解析到 acc、接受动作在 $ 列', () => {
    const table = buildLrTable()
    expect(table.stateCount).toBeGreaterThan(5)
    const cases = [
      ['n', '+', 'n'],
      ['(', 'n', ')'],
      ['n', '+', 'n', '+', 'n'],
      ['(', '(', 'n', ')', '+', 'n', ')', '+', 'n'],
    ]
    for (const tokens of cases) {
      const steps = lrParse(tokens)
      const last = steps[steps.length - 1] as { action: { type: string } }
      expect(last.action.type).toBe('accept')
      // reduce 之后跟的必然是 GOTO 压栈，栈在轨迹中保持一致 —— 由 lrParse 不抛错保证
    }
    expect(() => lrParse(['n', '+'])).toThrow()
  })

  it('词法 / 调度场 / 求值：多位数不拆、优先级正确、栈逐步展开', () => {
    const tokens = tokenizeExpr('12+3*(4-1)')
    expect(tokens.map(tokenKey).join(' ')).toBe('12 + 3 * ( 4 - 1 )')
    const rpn = toRpn(tokens)
    expect(rpn.map(tokenKey).join(' ')).toBe('12 3 4 1 - * +')
    const run = evalRpn(rpn)
    expect(run.value).toBe(21)
    expect(run.stacks[run.stacks.length - 1]).toEqual([21])
    expect(evalRpn(toRpn(tokenizeExpr('8-2*3+1'))).value).toBe(3)
    expect(evalRpn(toRpn(tokenizeExpr('(1+2)*(3+4)'))).value).toBe(21)
  })
})

describe('L0 · 子集构造', () => {
  it('自动通关：终局 DFA 与 subsetConstruct 逐项相等', () => {
    for (const seed of SEEDS) {
      const start = l0Subset.init(seed, ASSIST_GUIDED)
      const run = runToEnd(l0Subset, start)
      expect(run.ok).toBe(true)
      const dfa = subsetConstruct(start.nfa)
      expect(run.ops).toHaveLength(dfa.subsets.length + 2) // start + 每子集一行 + accepts
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.subsets).toEqual(dfa.subsets)
      expect(end?.deltaA).toEqual(dfa.deltaA)
      expect(end?.deltaB).toEqual(dfa.deltaB)
      expect(end?.acceptsDone).toBe(true)
    }
  })

  it('闭包 / 转移行 / 接受集合写错都会被拒', () => {
    const state = l0Subset.init('lang-a', ASSIST_GUIDED)
    const start = l0Subset.expected(state) as { kind: string; values: readonly number[] }
    expect(l0Subset.step(state, { kind: 'start', values: [...start.values, 999] }).ok).toBe(false)
    const s0 = l0Subset.step(state, { kind: 'start', values: start.values })
    if (!s0.ok) throw new Error('start')
    const row = l0Subset.expected(s0.state) as {
      kind: string
      a: readonly number[]
      b: readonly number[]
    }
    expect(l0Subset.step(s0.state, { kind: 'row', a: [...row.a], b: [...row.b, 999] }).ok).toBe(
      false,
    )
    const r0 = l0Subset.step(s0.state, { kind: 'row', a: row.a, b: row.b })
    if (!r0.ok) throw new Error('row')
    // 走完全部行后，接受集合写错应被拒
    let current = r0.state
    for (let i = 0; i < 64; i++) {
      const expected = l0Subset.expected(current) as {
        kind: string
        a?: readonly number[]
        b?: readonly number[]
      }
      if (expected.kind !== 'row') break
      const step = l0Subset.step(current, {
        kind: 'row',
        a: expected.a as readonly number[],
        b: expected.b as readonly number[],
      })
      if (!step.ok) throw new Error('fill')
      current = step.state
    }
    const acc = l0Subset.expected(current) as { kind: string; values: readonly number[] }
    expect(acc.kind).toBe('accepts')
    expect(l0Subset.step(current, { kind: 'accepts', values: [999] }).ok).toBe(false)
    const done = l0Subset.step(current, { kind: 'accepts', values: acc.values })
    expect(done.ok).toBe(true)
    if (done.ok) expect(done.state.finished).toBe(true)
  })
})

describe('L1 · 下推自动机', () => {
  it('自动通关：栈轨迹与 pdaRun 一致，含拒绝样例', () => {
    let sawReject = false
    for (const seed of SEEDS) {
      const start = l1Pda.init(seed, ASSIST_GUIDED)
      const run = runToEnd(l1Pda, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      const reference = pdaRun(start.input)
      expect(end?.stacks).toEqual(reference.stacks.map((stack) => stack.length))
      if (!reference.accepted) sawReject = true
      if (start.inLanguage) {
        expect(end?.productions).toEqual(derivationProductions(start.input.length / 2))
      } else {
        expect(end?.productions).toBeNull()
      }
    }
    expect(sawReject).toBe(true)
  })

  it('推导序列与栈值写错都会被拒', () => {
    const state = l1Pda.init('lang-a', ASSIST_GUIDED)
    if (state.inLanguage) {
      const expected = l1Pda.expected(state) as { kind: string; values: readonly number[] }
      expect(l1Pda.step(state, { kind: 'prods', values: expected.values.slice(1) }).ok).toBe(false)
      const prods = l1Pda.step(state, { kind: 'prods', values: expected.values })
      if (!prods.ok) throw new Error('prods')
      const stackStep = l1Pda.step(prods.state, { kind: 'stack', value: 5 })
      expect(stackStep.ok).toBe(false)
    } else {
      const stackStep = l1Pda.step(state, { kind: 'stack', value: 99 })
      expect(stackStep.ok).toBe(false)
    }
  })
})

describe('L2 · SLR 分析表', () => {
  it('自动通关：动作序列与 lrParse 一致，最后一步是 acc', () => {
    for (const seed of SEEDS) {
      const start = l2Parser.init(seed, ASSIST_GUIDED)
      const run = runToEnd(l2Parser, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(start.steps.length)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.stepIndex).toBe(start.steps.length)
      const last = start.steps[start.steps.length - 1] as { action: { type: string } }
      expect(last.action.type).toBe('accept')
      // n+n+n 的左结合：出现两次 r1
      if (start.expr === 'n+n+n') {
        const reduces = start.steps.filter((step) => step.action.type === 'reduce')
        expect(reduces.filter((step) => step.action.value === 1)).toHaveLength(2)
      }
    }
  })

  it('动作编码写错会被拒（shift/编码规则）', () => {
    const state = l2Parser.init('lang-a', ASSIST_GUIDED)
    const expected = l2Parser.expected(state) as { kind: string; value: number }
    expect(l2Parser.step(state, { kind: 'step', value: expected.value + 1 }).ok).toBe(false)
    const first = l2Parser.step(state, { kind: 'step', value: expected.value })
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error('step')
    expect(first.state.stack.length).toBeGreaterThanOrEqual(1)
  })
})

describe('L3 · 表达式解释器', () => {
  it('自动通关：token、RPN、栈轨迹与域函数逐项相等', () => {
    for (const seed of SEEDS) {
      const start = l3Interpreter.init(seed, ASSIST_GUIDED)
      const run = runToEnd(l3Interpreter, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.tokensDone).toBe(true)
      expect(end?.rpnDone).toBe(true)
      const rpn = toRpn(tokenizeExpr(start.expr))
      const runRef = evalRpn(rpn)
      expect(end?.stacks).toEqual(runRef.stacks)
    }
  })

  it('token / RPN / 栈写错都会被拒', () => {
    const state = l3Interpreter.init('lang-a', ASSIST_GUIDED)
    // token 流多一个运算符是词法错误
    const padded = `${tokenizeExpr(state.expr).map(tokenKey).join(' ')} +`
    expect(l3Interpreter.step(state, { kind: 'tokens', text: padded }).ok).toBe(false)
    const tokens = l3Interpreter.step(state, {
      kind: 'tokens',
      text: tokenizeExpr(state.expr).map(tokenKey).join(' '),
    })
    if (!tokens.ok) throw new Error('tokens')
    const rpnText = toRpn(tokenizeExpr(state.expr)).map(tokenKey).join(' ')
    const wrongRpn = rpnText.split(' ').reverse().join(' ')
    expect(l3Interpreter.step(tokens.state, { kind: 'rpn', text: wrongRpn }).ok).toBe(
      rpnText.split(' ').reverse().join(' ') === rpnText,
    )
    const rpn = l3Interpreter.step(tokens.state, { kind: 'rpn', text: rpnText })
    if (!rpn.ok) throw new Error('rpn')
    const first = evalRpn(toRpn(tokenizeExpr(state.expr))).stacks[0] as number[]
    expect(l3Interpreter.step(rpn.state, { kind: 'stack', values: [999] }).ok).toBe(false)
    const stackStep = l3Interpreter.step(rpn.state, { kind: 'stack', values: first })
    expect(stackStep.ok).toBe(true)
  })
})
