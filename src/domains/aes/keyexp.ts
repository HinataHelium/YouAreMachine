/**
 * AES 密钥扩展（FIPS-197 §5.2）。
 *
 * 三种版本共用一套循环，差异只在 nk（密钥字数）与那条容易被漏掉的分支：
 *   nk > 6 时，i mod nk == 4 的那一个字还要额外做一次 SubWord（只对 AES-256 生效）。
 */

import { xtime } from './gf'
import { SBOX } from './sbox'

export interface AesParams {
  /** 密钥字数：4 / 6 / 8 */
  readonly nk: number
  /** 轮数：10 / 12 / 14 */
  readonly nr: number
  /** 状态列数，恒为 4 */
  readonly nb: number
}

export function paramsForKeyLength(byteLength: number): AesParams {
  switch (byteLength) {
    case 16:
      return { nk: 4, nr: 10, nb: 4 }
    case 24:
      return { nk: 6, nr: 12, nb: 4 }
    case 32:
      return { nk: 8, nr: 14, nb: 4 }
    default:
      throw new Error(`密钥长度必须是 16 / 24 / 32 字节，收到 ${byteLength}`)
  }
}

/** Rcon 序列：GF(2^8) 里的 2 的幂，不是整数乘 2 */
export function rconSequence(count: number): number[] {
  const out: number[] = []
  let value = 0x01
  for (let i = 0; i < count; i++) {
    out.push(value)
    value = xtime(value)
  }
  return out
}

/**
 * 展开密钥，返回完整的轮密钥序列（(nr + 1) × 16 字节）。
 * 第 r 轮的轮密钥在偏移 r * 16 处。
 */
export function expandKey(key: Uint8Array): Uint8Array {
  const { nk, nr } = paramsForKeyLength(key.length)
  const totalWords = 4 * (nr + 1)
  const words = new Uint8Array(totalWords * 4)
  words.set(key, 0)

  let rcon = 0x01
  const temp = new Uint8Array(4)

  for (let i = nk; i < totalWords; i++) {
    temp.set(words.subarray((i - 1) * 4, i * 4))

    if (i % nk === 0) {
      // RotWord：字节循环左移一位
      const head = temp[0] as number
      temp[0] = temp[1] as number
      temp[1] = temp[2] as number
      temp[2] = temp[3] as number
      temp[3] = head
      // SubWord：逐字节查 S-box
      for (let j = 0; j < 4; j++) temp[j] = SBOX[temp[j] as number] as number
      // Rcon：只异或到第一个字节
      temp[0] = (temp[0] as number) ^ rcon
      rcon = xtime(rcon)
    } else if (nk > 6 && i % nk === 4) {
      // 仅 AES-256
      for (let j = 0; j < 4; j++) temp[j] = SBOX[temp[j] as number] as number
    }

    for (let j = 0; j < 4; j++) {
      words[i * 4 + j] = (words[(i - nk) * 4 + j] as number) ^ (temp[j] as number)
    }
  }

  return words
}

/** 取第 round 轮的 16 字节轮密钥 */
export function roundKeyAt(keySchedule: Uint8Array, round: number): Uint8Array {
  const offset = round * 16
  if (offset + 16 > keySchedule.length) {
    throw new RangeError(`轮密钥越界：round=${round}`)
  }
  return keySchedule.slice(offset, offset + 16)
}

/** 依赖图：第 i 个字来自哪两个字（供 A4 关卡画连线） */
export function wordDependencies(
  nk: number,
  nr: number,
): Array<{ from: number; to: number; kind: 'g' | 'sub' | 'xor' }> {
  const totalWords = 4 * (nr + 1)
  const edges: Array<{ from: number; to: number; kind: 'g' | 'sub' | 'xor' }> = []
  for (let i = nk; i < totalWords; i++) {
    edges.push({
      from: i - 1,
      to: i,
      kind: i % nk === 0 ? 'g' : nk > 6 && i % nk === 4 ? 'sub' : 'xor',
    })
    edges.push({ from: i - nk, to: i, kind: 'xor' })
  }
  return edges
}
