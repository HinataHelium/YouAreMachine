import { describe, expect, it } from 'vitest'
import { A2_PROGRAM, type A2State, a2Sbox, rotl8 } from '../src/chapters/a2-sbox'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { inv } from '../src/domains/aes/gf'
import { affine, SBOX } from '../src/domains/aes/sbox'

const SEED = 'derive'

function fresh(): A2State {
  return a2Sbox.init(SEED, ASSIST_GUIDED)
}

describe('A2 · S-box 生成流水线', () => {
  it('程序确定：256 个输入 × 6 个微操作 = 1536 步', () => {
    expect(A2_PROGRAM).toHaveLength(256 * 6)
    expect(a2Sbox.init(SEED, ASSIST_GUIDED)).toEqual(fresh())
  })

  it('每 6 步生成一个 S-box 字节：求逆 + 四路左移异或 + 0x63', () => {
    for (let index = 0; index < 256; index++) {
      const b = inv(index)
      const ops = A2_PROGRAM.slice(index * 6, index * 6 + 6)
      expect(ops[0]?.expected).toBe(b)
      let acc = b
      for (let s = 1; s <= 4; s++) {
        acc ^= rotl8(b, s)
        expect(ops[s]?.expected).toBe(acc)
      }
      expect(ops[5]?.expected).toBe(acc ^ 0x63)
    }
  })

  it('自动通关，整张表逐字节等于参考实现 SBOX', () => {
    const run = runToEnd(a2Sbox, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(1536)
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    expect(final.table).toHaveLength(256)
    expect([...final.table]).toEqual([...SBOX])
    expect(final.mistakes).toBe(0)
    expect(final.delegated).toBe(0)
  })

  it('填错被拒绝，进度不前进', () => {
    const state = fresh()
    const expected = a2Sbox.expected(state)
    if (expected?.kind !== 'value') throw new Error('应该写值')
    const result = a2Sbox.step(state, { kind: 'value', value: (expected.value + 1) & 0xff })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-value')
      expect(result.state.pc).toBe(0)
      expect(result.state.mistakes).toBe(1)
    }
  })

  it('越界取值被拒绝', () => {
    const result = a2Sbox.step(fresh(), { kind: 'value', value: 300 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.misstep.kind).toBe('illegal')
  })

  it('授权代做被记账，终局整表仍等于 SBOX', () => {
    let state = fresh()
    for (let i = 0; i < 6; i++) {
      const result = a2Sbox.step(state, { kind: 'value', value: A2_PROGRAM[i]?.expected as number })
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    const delegated = a2Sbox.step(state, { kind: 'delegateRest' })
    expect(delegated.ok).toBe(true)
    if (!delegated.ok) return
    expect(delegated.auto).toBe(true)
    expect(delegated.state.delegated).toBe(1530)
    expect([...delegated.state.table]).toEqual([...SBOX])
    expect(a2Sbox.step(delegated.state, { kind: 'value', value: 0 }).ok).toBe(false)
  })

  it('S-box 没有不动点，也没有反不动点', () => {
    for (let a = 0; a < 256; a++) {
      expect(SBOX[a]).not.toBe(a)
      expect(SBOX[a]).not.toBe(a ^ 0xff)
    }
  })

  it('仿射变换用的六路异或与 affine() 一致', () => {
    for (let b = 0; b < 256; b++) {
      const manual = (b ^ rotl8(b, 1) ^ rotl8(b, 2) ^ rotl8(b, 3) ^ rotl8(b, 4) ^ 0x63) & 0xff
      expect(manual).toBe(affine(b))
    }
  })
})
