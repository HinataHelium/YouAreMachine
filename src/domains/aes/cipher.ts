/**
 * AES 轮函数与整体加解密（FIPS-197 §5）。
 *
 * 状态按列主序存放：s[r][c] = bytes[r + 4 * c]。
 * 这一点是本作第一个"成为字节"关卡要反复打的地方 —— 绝大多数实现错误都始于这里。
 *
 * 所有函数都是纯函数，返回新数组，便于作为 React 状态与 trace 快照。
 */

import { mul } from './gf'
import { expandKey, paramsForKeyLength, roundKeyAt } from './keyexp'
import { INV_SBOX, SBOX } from './sbox'

export const BLOCK_SIZE = 16

export type Block = Uint8Array

function assertBlock(state: Block, name = 'state'): void {
  if (state.length !== BLOCK_SIZE) {
    throw new Error(`${name} 必须是 ${BLOCK_SIZE} 字节，收到 ${state.length}`)
  }
}

/** 第 r 行第 c 列在扁平数组中的下标（列主序） */
export function index(r: number, c: number): number {
  return r + 4 * c
}

/** 转成便于阅读的 4×4 行优先矩阵：matrix[r][c] */
export function toMatrix(state: Block): number[][] {
  const matrix: number[][] = []
  for (let r = 0; r < 4; r++) {
    const row: number[] = []
    for (let c = 0; c < 4; c++) row.push(state[index(r, c)] as number)
    matrix.push(row)
  }
  return matrix
}

export function fromMatrix(matrix: readonly (readonly number[])[]): Block {
  const state = new Uint8Array(BLOCK_SIZE)
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) state[index(r, c)] = (matrix[r]?.[c] ?? 0) & 0xff
  }
  return state
}

export function subBytes(state: Block): Block {
  assertBlock(state)
  const out = new Uint8Array(BLOCK_SIZE)
  for (let i = 0; i < BLOCK_SIZE; i++) out[i] = SBOX[state[i] as number] as number
  return out
}

export function invSubBytes(state: Block): Block {
  assertBlock(state)
  const out = new Uint8Array(BLOCK_SIZE)
  for (let i = 0; i < BLOCK_SIZE; i++) out[i] = INV_SBOX[state[i] as number] as number
  return out
}

/** 第 r 行循环左移 r 字节 */
export function shiftRows(state: Block): Block {
  assertBlock(state)
  const out = new Uint8Array(BLOCK_SIZE)
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[index(r, c)] = state[index(r, (c + r) % 4)] as number
    }
  }
  return out
}

/** 第 r 行循环右移 r 字节 */
export function invShiftRows(state: Block): Block {
  assertBlock(state)
  const out = new Uint8Array(BLOCK_SIZE)
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[index(r, c)] = state[index(r, (c - r + 4) % 4)] as number
    }
  }
  return out
}

/**
 * 每列在 GF(2^8) 上乘矩阵：
 *   [02 03 01 01]
 *   [01 02 03 01]
 *   [01 01 02 03]
 *   [03 01 01 02]
 */
export function mixColumns(state: Block): Block {
  assertBlock(state)
  const out = new Uint8Array(BLOCK_SIZE)
  for (let c = 0; c < 4; c++) {
    const a0 = state[index(0, c)] as number
    const a1 = state[index(1, c)] as number
    const a2 = state[index(2, c)] as number
    const a3 = state[index(3, c)] as number
    out[index(0, c)] = mul(a0, 2) ^ mul(a1, 3) ^ a2 ^ a3
    out[index(1, c)] = a0 ^ mul(a1, 2) ^ mul(a2, 3) ^ a3
    out[index(2, c)] = a0 ^ a1 ^ mul(a2, 2) ^ mul(a3, 3)
    out[index(3, c)] = mul(a0, 3) ^ a1 ^ a2 ^ mul(a3, 2)
  }
  return out
}

