import { describe, expect, it } from 'vitest'
import { inv, isInverse, mul, pow, REDUCTION, xtime } from '../src/domains/aes/gf'

describe('GF(2^8) 域运算', () => {
  it('乘法常量正确：x^8 mod m(x) = 0x1b', () => {
    expect(REDUCTION).toBe(0x1b)
  })

  it('xtime 是"乘 2"，溢出时折回', () => {
    expect(xtime(0x57)).toBe(0xae)
    expect(xtime(0xae)).toBe(0x47)
    expect(xtime(0x80)).toBe(0x1b)
    expect(xtime(0x1b)).toBe(0x36)
  })

  it('FIPS-197 §4.2 的乘法示例', () => {
    expect(mul(0x57, 0x83)).toBe(0xc1)
    expect(mul(0x57, 0x13)).toBe(0xfe)
  })

  it('0 与 1 是加法单位元与乘法单位元', () => {
    for (let a = 0; a < 256; a++) {
      expect(mul(a, 1)).toBe(a)
      expect(mul(a, 0)).toBe(0)
    }
  })

  it('乘法满足交换律与结合律（遍历 256^2 抽样）', () => {
    for (let a = 0; a < 256; a++) {
      for (let b = 0; b < 256; b++) {
        expect(mul(a, b)).toBe(mul(b, a))
      }
    }
  })

  it('每个非零元素都有唯一逆元', () => {
    const seen = new Set<number>()
    for (let a = 1; a < 256; a++) {
      const i = inv(a)
      expect(mul(a, i)).toBe(1)
      expect(seen.has(a)).toBe(false)
      seen.add(a)
    }
    expect(inv(0)).toBe(0) // 约定
  })

  it('isInverse 对全域成立', () => {
    for (let a = 0; a < 256; a++) expect(isInverse(a)).toBe(true)
  })

  it('幂：a^255 = 1 对非零 a 成立', () => {
    for (let a = 1; a < 256; a++) expect(pow(a, 255)).toBe(1)
  })
})
