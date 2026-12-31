import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { c0Assemble, c0ExpectedWords } from '../src/chapters/lab/c0'
import { c1ExpectedColumn, c1Quarter } from '../src/chapters/lab/c1'
import { p0ExpectedSequence, p0Lcg } from '../src/chapters/lab/p0'
import { p1ExpectedValue, p1Xorshift } from '../src/chapters/lab/p1'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { quarterSteps } from '../src/domains/chacha'
import { lcgLowBitSequence, lcgSolve8 } from '../src/domains/prng'
import { C0Level, C1Level, P0Level, P1Level } from '../src/ui/LabLevels'

const SEEDS = ['chacha', 'seed-2', 'another']

describe('C0 · 32-bit 字装配台', () => {
  it('16 次小端装配后，逐字等于 initialState', () => {
    for (const seed of SEEDS) {
      const state = c0Assemble.init(seed, ASSIST_GUIDED)
      const run = runToEnd(c0Assemble, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(16)
      const final = run.states.at(-1)
      expect(final?.words).toEqual(c0ExpectedWords(state))
      expect(final?.delegated).toBe(0)
    }
  })

  it('字节序装反时被拒绝，并指出小端原因', () => {
    const state = c0Assemble.init('chacha', ASSIST_GUIDED)
    const expected = state.target[0] as number
    const bytes = state.bytesOf[0] as readonly number[]
    const reversed =
      ((bytes[3] as number) |
        ((bytes[2] as number) << 8) |
        ((bytes[1] as number) << 16) |
        ((bytes[0] as number) << 24)) >>>
      0
    expect(reversed).not.toBe(expected)
    const result = c0Assemble.step(state, { kind: 'pack', value: reversed })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.misstep.message).toContain('字节序装反')
  })

  it('授权代做后状态仍逐字相等，并记入 delegated', () => {
    const state = c0Assemble.init('chacha', ASSIST_GUIDED)
    const result = c0Assemble.step(state, { kind: 'trustRest' })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.state.words).toEqual(c0ExpectedWords(state))
      expect(result.state.delegated).toBe(16)
      expect(c0Assemble.status(result.state)).toBe('solved')
    }
  })
})

