import { describe, expect, it } from 'vitest'
import { parseHex, toHex } from '../src/core/hex'
import { Rng } from '../src/core/prng'
import {
  addRoundKey,
  decryptBlock,
  encryptBlock,
  encryptTraced,
  fromMatrix,
  index,
  invShiftRows,
  mixColumns,
  SBOX,
  shiftRows,
  subBytes,
  toMatrix,
} from '../src/domains/aes'
import { expandKey, paramsForKeyLength, rconSequence } from '../src/domains/aes/keyexp'

/** FIPS-197 Appendix C 的官方向量 —— 唯一真源 */
const VECTORS = [
  {
    name: 'AES-128 (FIPS-197 C.1)',
    key: '000102030405060708090a0b0c0d0e0f',
    plaintext: '00112233445566778899aabbccddeeff',
    ciphertext: '69c4e0d86a7b0430d8cdb78070b4c55a',
  },
  {
    name: 'AES-192 (FIPS-197 C.2)',
    key: '000102030405060708090a0b0c0d0e0f1011121314151617',
    plaintext: '00112233445566778899aabbccddeeff',
    ciphertext: 'dda97ca4864cdfe06eaf70a0ec0d7191',
  },
  {
    name: 'AES-256 (FIPS-197 C.3)',
    key: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
    plaintext: '00112233445566778899aabbccddeeff',
    ciphertext: '8ea2b7ca516745bfeafc49904b496089',
  },
] as const

describe('AES 官方测试向量', () => {
  for (const vector of VECTORS) {
    it(`${vector.name} 加密一致`, () => {
      const key = parseHex(vector.key)
      const plaintext = parseHex(vector.plaintext)
      expect(toHex(encryptBlock(plaintext, key))).toBe(vector.ciphertext)
    })

    it(`${vector.name} 解密一致`, () => {
      const key = parseHex(vector.key)
      const ciphertext = parseHex(vector.ciphertext)
      expect(toHex(decryptBlock(ciphertext, key))).toBe(vector.plaintext)
    })
  }

  it('FIPS-197 Appendix B 示例', () => {
    const key = parseHex('2b7e151628aed2a6abf7158809cf4f3c')
    const plaintext = parseHex('3243f6a8885a308d313198a2e0370734')
    expect(toHex(encryptBlock(plaintext, key))).toBe('3925841d02dc09fbdc118597196a0b32')
  })
})

describe('密钥扩展', () => {
  it('参数表正确', () => {
    expect(paramsForKeyLength(16)).toMatchObject({ nk: 4, nr: 10 })
    expect(paramsForKeyLength(24)).toMatchObject({ nk: 6, nr: 12 })
    expect(paramsForKeyLength(32)).toMatchObject({ nk: 8, nr: 14 })
    expect(() => paramsForKeyLength(20)).toThrow()
  })

  it('Rcon 是 GF 里的 2 的幂，不是整数乘 2', () => {
    expect(rconSequence(10)).toEqual([0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36])
  })

  it('FIPS-197 Appendix A.1 的展开结果', () => {
    const schedule = expandKey(parseHex('2b7e151628aed2a6abf7158809cf4f3c'))
    expect(toHex(schedule.subarray(0, 16))).toBe('2b7e151628aed2a6abf7158809cf4f3c')
    expect(toHex(schedule.subarray(16, 32))).toBe('a0fafe1788542cb123a339392a6c7605')
  })

  it('展开长度等于 (nr+1)*16', () => {
    for (const size of [16, 24, 32]) {
      const key = new Rng(`len-${size}`).bytes(size)
      const { nr } = paramsForKeyLength(size)
      expect(expandKey(key).length).toBe((nr + 1) * 16)
    }
  })
})

