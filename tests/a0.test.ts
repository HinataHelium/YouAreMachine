import { describe, expect, it } from 'vitest'
import { a0Bytes, targetCellFor } from '../src/chapters/a0-bytes'
import { ASSIST_GUIDED, firstDivergence, runToEnd } from '../src/core/machine'

describe('A0 · 成为字节', () => {
  it('seed 决定题目，同 seed 同题', () => {
    const a = a0Bytes.init('alpha', ASSIST_GUIDED)
    const b = a0Bytes.init('alpha', ASSIST_GUIDED)
    expect(a).toEqual(b)
    expect(a.bytes).toHaveLength(16)
    expect(a.cells.every((cell) => cell === null)).toBe(true)
  })

  it('不同 seed 给出不同字节', () => {
    expect(a0Bytes.init('alpha', ASSIST_GUIDED).bytes).not.toEqual(
      a0Bytes.init('beta', ASSIST_GUIDED).bytes,
    )
  })

  it('列主序映射：第 i 个字节 → r = i%4, c = i/4', () => {
    expect(targetCellFor(0)).toEqual({ row: 0, column: 0 })
    expect(targetCellFor(1)).toEqual({ row: 1, column: 0 })
    expect(targetCellFor(2)).toEqual({ row: 2, column: 0 })
    expect(targetCellFor(3)).toEqual({ row: 3, column: 0 })
    expect(targetCellFor(4)).toEqual({ row: 0, column: 1 })
    expect(targetCellFor(8)).toEqual({ row: 0, column: 2 })
    expect(targetCellFor(15)).toEqual({ row: 3, column: 3 })
  })

  it('expected 沿着列往下走，而不是沿着行走', () => {
    const state = a0Bytes.init('expected', ASSIST_GUIDED)
    const first = a0Bytes.expected(state)
    expect(first).toEqual({ kind: 'place', row: 0, column: 0 })

    const afterFirst = a0Bytes.step(state, first as { kind: 'place'; row: 0; column: 0 })
    if (!afterFirst.ok) throw new Error('第一步应该成功')
    expect(a0Bytes.expected(afterFirst.state)).toEqual({ kind: 'place', row: 1, column: 0 })
  })

  it('放错格子被拒绝，且已放置数量不前进', () => {
    const state = a0Bytes.init('wrong', ASSIST_GUIDED)
    const result = a0Bytes.step(state, { kind: 'place', row: 0, column: 1 })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-target')
      expect(result.misstep.divergenceAt).toBe(0)
      expect(result.state.placed).toBe(0)
      expect(result.state.mistakes).toBe(1)
    }
  })

  it('已占用的格子被拒绝', () => {
    let state = a0Bytes.init('occupied', ASSIST_GUIDED)
    const first = a0Bytes.expected(state)
    const result = a0Bytes.step(state, first as { kind: 'place'; row: 0; column: 0 })
    if (!result.ok) throw new Error('第一步应该成功')
    state = result.state

    const again = a0Bytes.step(state, { kind: 'place', row: 0, column: 0 })
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.misstep.kind).toBe('wrong-target')
  })

  it('legal 只列出空格，数量随进度减少', () => {
    let state = a0Bytes.init('legal', ASSIST_GUIDED)
    expect(a0Bytes.legal(state)).toHaveLength(16)
    for (let i = 0; i < 16; i++) {
      const op = a0Bytes.expected(state)
      const result = a0Bytes.step(state, op as { kind: 'place'; row: number; column: number })
      if (!result.ok) throw new Error(`第 ${i} 步应该成功`)
      state = result.state
      expect(a0Bytes.legal(state)).toHaveLength(15 - i)
    }
    expect(a0Bytes.status(state)).toBe('solved')
  })

  it('自动跑完整关，最终矩阵等于原字节序列按列主序排布', () => {
    const initial = a0Bytes.init('solve', ASSIST_GUIDED)
    const run = runToEnd(a0Bytes, initial)
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(16)

    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    for (let index = 0; index < 16; index++) {
      const { row, column } = targetCellFor(index)
      expect(final.cells[row + 4 * column]).toBe(initial.bytes[index])
    }
  })

  it('reference 与玩家轨迹可比对', () => {
    const initial = a0Bytes.init('ref', ASSIST_GUIDED)
    const reference = a0Bytes.reference(initial)
    expect(firstDivergence(reference, reference)).toBe(-1)
    expect(reference).toHaveLength(16)
  })

  it('通关后拒绝继续操作', () => {
    const initial = a0Bytes.init('done', ASSIST_GUIDED)
    const run = runToEnd(a0Bytes, initial)
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    const result = a0Bytes.step(final, { kind: 'place', row: 0, column: 0 })
    expect(result.ok).toBe(false)
  })
})
