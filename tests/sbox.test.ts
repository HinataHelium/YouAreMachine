import { describe, expect, it } from 'vitest'
import {
  AFFINE_CONSTANT,
  affine,
  affineBits,
  INV_SBOX,
  invertTable,
  rotl8,
  SBOX,
} from '../src/domains/aes/sbox'

describe('S-box 推导', () => {
  it('仿射常量是 0x63', () => {
    expect(AFFINE_CONSTANT).toBe(0x63)
  })

  it('rotl8 是循环左移', () => {
    expect(rotl8(0x81, 1)).toBe(0x03)
    expect(rotl8(0xff, 3)).toBe(0xff)
    expect(rotl8(0x01, 7)).toBe(0x80)
  })

  it('按位展开与整体仿射变换一致', () => {
    for (let b = 0; b < 256; b++) {
      const bits = affineBits(b)
      let composed = 0
      for (let i = 0; i < 8; i++) composed |= (bits[i] as number) << i
      expect(composed).toBe(affine(b))
    }
  })

  it('S-box 的关键取值与 FIPS-197 Table 4 一致', () => {
    expect(SBOX[0x00]).toBe(0x63)
    expect(SBOX[0x01]).toBe(0x7c)
    expect(SBOX[0x10]).toBe(0xca)
    expect(SBOX[0x53]).toBe(0xed)
    expect(SBOX[0x9a]).toBe(0xb8)
    expect(SBOX[0xff]).toBe(0x16)
  })

  it('S-box 是一个置换（256 个值互不相同且覆盖 0..255）', () => {
    const seen = new Set<number>()
    for (let i = 0; i < 256; i++) seen.add(SBOX[i] as number)
    expect(seen.size).toBe(256)
    for (let v = 0; v < 256; v++) expect(seen.has(v)).toBe(true)
  })

  it('逆 S-box 是 S-box 的逆置换', () => {
    for (let i = 0; i < 256; i++) {
      expect(INV_SBOX[SBOX[i] as number]).toBe(i)
      expect(SBOX[INV_SBOX[i] as number]).toBe(i)
    }
  })

  it('S-box 非线性：不存在仿射等价（抽查不存在固定差分）', () => {
    // 对任意非零差分 d，S(x) ^ S(x^d) 都不恒为常数 —— 这是抵抗差分分析的最低要求
    for (let d = 1; d < 256; d++) {
      const first = (SBOX[0] as number) ^ (SBOX[d] as number)
      let constant = true
      for (let x = 0; x < 256; x++) {
        if (((SBOX[x] as number) ^ (SBOX[x ^ d] as number)) !== first) {
          constant = false
          break
        }
      }
      expect(constant).toBe(false)
    }
  })

  it('invertTable 可逆', () => {
    expect(invertTable(invertTable(SBOX))).toEqual(SBOX)
  })
})