describe('C1 · Quarter Round 执行单元', () => {
  it('起点是真列 (0,4,8,12)，不是 c0–c3 常量', () => {
    const state = c1Quarter.init('chacha', ASSIST_GUIDED)
    expect(state.group).toEqual([0, 4, 8, 12])
    expect([...state.regs]).toEqual([0, 4, 8, 12].map((i) => state.initial[i] as number))
    expect(state.regs[0]).not.toBe(state.regs[1])
  })

  it('12 个微操作 + 3 组代做，终局逐字等于 columnRound(initial)', () => {
    for (const seed of SEEDS) {
      const state = c1Quarter.init(seed, ASSIST_GUIDED)
      const run = runToEnd(c1Quarter, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(13)
      const final = run.states.at(-1)
      expect(final?.words).toEqual(c1ExpectedColumn(state))
      expect(final?.delegatedGroups).toBe(3)
    }
  })

  it('每步写入的值都等于 quarterSteps 对应步的 after', () => {
    const state = c1Quarter.init('chacha', ASSIST_GUIDED)
    const steps = quarterSteps(state.regs[0], state.regs[1], state.regs[2], state.regs[3]).steps
    let cursor = state
    for (let i = 0; i < 12; i++) {
      const expected = steps[i] as { after: number; target: string }
      const result = c1Quarter.step(cursor, { kind: 'apply', value: expected.after })
      expect(result.ok).toBe(true)
      if (!result.ok) break
      cursor = result.state
      const regIndex = { a: 0, b: 1, c: 2, d: 3 }[expected.target] as number
      expect(cursor.regs[regIndex]).toBe(expected.after)
    }
  })

  it('填错一步被拒绝，步数不前进', () => {
    const state = c1Quarter.init('chacha', ASSIST_GUIDED)
    const result = c1Quarter.step(state, { kind: 'apply', value: 0 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.state.step).toBe(0)
  })
})

describe('P0 · 32 位 LCG 状态寄存器', () => {
  it('16 拍 + 暴力破解，终局与参考实现一致', () => {
    for (const seed of SEEDS) {
      const state = p0Lcg.init(seed, ASSIST_GUIDED)
      const run = runToEnd(p0Lcg, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(17)
      const final = run.states.at(-1)
      expect(final?.history).toEqual(p0ExpectedSequence(state))
      expect(final?.lowBits).toEqual(lcgLowBitSequence(state.x0, 16))
      expect(final?.toyParams).toEqual(lcgSolve8(state.toyOutputs))
    }
  })

  it('低位带严格 0/1 交替', () => {
    const state = p0Lcg.init('prng', ASSIST_GUIDED)
    const final = runToEnd(p0Lcg, state).states.at(-1)
    const bits = final?.lowBits ?? []
    for (let i = 1; i < bits.length; i++) expect(bits[i]).toBe(1 - (bits[i - 1] as number))
  })

  it('每一拍都要玩家自己算出下一拍的 x，机器只校验', () => {
    const state = p0Lcg.init('prng', ASSIST_GUIDED)
    const op = p0Lcg.expected(state)
    expect(op?.kind).toBe('clock')
    if (op?.kind !== 'clock') return
    const wrong = p0Lcg.step(state, { kind: 'clock', value: (op.value + 1) >>> 0 })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.clock).toBe(0)
      expect(wrong.state.mistakes).toBe(1)
      // 报错不直接给出答案
      expect(wrong.misstep.message).not.toContain(`0x${op.value.toString(16).padStart(8, '0')}`)
    }
  })
})

describe('P1 · 移位异或网络', () => {
  it('12 级正向 + 4 轮倒推，全部由玩家逐级写入，正向等于 xorshift32×4，逆向回到起点', () => {
    for (const seed of SEEDS) {
      const state = p1Xorshift.init(seed, ASSIST_GUIDED)
      const run = runToEnd(p1Xorshift, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(16)
      const final = run.states.at(-1)
      // 12 级走完时等于 xorshift32×4
      expect(run.states[12]?.x).toBe(p1ExpectedValue(state))
      expect(final?.inverted).toBe(state.x0)
      expect(final?.x).toBe(state.x0)
      expect(final?.invertStep).toBe(4)
      // 每一步都是玩家填进去的值，不是机器代按
      for (const op of run.ops) expect(typeof op.value).toBe('number')
    }
  })

  it('不能跳过正向直接做逆运算', () => {
    const state = p1Xorshift.init('prng', ASSIST_GUIDED)
    const result = p1Xorshift.step(state, { kind: 'invertStage', value: 0 })
    expect(result.ok).toBe(false)
  })

  it('级值填错被拒绝，状态停在原地', () => {
    const state = p1Xorshift.init('prng', ASSIST_GUIDED)
    const op = p1Xorshift.expected(state)
    expect(op?.kind).toBe('applyStage')
    if (op?.kind !== 'applyStage') return
    const wrong = p1Xorshift.step(state, { kind: 'applyStage', value: (op.value + 1) >>> 0 })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.stage).toBe(0)
      expect(wrong.state.cycles).toBe(0)
      expect(wrong.state.x).toBe(state.x)
    }
  })

  it('倒推填错被拒绝', () => {
    const start = p1Xorshift.init('prng', ASSIST_GUIDED)
    let state = start
    for (let i = 0; i < 12; i++) {
      const op = p1Xorshift.expected(state)
      if (op?.kind !== 'applyStage') throw new Error('expected applyStage')
      const step = p1Xorshift.step(state, op)
      if (!step.ok) throw new Error(step.misstep.message)
      state = step.state
    }
    const wrong = p1Xorshift.step(state, { kind: 'invertStage', value: state.x })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.state.invertStep).toBe(0)
  })
})

describe('垂直切片的渲染冒烟', () => {
  const plain = (html: string) => html.replace(/<!-- -->/g, '')
  it('四个关卡都能渲染', () => {
    const close = () => {}
    for (const [name, node] of [
      ['C0', <C0Level key="c0" onExit={close} />],
      ['C1', <C1Level key="c1" onExit={close} />],
      ['P0', <P0Level key="p0" onExit={close} />],
      ['P1', <P1Level key="p1" onExit={close} />],
    ] as const) {
      const html = plain(renderToString(node))
      expect(html).toContain('规则卡')
      expect(html).toContain(
        name === 'C0'
          ? '装配状态'
          : name === 'C1'
            ? 'Quarter Round'
            : name === 'P0'
              ? 'LCG'
              : 'Xorshift',
      )
    }
  })
})
