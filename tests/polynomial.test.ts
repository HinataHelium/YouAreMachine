import { describe, expect, it } from 'vitest'
import { inv, mul, xtime } from '../src/domains/aes/gf'
import {
  degree,
  discreteLog,
  inverseViaLog,
  isPrimitive,
  MULTIPLICATIVE_ORDER,
  mulRounds,
  multiplicativeOrder,
  polyString,
  powerCycle,
} from '../src/domains/aes/polynomial'

describe('GF(2⁸) 的代数表示', () => {
  it('字节写成多项式', () => {
    expect(polyString(0x00)).toBe('0')
    expect(polyString(0x01)).toBe('1')
    expect(polyString(0x02)).toBe('x')
    expect(polyString(0x03)).toBe('x + 1')
    expect(polyString(0x57)).toBe('x^6 + x^4 + x^2 + x + 1')
    expect(polyString(0x80)).toBe('x^7')
  })

  it('次数', () => {
    expect(degree(0)).toBe(-1)
    expect(degree(1)).toBe(0)
    expect(degree(0x80)).toBe(7)
    expect(degree(0x11b)).toBe(8) // m(x) 是 8 次多项式
  })

  it('m(x) = x^8 + x^4 + x^3 + x + 1 的字节表示是 0x1b（低 8 位）', () => {
    expect(0x11b & 0xff).toBe(0x1b)
    expect(polyString(0x1b)).toBe('x^4 + x^3 + x + 1')
  })

  it('乘法群是 255 阶循环群，3 是生成元', () => {
    expect(MULTIPLICATIVE_ORDER).toBe(255)
    const cycle = powerCycle(0x03)
    expect(cycle).toHaveLength(255)
    expect(new Set(cycle).size).toBe(255)
    expect(cycle[0]).toBe(1)
    expect(isPrimitive(0x03)).toBe(true)
  })

  it('m(x) 不可约但不本原：x 的阶是 51，x+1 的阶才是 255', () => {
    expect(multiplicativeOrder(0x02)).toBe(51)
    expect(multiplicativeOrder(0x04)).toBe(51) // x² 的阶同样是 51
    expect(multiplicativeOrder(0x03)).toBe(255) // x+1 才是生成元
    expect(multiplicativeOrder(0x07)).toBe(85)
    expect(isPrimitive(0x02)).toBe(false)
    expect(isPrimitive(0x03)).toBe(true)
    expect(isPrimitive(0x00)).toBe(false)
  })

  it('x 的 51 次幂回到 1，只生成 51 个元素的子群', () => {
    const subgroup = new Set<number>()
    let value = 1
    for (let k = 0; k < 51; k++) {
      subgroup.add(value)
      value = mul(value, 0x02)
    }
    expect(subgroup.size).toBe(51)
    expect(value).toBe(1)
  })

  it('对数表覆盖全部非零元素', () => {
    const log = discreteLog(0x03)
    expect(log.size).toBe(255)
    for (let a = 1; a < 256; a++) expect(log.has(a)).toBe(true)
  })

  it('用对数表求逆与直接求逆一致', () => {
    for (let a = 1; a < 256; a++) {
      expect(inverseViaLog(a)).toBe(inv(a))
      expect(mul(a, inverseViaLog(a) as number)).toBe(1)
    }
    expect(inverseViaLog(0)).toBeNull()
  })

  it('八轮 shift-and-add 的末值等于 mul', () => {
    for (let a = 0; a < 256; a += 7) {
      for (let b = 0; b < 256; b += 11) {
        const rounds = mulRounds(a, b)
        expect(rounds).toHaveLength(8)
        expect(rounds[7]?.nextAccumulator).toBe(mul(a, b))
      }
    }
  })

  it('每一轮的被乘数都是上一轮的 xtime', () => {
    const rounds = mulRounds(0x57, 0x83)
    for (let i = 1; i < rounds.length; i++) {
      expect(rounds[i]?.multiplicand).toBe(xtime(rounds[i - 1]?.multiplicand as number))
    }
  })

  it('最后一轮开始前乘数只剩最低位', () => {
    const rounds = mulRounds(0x57, 0xff)
    expect(rounds[7]?.multiplier).toBe(1)
    expect((rounds[7]?.multiplier as number) >> 1).toBe(0)
  })
})
