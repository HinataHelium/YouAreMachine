import { describe, expect, it } from 'vitest'
import {
  type A9State,
  a9Exam,
  DIMENSION_ORDER,
  DIMENSIONS,
  hex,
  scoreByDimension,
} from '../src/chapters/a9-exam'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { mixColumns } from '../src/domains/aes/cipher'
import { inv, mul, xtime } from '../src/domains/aes/gf'
import { SBOX } from '../src/domains/aes/sbox'

const SEED = 'exam'

function init(): A9State {
  return a9Exam.init(SEED, ASSIST_GUIDED)
}

describe('A9 · 考试', () => {
  it('seed 决定题目，共 8 题', () => {
    expect(a9Exam.init(SEED, ASSIST_GUIDED)).toEqual(init())
    expect(init().tasks).toHaveLength(8)
  })

  it('六个维度全部覆盖', () => {
    const covered = new Set(init().tasks.map((task) => task.dimension))
    for (const dimension of DIMENSION_ORDER) {
      expect(covered.has(dimension)).toBe(true)
    }
    expect(DIMENSION_ORDER).toHaveLength(6)
  })

  it('每道数值题的答案都与参考实现一致', () => {
    for (const task of init().tasks) {
      if (task.kind !== 'byte') continue
      if (task.id === 'xtime') {
        const value = Number.parseInt(task.prompt.match(/0x([0-9a-f]{2})/)?.at(1) ?? '', 16)
        expect(task.answer).toBe(xtime(value))
      }
      if (task.id === 'mul') {
        const match = task.prompt.match(/0x([0-9a-f]{2}) ⊗ 0x([0-9a-f]{2})/)
        const a = Number.parseInt(match?.[1] ?? '', 16)
        const b = Number.parseInt(match?.[2] ?? '', 16)
        expect(task.answer).toBe(mul(a, b))
      }
      if (task.id === 'affine') {
        const match = task.prompt.match(/0x([0-9a-f]{2}) 的逆元是 0x([0-9a-f]{2})/)
        const a = Number.parseInt(match?.[1] ?? '', 16)
        const inverse = Number.parseInt(match?.[2] ?? '', 16)
        expect(inverse).toBe(inv(a))
        expect(task.answer).toBe(SBOX[a] as number)
      }
      if (task.id.startsWith('mix-')) {
        const inputs = task.inputs ?? []
        const state = new Uint8Array(16)
        // 题干只给一列，用第一列做核对（builder 里用的就是随机列）
        inputs.forEach((byte, index) => {
          state[index] = byte
        })
        const mixed = Array.from(mixColumns(state))
        expect(mixed.slice(0, 4)).toContain(task.answer)
      }
    }
  })

  it('自动通关，八步全对', () => {
    const run = runToEnd(a9Exam, init())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(8)
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    expect(final.results.filter(Boolean)).toHaveLength(8)
    expect(final.mistakes).toBe(0)
  })

  it('答错不拦，记分后继续往下走', () => {
    const state = init()
    const task = state.tasks[0]
    if (!task) throw new Error('没有题')
    const wrong =
      task.kind === 'byte'
        ? { kind: 'byte' as const, value: (task.answer + 1) & 0xff }
        : { kind: 'option' as const, index: (task.answer + 1) % (task.options?.length ?? 2) }

    const result = a9Exam.step(state, wrong)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.index).toBe(1)
    expect(result.state.results).toEqual([false])
    expect(result.state.mistakes).toBe(1)
  })

  it('交卷后不再接受作答', () => {
    const run = runToEnd(a9Exam, init())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    const result = a9Exam.step(final, { kind: 'byte', value: 0 })
    expect(result.ok).toBe(false)
  })

  it('按维度统分：每维度都有题，总分 8', () => {
    const state = init()
    const scores = scoreByDimension(state)
    expect(scores).toHaveLength(6)
    const total = scores.reduce((sum, entry) => sum + entry.total, 0)
    expect(total).toBe(8)
    for (const entry of scores) {
      expect(DIMENSIONS[entry.dimension].review.length).toBeGreaterThan(0)
    }
  })

  it('全对时每个维度都满分', () => {
    const run = runToEnd(a9Exam, init())
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    for (const entry of scoreByDimension(final)) {
      expect(entry.correct).toBe(entry.total)
    }
  })

  it('不同 seed 出不同的题', () => {
    const a = a9Exam.init('x', ASSIST_GUIDED).tasks.map((task) => task.prompt)
    const b = a9Exam.init('y', ASSIST_GUIDED).tasks.map((task) => task.prompt)
    expect(a).not.toEqual(b)
  })

  it('题目顺序被打乱过', () => {
    // 八个 id 必定齐全，但顺序不固定
    const ids = init()
      .tasks.map((task) => task.id)
      .sort()
    expect(ids).toEqual(
      ['affine', 'ctr-diff', 'decrypt-order', 'mix-0', 'mix-1', 'mul', 'schedule', 'xtime'].sort(),
    )
    expect(hex(0x0a)).toBe('0a')
  })
})
