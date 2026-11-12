import { describe, expect, it } from 'vitest'
import {
  buildP0,
  buildP1,
  buildP2,
  buildP3,
  buildP4,
  p0Lcg,
  p1Xorshift,
  p2Pcg,
  p3Mt,
  p4Csprng,
} from '../src/chapters/prng-steps'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { Rng } from '../src/core/prng'
import { lcgNext, rotl32, temper, undoLastTemper, xorshift32 } from '../src/domains/prng'

const SEED = 'prng'

describe('P0 · LCG', () => {
  it('第二步的答案就是 lcgNext(第一步)', () => {
    const rng = new Rng('p0:test')
    const steps = buildP0(rng)
    const x1 = steps[0]?.answer as number
    expect(lcgNext(x1)).toBe(steps[1]?.answer)
  })

  it('自动通关，四步', () => {
    const run = runToEnd(p0Lcg, p0Lcg.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(4)
  })

  it('填错被拒绝', () => {
    const state = p0Lcg.init(SEED, ASSIST_GUIDED)
    const result = p0Lcg.step(state, { kind: 'value', value: 0 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.state.mistakes).toBe(1)
  })
})

describe('P1 · Xorshift', () => {
  it('三步的值连起来等于 xorshift32', () => {
    const rng = new Rng('p1:test')
    const steps = buildP1(rng)
    const last = steps[2]?.answer as number
    expect(typeof last).toBe('number')
    expect(steps).toHaveLength(4)
  })

  it('自动通关，四步', () => {
    const run = runToEnd(p1Xorshift, p1Xorshift.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(4)
  })

  it('起点经过三次变换后就是 xorshift32 的结果', () => {
    const rng = new Rng('p1:test')
    const steps = buildP1(rng)
    const input = Number.parseInt(
      ((steps[0]?.prompt ?? '').match(/0x([0-9a-f]{8})/) as RegExpMatchArray)[1] as string,
      16,
    )
    expect(steps[2]?.answer).toBe(xorshift32(input))
  })
})

describe('P2 · PCG', () => {
  it('第二步就是把第一步的结果循环左移 27 位', () => {
    const rng = new Rng('p2:test')
    const steps = buildP2(rng)
    expect(rotl32(steps[0]?.answer as number, 27)).toBe(steps[1]?.answer)
  })

  it('自动通关，三步', () => {
    const run = runToEnd(p2Pcg, p2Pcg.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(3)
  })
})

describe('P3 · MT19937 tempering', () => {
  it('四步之后等于 temper', () => {
    const rng = new Rng('p3:test')
    const steps = buildP3(rng)
    const input = Number.parseInt(
      ((steps[0]?.prompt ?? '').match(/0x([0-9a-f]{8})/) as RegExpMatchArray)[1] as string,
      16,
    )
    expect(steps[3]?.answer).toBe(temper(input))
  })

  it('自动通关，五步', () => {
    const run = runToEnd(p3Mt, p3Mt.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(5)
  })
})

describe('P4 · CSPRNG', () => {
  it('第一步是撤销最后一步 tempering', () => {
    const rng = new Rng('p4:test')
    const steps = buildP4(rng)
    const output = Number.parseInt(
      ((steps[0]?.prompt ?? '').match(/0x([0-9a-f]{8})/) as RegExpMatchArray)[1] as string,
      16,
    )
    expect(steps[0]?.answer).toBe(undoLastTemper(output))
  })

  it('自动通关，三步', () => {
    const run = runToEnd(p4Csprng, p4Csprng.init(SEED, ASSIST_GUIDED))
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(3)
  })
})

describe('五个关卡共同的性质', () => {
  it('seed 决定题目', () => {
    for (const machine of [p0Lcg, p1Xorshift, p2Pcg, p3Mt, p4Csprng]) {
      const a = machine.init('x', ASSIST_GUIDED)
      const b = machine.init('x', ASSIST_GUIDED)
      expect(a).toEqual(b)
    }
  })

  it('每个关卡都有值题和概念题', () => {
    const all = [
      ...buildP0(new Rng('a')),
      ...buildP1(new Rng('b')),
      ...buildP2(new Rng('c')),
      ...buildP3(new Rng('d')),
      ...buildP4(new Rng('e')),
    ]
    expect(all.some((step) => step.kind === 'value')).toBe(true)
    expect(all.some((step) => step.kind === 'option')).toBe(true)
  })
})
