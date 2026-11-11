import { describe, expect, it } from 'vitest'
import { type A5State, a5Round, mixColumnBreakdown, phaseLength } from '../src/chapters/a5-round'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { encryptTraced, mixColumns, type RoundTrace } from '../src/domains/aes'

const SEED = 'one-round'

function fresh(): A5State {
  return a5Round.init(SEED, ASSIST_GUIDED)
}

describe('A5 · 一轮', () => {
  it('seed 决定题目', () => {
    expect(a5Round.init(SEED, ASSIST_GUIDED)).toEqual(a5Round.init(SEED, ASSIST_GUIDED))
    expect(a5Round.init(SEED, ASSIST_GUIDED).key).not.toEqual(
      a5Round.init('other', ASSIST_GUIDED).key,
    )
  })

  it('起点是轮密钥加 0 之后的状态', () => {
    const state = fresh()
    expect(state.phase).toBe('sub')
    expect(state.state).toEqual(state.initial)
    for (let i = 0; i < 16; i++) {
      expect(state.initial[i]).toBe((state.plaintext[i] as number) ^ (state.roundKey0[i] as number))
    }
  })

  it('自动跑完整一轮，共 40 步', () => {
    const run = runToEnd(a5Round, fresh())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(16 + 4 + 4 + 16)
    const final = run.states.at(-1)
    expect(final?.phase).toBe('done')
  })

  it('最终状态与参考实现的第一轮结果完全一致', () => {
    const run = runToEnd(a5Round, fresh())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')

    const traced = encryptTraced(Uint8Array.from(final.plaintext), Uint8Array.from(final.key))
    const round1 = traced.rounds[0] as RoundTrace
    expect(final.state).toEqual(Array.from(round1.afterAddRoundKey))
  })

  it('阶段按 SubBytes → ShiftRows → MixColumns → AddRoundKey 推进', () => {
    let state = fresh()
    const seen: string[] = []
    for (let guard = 0; guard < 64; guard++) {
      if (state.phase === 'done') break
      if (seen.at(-1) !== state.phase) seen.push(state.phase)
      const op = a5Round.expected(state)
      if (!op) break
      const result = a5Round.step(state, op)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    expect(seen).toEqual(['sub', 'shift', 'mix', 'ark'])
    expect(state.phase).toBe('done')
  })

  it('SubBytes 填错值被拒绝，阶段与状态都不前进', () => {
    const state = fresh()
    const bad = a5Round.step(state, {
      kind: 'sub',
      cell: 0,
      value: ((state.phaseInput[0] as number) + 1) & 0xff,
    })
    expect(bad.ok).toBe(false)
    if (!bad.ok) {
      expect(bad.misstep.kind).toBe('wrong-value')
      expect(bad.state.phase).toBe('sub')
      expect(bad.state.state).toEqual(state.state)
      expect(bad.state.mistakes).toBe(1)
    }
  })

  it('SubBytes 填对值只改那一格', () => {
    const state = fresh()
    const result = a5Round.step(state, {
      kind: 'sub',
      cell: 5,
      value: a5Round.expected(state) ? sboxOf(state, 5) : 0,
    })
    if (!result.ok) throw new Error(result.misstep.message)
    for (let i = 0; i < 16; i++) {
      if (i === 5) expect(result.state.state[i]).toBe(sboxOf(state, 5))
      else expect(result.state.state[i]).toBe(state.state[i])
    }
    expect(result.state.flags.filter(Boolean)).toHaveLength(1)
  })

  it('ShiftRows 的偏移量必须是行号', () => {
    let state = fresh()
    while (state.phase === 'sub') {
      const op = a5Round.expected(state)
      if (!op) break
      const result = a5Round.step(state, op)
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    expect(state.phase).toBe('shift')

    const bad = a5Round.step(state, { kind: 'shift', row: 1, offset: 2 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep.kind).toBe('wrong-value')

    const good = a5Round.step(state, { kind: 'shift', row: 1, offset: 1 })
    expect(good.ok).toBe(true)
  })

  it('MixColumns 逐项展开与参考实现一致', () => {
    const state = fresh()
    const mixed = mixColumns(Uint8Array.from(state.phaseInput))
    for (let column = 0; column < 4; column++) {
      const input = [0, 1, 2, 3].map((row) => state.phaseInput[row + 4 * column] as number)
      const breakdown = mixColumnBreakdown(input)
      for (let row = 0; row < 4; row++) {
        expect(breakdown[row]?.result).toBe(mixed[row + 4 * column])
      }
    }
  })

  it('每阶段的目标数量正确', () => {
    expect(phaseLength('sub')).toBe(16)
    expect(phaseLength('shift')).toBe(4)
    expect(phaseLength('mix')).toBe(4)
    expect(phaseLength('ark')).toBe(16)
    expect(phaseLength('done')).toBe(0)
  })

  it('stage 之外的 op 被拒绝', () => {
    const state = fresh()
    const result = a5Round.step(state, { kind: 'mix', column: 0, values: [0, 0, 0, 0] })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.misstep.kind).toBe('illegal')
  })

  it('legal 在当前阶段只列出未完成的目标', () => {
    const state = fresh()
    expect(a5Round.legal(state)).toHaveLength(16)
    expect(a5Round.legal(state)[0]).toMatchObject({ kind: 'sub' })
  })
})

function sboxOf(state: A5State, cell: number): number {
  return a5Round.expected({ ...state, flags: state.flags.map((_, i) => i !== cell) })
    ? (
        a5Round.expected({ ...state, flags: state.flags.map((_, i) => i !== cell) }) as {
          value: number
        }
      ).value
    : 0
}