describe('轮函数', () => {
  it('ShiftRows 是行内循环左移 r 字节', () => {
    const state = new Uint8Array(16)
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) state[index(r, c)] = r * 4 + c
    const shifted = shiftRows(state)
    expect(toMatrix(shifted)).toEqual([
      [0, 1, 2, 3],
      [5, 6, 7, 4],
      [10, 11, 8, 9],
      [15, 12, 13, 14],
    ])
  })

  it('InvShiftRows 是 ShiftRows 的逆', () => {
    const state = new Rng('shift').bytes(16)
    expect(invShiftRows(shiftRows(state))).toEqual(state)
  })

  it('MixColumns 与 FIPS-197 §5.1.3 的示例一致', () => {
    const state = new Uint8Array(16)
    state[index(0, 0)] = 0xd4
    state[index(1, 0)] = 0xbf
    state[index(2, 0)] = 0x5d
    state[index(3, 0)] = 0x30
    const mixed = mixColumns(state)
    expect([mixed[0], mixed[1], mixed[2], mixed[3]]).toEqual([0x04, 0x66, 0x81, 0xe5])
  })

  it('SubBytes 就是逐字节查表，与位置无关', () => {
    const state = new Rng('sub').bytes(16)
    const out = subBytes(state)
    for (let i = 0; i < 16; i++) expect(out[i]).toBe(SBOX[state[i] as number])

    // 位置无关：同一个字节放在哪个格子，结果都一样
    const repeated = new Uint8Array(16).fill(state[0] as number)
    const repeatedOut = subBytes(repeated)
    for (let i = 0; i < 16; i++) expect(repeatedOut[i]).toBe(out[0])
  })

  it('AddRoundKey 是自逆操作', () => {
    const state = new Rng('ark-a').bytes(16)
    const key = new Rng('ark-b').bytes(16)
    expect(addRoundKey(addRoundKey(state, key), key)).toEqual(state)
  })

  it('fromMatrix / toMatrix 往返一致', () => {
    const state = new Rng('matrix').bytes(16)
    expect(fromMatrix(toMatrix(state))).toEqual(state)
  })
})

describe('trace 与回环', () => {
  it('trace 的密文与 encryptBlock 一致', () => {
    const key = parseHex(VECTORS[0].key)
    const plaintext = parseHex(VECTORS[0].plaintext)
    const traced = encryptTraced(plaintext, key)
    expect(toHex(traced.ciphertext)).toBe(VECTORS[0].ciphertext)
    expect(traced.rounds).toHaveLength(10)
    expect(traced.rounds.at(-1)?.afterMixColumns).toBeNull()
  })

  it('trace 的每一轮首尾相接', () => {
    const key = new Rng('trace').bytes(16)
    const traced = encryptTraced(new Rng('trace-pt').bytes(16), key)
    let previous = traced.afterInitialAddRoundKey
    for (const round of traced.rounds) {
      expect(round.input).toEqual(previous)
      expect(round.afterAddRoundKey).toEqual(
        addRoundKey(round.afterMixColumns ?? round.afterShiftRows, keyOf(traced, round.round)),
      )
      previous = round.afterAddRoundKey
    }
    expect(previous).toEqual(traced.ciphertext)
  })

  it('随机往返 1000 组（三种密钥长度）', () => {
    for (const size of [16, 24, 32]) {
      const rng = new Rng(`roundtrip-${size}`)
      for (let i = 0; i < 1000; i++) {
        const key = rng.bytes(size)
        const plaintext = rng.bytes(16)
        expect(decryptBlock(encryptBlock(plaintext, key), key)).toEqual(plaintext)
      }
    }
  })

  it('坏长度会抛错', () => {
    expect(() => encryptBlock(new Uint8Array(15), new Uint8Array(16))).toThrow()
    expect(() => encryptBlock(new Uint8Array(16), new Uint8Array(20))).toThrow()
  })
})

function keyOf(traced: ReturnType<typeof encryptTraced>, round: number): Uint8Array {
  return traced.keySchedule.slice(round * 16, round * 16 + 16)
}