/** 逆列混合：[0e 0b 0d 09; 09 0e 0b 0d; 0d 09 0e 0b; 0b 0d 09 0e] */
export function invMixColumns(state: Block): Block {
  assertBlock(state)
  const out = new Uint8Array(BLOCK_SIZE)
  for (let c = 0; c < 4; c++) {
    const a0 = state[index(0, c)] as number
    const a1 = state[index(1, c)] as number
    const a2 = state[index(2, c)] as number
    const a3 = state[index(3, c)] as number
    out[index(0, c)] = mul(a0, 0x0e) ^ mul(a1, 0x0b) ^ mul(a2, 0x0d) ^ mul(a3, 0x09)
    out[index(1, c)] = mul(a0, 0x09) ^ mul(a1, 0x0e) ^ mul(a2, 0x0b) ^ mul(a3, 0x0d)
    out[index(2, c)] = mul(a0, 0x0d) ^ mul(a1, 0x09) ^ mul(a2, 0x0e) ^ mul(a3, 0x0b)
    out[index(3, c)] = mul(a0, 0x0b) ^ mul(a1, 0x0d) ^ mul(a2, 0x09) ^ mul(a3, 0x0e)
  }
  return out
}

export function addRoundKey(state: Block, roundKey: Block): Block {
  assertBlock(state)
  assertBlock(roundKey, 'roundKey')
  const out = new Uint8Array(BLOCK_SIZE)
  for (let i = 0; i < BLOCK_SIZE; i++) {
    out[i] = (state[i] as number) ^ (roundKey[i] as number)
  }
  return out
}

export interface RoundTrace {
  readonly round: number
  readonly input: Block
  readonly afterSubBytes: Block
  readonly afterShiftRows: Block
  /** 末轮为 null —— 没有列混合 */
  readonly afterMixColumns: Block | null
  readonly afterAddRoundKey: Block
}

export interface TracedEncryption {
  readonly params: ReturnType<typeof paramsForKeyLength>
  readonly keySchedule: Uint8Array
  readonly afterInitialAddRoundKey: Block
  readonly rounds: readonly RoundTrace[]
  readonly ciphertext: Block
}

export function encryptBlock(block: Block, key: Uint8Array): Block {
  assertBlock(block, 'block')
  const { nr } = paramsForKeyLength(key.length)
  const keySchedule = expandKey(key)

  let state = addRoundKey(block, roundKeyAt(keySchedule, 0))
  for (let round = 1; round <= nr; round++) {
    state = subBytes(state)
    state = shiftRows(state)
    if (round !== nr) state = mixColumns(state)
    state = addRoundKey(state, roundKeyAt(keySchedule, round))
  }
  return state
}

export function decryptBlock(block: Block, key: Uint8Array): Block {
  assertBlock(block, 'block')
  const { nr } = paramsForKeyLength(key.length)
  const keySchedule = expandKey(key)

  let state = addRoundKey(block, roundKeyAt(keySchedule, nr))
  for (let round = nr - 1; round >= 1; round--) {
    state = invShiftRows(state)
    state = invSubBytes(state)
    state = addRoundKey(state, roundKeyAt(keySchedule, round))
    state = invMixColumns(state)
  }
  state = invShiftRows(state)
  state = invSubBytes(state)
  state = addRoundKey(state, roundKeyAt(keySchedule, 0))
  return state
}

/** 加密并保留每一轮每一步的中间状态 —— 这是"参考轨迹"的数据来源 */
export function encryptTraced(block: Block, key: Uint8Array): TracedEncryption {
  assertBlock(block, 'block')
  const params = paramsForKeyLength(key.length)
  const keySchedule = expandKey(key)
  const afterInitialAddRoundKey = addRoundKey(block, roundKeyAt(keySchedule, 0))

  const rounds: RoundTrace[] = []
  let state = afterInitialAddRoundKey

  for (let round = 1; round <= params.nr; round++) {
    const input = state
    const afterSubBytes = subBytes(input)
    const afterShiftRows = shiftRows(afterSubBytes)
    const afterMixColumns = round === params.nr ? null : mixColumns(afterShiftRows)
    const afterAddRoundKey = addRoundKey(
      afterMixColumns ?? afterShiftRows,
      roundKeyAt(keySchedule, round),
    )
    rounds.push({
      round,
      input,
      afterSubBytes,
      afterShiftRows,
      afterMixColumns,
      afterAddRoundKey,
    })
    state = afterAddRoundKey
  }

  return {
    params,
    keySchedule,
    afterInitialAddRoundKey,
    rounds,
    ciphertext: state,
  }
}
