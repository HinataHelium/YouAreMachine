import { describe, expect, it } from 'vitest'
import { A3_BLOCKS, type A3State, a3Lookup, referenceOutputs } from '../src/chapters/a3-lookup'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { subBytes } from '../src/domains/aes/cipher'
import { SBOX } from '../src/domains/aes/sbox'

const SEED = 'drill'

function fresh(): A3State {
  return a3Lookup.init(SEED, ASSIST_GUIDED)
}

describe('A3 · SubBytes 查表执行器', () => {
  it('seed 决定两个 16 字节输入块', () => {
    expect(a3Lookup.init(SEED, ASSIST_GUIDED)).toEqual(fresh())
    expect(fresh().blocks).toHaveLength(A3_BLOCKS)
    expect(fresh().blocks[0]).toHaveLength(16)
    expect(a3Lookup.init('other', ASSIST_GUIDED).blocks).not.toEqual(fresh().blocks)
  })

  it('自动通关，64 步（32 字节 × 地址译码 + 写数据）', () => {
    const run = runToEnd(a3Lookup, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(32 * 2)
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    expect(final.finished).toBe(true)
    expect(final.mistakes).toBe(0)
    expect(final.delegated).toBe(0)
  })

  it('终局输出逐字节等于 subBytes(输入块)', () => {
    const run = runToEnd(a3Lookup, fresh())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    const expected = referenceOutputs(final)
    expect(final.outputs.map((row) => [...row])).toEqual(expected)
    for (let block = 0; block < A3_BLOCKS; block++) {
      expect(expected[block]).toEqual(
        Array.from(subBytes(Uint8Array.from(final.blocks[block] as readonly number[]))),
      )
    }
  })

  it('多个 seed 终局都对得上 subBytes', () => {
    for (const seed of ['p', 'q', 'r']) {
      const run = runToEnd(a3Lookup, a3Lookup.init(seed, ASSIST_GUIDED))
      const final = run.states.at(-1)
      if (!final) throw new Error('没有终态')
      expect(final.outputs.map((row) => [...row])).toEqual(referenceOutputs(final))
    }
  })

  it('地址译码错被拒绝，游标不前进', () => {
    const state = fresh()
    const input = state.blocks[0]?.[0] as number
    const wrongRow = (input >> 4) ^ 1
    const bad = a3Lookup.step(state, { kind: 'address', row: wrongRow, col: input & 0x0f })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.kind).toBe('wrong-target')
      expect(bad.state.cursor).toBe(0)
      expect(bad.state.mistakes).toBe(1)
    }
  })

  it('读出的数据写错被拒绝', () => {
    const state = fresh()
    const input = state.blocks[0]?.[0] as number
    const addressed = a3Lookup.step(state, {
      kind: 'address',
      row: input >> 4,
      col: input & 0x0f,
    })
    if (!addressed.ok) throw new Error(addressed.misstep.message)
    const bad = a3Lookup.step(addressed.state, {
      kind: 'write',
      value: ((SBOX[input] as number) + 1) & 0xff,
    })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep.kind).toBe('wrong-value')
  })

  it('授权代做剩余被记账，终局仍等于 subBytes', () => {
    const state = fresh()
    const result = a3Lookup.step(state, { kind: 'delegateRest' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.auto).toBe(true)
    expect(result.state.finished).toBe(true)
    expect(result.state.outputs.map((row) => [...row])).toEqual(referenceOutputs(state))
    expect(result.state.delegated).toBeGreaterThan(0)
    expect(a3Lookup.step(result.state, { kind: 'address', row: 0, col: 0 }).ok).toBe(false)
  })
})
