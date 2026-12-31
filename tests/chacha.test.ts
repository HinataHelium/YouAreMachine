import { describe, expect, it } from 'vitest'
import {
  add32,
  BLOCK_BYTES,
  COLUMN_GROUPS,
  CONSTANTS,
  chachaBlock,
  chachaRounds,
  DIAGONAL_GROUPS,
  doubleRound,
  hex32,
  initialState,
  inverseChachaRounds,
  inverseQuarterRound,
  keystreamBytes,
  quarterRound,
  quarterSteps,
  rotl32,
  rotr32,
  sboxCacheLine,
  sub32,
  wordFromBytes,
  wordsFromBytes,
} from '../src/domains/chacha'

/** RFC 8439 §2.3.2 的测试向量 */
const KEY = Array.from({ length: 32 }, (_, index) => index)
const NONCE = [0, 0, 0, 9, 0, 0, 0, 0x4a, 0, 0, 0, 0]
const COUNTER = 1
const EXPECTED_KEYSTREAM =
  '10f1e7e4d13b5915500fdd1fa32071c4c7d1f4c733c068030422aa9ac3d46c4ed2826446079faa09' +
  '14c2d705d98b02a2b5129cd1de164eb9cbd083e8a2503c4e'

describe('ChaCha20 域实现', () => {
  it('rotl32 是 32 位循环左移', () => {
    expect(hex32(rotl32(0x00000001, 1))).toBe('00000002')
    expect(hex32(rotl32(0x80000000, 1))).toBe('00000001')
    expect(hex32(rotl32(0x12345678, 16))).toBe('56781234')
    expect(hex32(rotl32(0x12345678, 8))).toBe('34567812')
    expect(hex32(rotl32(0x12345678, 32))).toBe('12345678')
  })

  it('add32 会回绕（这里真的进位，和 GF 加法相反）', () => {
    expect(hex32(add32(0xffffffff, 1))).toBe('00000000')
    expect(hex32(add32(0x7fffffff, 1))).toBe('80000000')
  })

  it('小端装配：4 个字节拼成一个字', () => {
    expect(hex32(wordFromBytes([0x00, 0x01, 0x02, 0x03], 0))).toBe('03020100')
    // "expa" 的小端就是这个常量
    expect(hex32(wordFromBytes([0x65, 0x78, 0x70, 0x61], 0))).toBe(hex32(CONSTANTS[0] as number))
    expect(wordsFromBytes(KEY, 8)).toHaveLength(8)
    expect(hex32(wordsFromBytes(KEY, 8)[0] as number)).toBe('03020100')
  })

  it('RFC 8439 §2.1.1 的 Quarter Round 向量', () => {
    const { final } = quarterSteps(0x11111111, 0x01020304, 0x9b8d6f43, 0x01234567)
    expect(hex32(final.a)).toBe('ea2a92f4')
    expect(hex32(final.b)).toBe('cb1cf8ce')
    expect(hex32(final.c)).toBe('4581472e')
    expect(hex32(final.d)).toBe('5881c4bb')
  })

  it('quarterSteps 与 quarterRound 结果一致，且共 12 步', () => {
    const { final, steps } = quarterSteps(0x11111111, 0x01020304, 0x9b8d6f43, 0x01234567)
    expect(steps).toHaveLength(12)

    const words = [0x11111111, 0x01020304, 0x9b8d6f43, 0x01234567]
    quarterRound(words, 0, 1, 2, 3)
    expect(hex32(words[0] as number)).toBe(hex32(final.a))
    expect(hex32(words[1] as number)).toBe(hex32(final.b))
    expect(hex32(words[2] as number)).toBe(hex32(final.c))
    expect(hex32(words[3] as number)).toBe(hex32(final.d))
  })

  it('对角轮的四组下标', () => {
    expect(DIAGONAL_GROUPS).toEqual([
      [0, 5, 10, 15],
      [1, 6, 11, 12],
      [2, 7, 8, 13],
      [3, 4, 9, 14],
    ])
  })

  it('初始状态：常量 + 密钥字 + counter + nonce', () => {
    const state = initialState(KEY, COUNTER, NONCE)
    expect(state).toHaveLength(16)
    expect(state.slice(0, 4)).toEqual([...CONSTANTS])
    expect(hex32(state[12] as number)).toBe('00000001')
    expect(hex32(state[13] as number)).toBe(hex32(wordsFromBytes(NONCE, 3)[0] as number))
  })

  it('RFC 8439 §2.3.2 的密钥流向量', () => {
    const block = chachaBlock(KEY, COUNTER, NONCE)
    const stream = keystreamBytes(block)
    expect(stream).toHaveLength(BLOCK_BYTES)
    expect(stream.map((byte) => byte.toString(16).padStart(2, '0')).join('')).toBe(
      EXPECTED_KEYSTREAM,
    )
  })

  it('双轮之后状态被彻底搅乱', () => {
    const words = initialState(KEY, 1, NONCE)
    const before = [...words]
    doubleRound(words)
    for (let index = 0; index < 16; index++) {
      expect(words[index]).not.toBe(before[index])
    }
  })

  it('坏长度会抛错', () => {
    expect(() => initialState(KEY.slice(0, 16), 1, NONCE)).toThrow()
    expect(() => initialState(KEY, 1, [0, 0, 0])).toThrow()
  })

  it('列轮的四组下标是 (0,4,8,12) 等真列，不是常量 slice(0,4)', () => {
    expect(COLUMN_GROUPS[0]).toEqual([0, 4, 8, 12])
    const initial = initialState(KEY, COUNTER, NONCE)
    expect(initial[0]).not.toBe(initial[4])
    expect([0, 4, 8, 12].map((i) => initial[i])).toEqual([
      CONSTANTS[0],
      wordsFromBytes(KEY, 8)[0],
      wordsFromBytes(KEY, 8)[4],
      COUNTER,
    ])
  })

  it('inverseQuarterRound 精确撤销 quarterRound（多组随机数）', () => {
    for (let seed = 1; seed < 30; seed++) {
      const words = [seed * 2654435761, seed * 97 + 13, seed * 40503, seed * 2246822519].map(
        (v) => v >>> 0,
      )
      const before = [...words]
      quarterRound(words, 0, 1, 2, 3)
      inverseQuarterRound(words, 0, 1, 2, 3)
      expect(words).toEqual(before)
    }
  })

  it('inverseChachaRounds 撤销 20 轮，回到 initialState', () => {
    const layers = chachaRounds(KEY, COUNTER, NONCE)
    expect(inverseChachaRounds(layers.afterRounds)).toEqual(layers.initial)
    // 但把 block 直接倒推回去，得不到 initial（feedforward 打破了可逆）
    expect(inverseChachaRounds(layers.block)).not.toEqual(layers.initial)
  })

  it('rotr32 与 rotl32 互逆，sub32 与 add32 互逆', () => {
    expect(rotr32(rotl32(0xdeadbeef, 7), 7)).toBe(0xdeadbeef)
    expect(sub32(add32(0xffffffff, 0x12345678), 0x12345678)).toBe(0xffffffff)
  })

  it('sboxCacheLine 是下标右移 6 位，落在 4 条 64 字节缓存行', () => {
    expect([0, 63, 64, 127, 128, 191, 192, 255].map(sboxCacheLine)).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3,
    ])
  })
})
