import { describe, expect, it } from 'vitest'
import { A2_SAMPLES, type A2State, a2Sbox, answerOf } from '../src/chapters/a2-sbox'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { inv } from '../src/domains/aes/gf'
import { affine, SBOX } from '../src/domains/aes/sbox'

const SEED = 'derive'

function fresh(): A2State {
  return a2Sbox.init(SEED, ASSIST_GUIDED)
}

describe('A2 · 从零推导 S-box', () => {
  it('seed 决定样本，且四个样本互不重复', () => {
    expect(a2Sbox.init(SEED, ASSIST_GUIDED)).toEqual(a2Sbox.init(SEED, ASSIST_GUIDED))
    const inputs = fresh()
      .tasks.filter((task) => task.stage === 'inverse')
      .map((task) => task.input)
    expect(inputs).toHaveLength(A2_SAMPLES)
    expect(new Set(inputs).size).toBe(A2_SAMPLES)
  })

  it('每个样本都是一「求逆」+「仿射」两步', () => {
    const kinds = fresh().tasks.map((task) => task.stage)
    expect(kinds).toEqual([
      'inverse',
      'affine',
      'inverse',
      'affine',
      'inverse',
      'affine',
      'inverse',
      'affine',
    ])
  })

  it('求逆阶段的答案就是逆元，仿射阶段就是 S-box 输出', () => {
    for (const task of fresh().tasks) {
      if (task.stage === 'inverse') {
        expect(answerOf(task)).toBe(inv(task.input))
      } else {
        expect(answerOf(task)).toBe(SBOX[task.input])
      }
    }
  })

  it('玩家推到的东西与现算的 S-box 完全一致', () => {
    const run = runToEnd(a2Sbox, fresh())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')

    expect(final.derived).toHaveLength(A2_SAMPLES)
    for (const input of final.derived) {
      const rebuilt = affine(inv(input))
      expect(rebuilt).toBe(SBOX[input])
    }
  })

  it('自动通关，八步', () => {
    const run = runToEnd(a2Sbox, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(A2_SAMPLES * 2)
    expect(run.states.at(-1)?.index).toBe(A2_SAMPLES * 2)
  })

  it('填错被拒绝，进度不前进', () => {
    const state = fresh()
    const task = state.tasks[0]
    if (!task) throw new Error('没有任务')
    const wrong = (answerOf(task) + 1) & 0xff
    const result = a2Sbox.step(state, { kind: 'answer', value: wrong })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-value')
      expect(result.state.index).toBe(0)
      expect(result.state.mistakes).toBe(1)
    }
  })

  it('越界取值被拒绝', () => {
    const result = a2Sbox.step(fresh(), { kind: 'answer', value: 300 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.misstep.kind).toBe('illegal')
  })

  it('S-box 没有不动点，也没有反不动点', () => {
    for (let a = 0; a < 256; a++) {
      expect(SBOX[a]).not.toBe(a)
      expect(SBOX[a]).not.toBe(a ^ 0xff)
    }
  })

  it('仿射变换用的六路异或与 affine() 一致', () => {
    for (let b = 0; b < 256; b++) {
      const manual = (b ^ rotl(b, 1) ^ rotl(b, 2) ^ rotl(b, 3) ^ rotl(b, 4) ^ 0x63) & 0xff
      expect(manual).toBe(affine(b))
    }
  })
})

function rotl(value: number, shift: number): number {
  return ((value << shift) | (value >>> (8 - shift))) & 0xff
}
