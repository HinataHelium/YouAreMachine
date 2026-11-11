import { describe, expect, it } from 'vitest'
import {
  A4_HANDS_ON,
  A4_TOTAL_WORDS,
  type A4State,
  a4KeySchedule,
  expectedWordAt,
  preview,
  rconFor,
  rotWord,
} from '../src/chapters/a4-key-schedule'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { expandKey } from '../src/domains/aes/keyexp'

const SEED = 'schedule'

function fresh(): A4State {
  return a4KeySchedule.init(SEED, ASSIST_GUIDED)
}

function chunkSchedule(key: readonly number[]): number[][] {
  const schedule = expandKey(Uint8Array.from(key))
  return Array.from({ length: A4_TOTAL_WORDS }, (_, index) =>
    Array.from(schedule.slice(index * 4, index * 4 + 4)),
  )
}

describe('A4 · 密钥扩展', () => {
  it('seed 决定密钥，四个种子字就是密钥本身', () => {
    const state = fresh()
    expect(a4KeySchedule.init(SEED, ASSIST_GUIDED)).toEqual(state)
    expect(state.key).toHaveLength(16)
    expect(state.words).toHaveLength(4)
    expect(state.words.flat()).toEqual(state.key)
  })

  it('起点停在 w4 的 RotWord 阶段', () => {
    const state = fresh()
    expect(state.stage).toBe('rotate')
    expect(preview(state).index).toBe(4)
  })

  it('Rcon 是 GF(2⁸) 里 2 的幂', () => {
    expect(rconFor(4)).toBe(0x01)
    expect(rconFor(8)).toBe(0x02)
    expect(rconFor(12)).toBe(0x04)
    expect(rconFor(36)).toBe(0x1b)
    expect(rconFor(40)).toBe(0x36)
  })

  it('RotWord 是字节循环左移', () => {
    expect(rotWord([0x2b, 0x7e, 0x15, 0x16])).toEqual([0x7e, 0x15, 0x16, 0x2b])
  })

  it('自动通关，共 15 步', () => {
    const run = runToEnd(a4KeySchedule, fresh())
    expect(run.ok).toBe(true)
    // w4 四步 + w5–w7 三步 + w8 四步 + w9–w11 三步 + 展开一步
    expect(run.ops).toHaveLength(15)
    expect(run.states.at(-1)?.stage).toBe('done')
  })

  it('补齐后的 44 个字与参考实现 expandKey 完全一致', () => {
    const run = runToEnd(a4KeySchedule, fresh())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')

    expect(final.words).toHaveLength(A4_TOTAL_WORDS)
    expect(final.words).toEqual(chunkSchedule(final.key))
  })

  it('无论 seed 怎么变，补齐结果都和参考实现一致', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const run = runToEnd(a4KeySchedule, a4KeySchedule.init(seed, ASSIST_GUIDED))
      const final = run.states.at(-1)
      if (!final) throw new Error('没有终态')
      expect(final.words).toEqual(chunkSchedule(final.key))
    }
  })

  it('亲手做完 w11 就停在展开阶段，不替你算完', () => {
    let state = fresh()
    while (state.stage !== 'finish' && state.stage !== 'done') {
      const next = a4KeySchedule.expected(state)
      if (!next) break
      const result = a4KeySchedule.step(state, next)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    expect(state.stage).toBe('finish')
    expect(state.words).toHaveLength(A4_HANDS_ON)
  })

  it('SubWord 填错被拒绝，阶段不前进', () => {
    let state = fresh()
    const next = a4KeySchedule.expected(state)
    if (!next) throw new Error('没有下一步')
    const result = a4KeySchedule.step(state, next)
    if (!result.ok) throw new Error(result.misstep.message)
    state = result.state
    expect(state.stage).toBe('substitute')

    const bad = a4KeySchedule.step(state, {
      kind: 'substitute',
      values: [0, 0, 0, 0],
    })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.kind).toBe('wrong-value')
      expect(bad.state.stage).toBe('substitute')
      expect(bad.state.mistakes).toBe(1)
    }
  })

  it('阶段不对时拒绝操作', () => {
    const state = fresh()
    const bad = a4KeySchedule.step(state, { kind: 'combine', values: [1, 2, 3, 4] })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep.kind).toBe('illegal')
  })

  it('每个字的期望值与参考实现一致', () => {
    const state = fresh()
    const expected = chunkSchedule(state.key)
    let words = state.words
    for (let index = 4; index < A4_HANDS_ON; index++) {
      expect(expectedWordAt(words, index)).toEqual(expected[index])
      words = [...words, expected[index] as number[]]
    }
  })
})
