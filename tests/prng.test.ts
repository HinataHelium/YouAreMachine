import { describe, expect, it } from 'vitest'
import {
  hex32,
  lcgLowBitSequence,
  lcgNext,
  lcgSequence,
  Mt19937,
  pcgOutput,
  pcgShift,
  rotl32,
  temper,
  temperSteps,
  undoLastTemper,
  xorshift32,
  xorshiftSteps,
} from '../src/domains/prng'

describe('LCG', () => {
  it('一步递推与手算一致', () => {
    expect(lcgNext(0)).toBe(1013904223)
    expect(hex32(lcgNext(0))).toBe(hex32(1013904223))
  })

  it('最低位每步翻转（a、c 都是奇数）', () => {
    const bits = lcgLowBitSequence(12345, 10)
    for (let index = 1; index < bits.length; index++) {
      expect(bits[index]).toBe(1 - (bits[index - 1] as number))
    }
  })

  it('序列本身不重复得太快', () => {
    const sequence = lcgSequence(42, 1000)
    expect(new Set(sequence).size).toBeGreaterThan(990)
  })
})

describe('Xorshift32', () => {
  it('三步移位异或', () => {
    const steps = xorshiftSteps(0x12345678)
    expect(steps).toHaveLength(3)
    expect(steps[0]?.label).toBe('x ^= x << 13')
    expect(steps[2]?.after).toBe(xorshift32(0x12345678))
  })

  it('不会把非零变成零', () => {
    for (let value = 1; value < 2000; value++) {
      expect(xorshift32(value)).not.toBe(0)
    }
  })

  it('周期上限就是状态空间', () => {
    // 一个 32 位状态，最多经历 2^32-1 个非零值
    let value = 1
    const seen = new Set<number>()
    for (let index = 0; index < 5000; index++) {
      value = xorshift32(value)
      expect(seen.has(value)).toBe(false)
      seen.add(value)
    }
  })
})

describe('PCG 输出函数', () => {
  it('先右移异或，再循环左移 27', () => {
    const state = 0x12345678
    const shifted = (state ^ (state >>> 18)) >>> 0
    expect(pcgShift(state)).toBe(shifted)
    expect(pcgOutput(state)).toBe(rotl32(shifted, 27))
  })

  it('输出函数是个双射：不同状态给不同输出', () => {
    const seen = new Set<number>()
    for (let state = 0; state < 2000; state++) {
      const out = pcgOutput(state)
      expect(seen.has(out)).toBe(false)
      seen.add(out)
    }
    expect(seen.size).toBe(2000)
  })
})

describe('MT19937', () => {
  it('种子 5489 的第一个输出是 3499211612（官方参考值）', () => {
    const mt = new Mt19937(5489)
    expect(mt.nextU32()).toBe(3499211612)
  })

  it('第二个、第三个输出也对得上', () => {
    const mt = new Mt19937(5489)
    const outputs = [mt.nextU32(), mt.nextU32(), mt.nextU32()]
    expect(outputs).toEqual([3499211612, 581869302, 3890346734])
  })

  it('越过 624 个之后会 twist，输出依然连续', () => {
    const mt = new Mt19937(1)
    const first = Array.from({ length: 700 }, () => mt.nextU32())
    expect(first).toHaveLength(700)
    expect(new Set(first).size).toBeGreaterThan(690)
  })

  it('tempering 四步，且最后一步自身可逆', () => {
    const steps = temperSteps(0x12345678)
    expect(steps).toHaveLength(4)
    expect(steps[3]?.after).toBe(temper(0x12345678))

    const last = steps[3] as { before: number; after: number }
    expect(undoLastTemper(last.after)).toBe(last.before)
  })
})
