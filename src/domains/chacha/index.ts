/**
 * ChaCha20（RFC 8439）。
 *
 * 和 AES 完全相反的取舍：
 *   AES  用 256 字节的 S-box 表换速度
 *   ChaCha 只有 加、循环移位、异或 —— 一次查表都没有
 *
 * 没有查表，就没有"表项落在哪个缓存行"的差异，也就没有缓存时序攻击面。
 * 代价是慢一些（纯算术），换来的是常数时间实现几乎免费。
 *
 * 状态是 16 个 32-bit 字，按 4×4 排：
 *   c0  c1  c2  c3    常量 "expand 32-byte k"
 *   c4  c5  c6  c7    密钥字 0–3（小端）
 *   c8  c9  c10 c11   密钥字 4–7（小端）
 *   c12 c13 c14 c15   counter + nonce（小端）
 */

export const CHACHA_ROUNDS = 20
export const BLOCK_BYTES = 64

/** "expand 32-byte k" 的四个小端字 */
export const CONSTANTS: readonly number[] = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]

/** 32 位循环左移 */
export function rotl32(value: number, shift: number): number {
  const v = value >>> 0
  const s = shift & 31
  if (s === 0) return v
  return ((v << s) | (v >>> (32 - s))) >>> 0
}

/** 32 位无符号加法（会回绕，和 AES 的 GF 加法完全不同：这里真的进位） */
export function add32(a: number, b: number): number {
  return (a + b) >>> 0
}

/** 32 位无符号减法（ARX 的逆运算用） */
export function sub32(a: number, b: number): number {
  return (a - b) >>> 0
}

/** 32 位循环右移 */
export function rotr32(value: number, shift: number): number {
  return rotl32(value, 32 - (shift & 31))
}

/** Quarter Round：4 个加法、4 个异或、4 个旋转，作用在 4 个字上 */
export function quarterRound(words: number[], a: number, b: number, c: number, d: number): void {
  words[a] = add32(words[a] as number, words[b] as number)
  words[d] = rotl32((words[d] as number) ^ (words[a] as number), 16)
  words[c] = add32(words[c] as number, words[d] as number)
  words[b] = rotl32((words[b] as number) ^ (words[c] as number), 12)
  words[a] = add32(words[a] as number, words[b] as number)
  words[d] = rotl32((words[d] as number) ^ (words[a] as number), 8)
  words[c] = add32(words[c] as number, words[d] as number)
  words[b] = rotl32((words[b] as number) ^ (words[c] as number), 7)
}

/** 列轮的 4 组下标（按 4×4 矩阵的列排） */
export const COLUMN_GROUPS: readonly (readonly [number, number, number, number])[] = [
  [0, 4, 8, 12],
  [1, 5, 9, 13],
  [2, 6, 10, 14],
  [3, 7, 11, 15],
]

/** 列轮：4 个竖着的 Quarter Round */
export function columnRound(words: number[]): void {
  for (const [a, b, c, d] of COLUMN_GROUPS) quarterRound(words, a, b, c, d)
}

/** 对角轮的 4 组下标 —— 这才是"对角"的含义 */
export const DIAGONAL_GROUPS: readonly (readonly [number, number, number, number])[] = [
  [0, 5, 10, 15],
  [1, 6, 11, 12],
  [2, 7, 8, 13],
  [3, 4, 9, 14],
]

export function diagonalRound(words: number[]): void {
  for (const [a, b, c, d] of DIAGONAL_GROUPS) quarterRound(words, a, b, c, d)
}

/** 一个双轮 = 列轮 + 对角轮 */
export function doubleRound(words: number[]): void {
  columnRound(words)
  diagonalRound(words)
}

/** 小端：4 个字节拼成一个 32-bit 字 */
export function wordFromBytes(bytes: readonly number[], offset: number): number {
  return (
    ((bytes[offset] as number) |
      ((bytes[offset + 1] as number) << 8) |
      ((bytes[offset + 2] as number) << 16) |
      ((bytes[offset + 3] as number) << 24)) >>>
    0
  )
}

/** 小端：一个 32-bit 字拆成 4 个字节 */
export function wordsFromBytes(bytes: readonly number[], count: number): number[] {
  return Array.from({ length: count }, (_, index) => wordFromBytes(bytes, index * 4))
}

/** 装配初始状态：4 个常量 + 8 个密钥字 + counter + 3 个 nonce 字 */
export function initialState(
  key: readonly number[],
  counter: number,
  nonce: readonly number[],
): number[] {
  if (key.length !== 32) throw new Error('ChaCha20 的密钥必须是 32 字节')
  if (nonce.length !== 12) throw new Error('ChaCha20 的 nonce 必须是 12 字节')
  return [...CONSTANTS, ...wordsFromBytes(key, 8), counter >>> 0, ...wordsFromBytes(nonce, 3)]
}

export interface ChaChaLayers {
  readonly initial: number[]
  /** 20 轮之后、加回原状之前 */
  readonly afterRounds: number[]
  /** 加回原状之后的 16 个字（就是密钥流） */
  readonly block: number[]
}

/** 把三层都摊开，供"加回原状"那一关逐步验证 */
export function chachaRounds(
  key: readonly number[],
  counter: number,
  nonce: readonly number[],
): ChaChaLayers {
  const initial = initialState(key, counter, nonce)
  const words = [...initial]
  for (let round = 0; round < CHACHA_ROUNDS / 2; round++) doubleRound(words)
  const afterRounds = [...words]
  const block = words.map((word, index) => add32(word, initial[index] as number))
  return { initial, afterRounds, block }
}

/** 跑完 20 轮并加回初始状态，返回 16 个字 */
export function chachaBlock(
  key: readonly number[],
  counter: number,
  nonce: readonly number[],
): number[] {
  // 加回原状：不这么做的话整轮是可逆置换，输出能倒推输入
  return chachaRounds(key, counter, nonce).block
}

/** 把 16 个字按小端拆成 64 字节密钥流 */
export function keystreamBytes(words: readonly number[]): number[] {
  const out: number[] = []
  for (const word of words) {
    out.push(word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, (word >>> 24) & 0xff)
  }
  return out
}

/** 单次 QR 的逐步展开，供"你是机器"关卡逐步验证 */
export interface QuarterStep {
  readonly index: number
  /** 改的是哪一个入参：'a' | 'b' | 'c' | 'd' */
  readonly target: 'a' | 'b' | 'c' | 'd'
  readonly kind: 'add' | 'xor' | 'rotl'
  readonly amount: number
  readonly before: number
  readonly after: number
}

export function quarterSteps(
  a: number,
  b: number,
  c: number,
  d: number,
): { steps: QuarterStep[]; final: { a: number; b: number; c: number; d: number } } {
  const v = { a, b, c, d }
  const steps: QuarterStep[] = []

  const push = (
    target: 'a' | 'b' | 'c' | 'd',
    kind: 'add' | 'xor' | 'rotl',
    amount: number,
    before: number,
  ) => {
    steps.push({ index: steps.length, target, kind, amount, before, after: v[target] })
  }

  const add = (target: 'a' | 'b' | 'c' | 'd', other: 'a' | 'b' | 'c' | 'd') => {
    const before = v[target]
    v[target] = add32(before, v[other])
    push(target, 'add', 0, before)
  }

  const xor = (target: 'a' | 'b' | 'c' | 'd', other: 'a' | 'b' | 'c' | 'd') => {
    const before = v[target]
    v[target] = (before ^ v[other]) >>> 0
    push(target, 'xor', 0, before)
  }

  const rotl = (target: 'a' | 'b' | 'c' | 'd', amount: number) => {
    const before = v[target]
    v[target] = rotl32(before, amount)
    push(target, 'rotl', amount, before)
  }

  add('a', 'b')
  xor('d', 'a')
  rotl('d', 16)
  add('c', 'd')
  xor('b', 'c')
  rotl('b', 12)
  add('a', 'b')
  xor('d', 'a')
  rotl('d', 8)
  add('c', 'd')
  xor('b', 'c')
  rotl('b', 7)

  return { steps, final: { ...v } }
}
/**
 * Quarter Round 的逆：把 8 个微操作倒着做回去。
 * 加 ↔ 减、异或自逆、循环左移 ↔ 循环右移，所以 ARX 整体可逆。
 */
export function inverseQuarterRound(
  words: number[],
  a: number,
  b: number,
  c: number,
  d: number,
): void {
  words[b] = (rotr32(words[b] as number, 7) ^ (words[c] as number)) >>> 0
  words[c] = sub32(words[c] as number, words[d] as number)
  words[d] = (rotr32(words[d] as number, 8) ^ (words[a] as number)) >>> 0
  words[a] = sub32(words[a] as number, words[b] as number)
  words[b] = (rotr32(words[b] as number, 12) ^ (words[c] as number)) >>> 0
  words[c] = sub32(words[c] as number, words[d] as number)
  words[d] = (rotr32(words[d] as number, 16) ^ (words[a] as number)) >>> 0
  words[a] = sub32(words[a] as number, words[b] as number)
}

/** 双轮的逆：对角轮逆序 + 列轮逆序 */
export function inverseDoubleRound(words: number[]): void {
  for (let i = DIAGONAL_GROUPS.length - 1; i >= 0; i--) {
    const [a, b, c, d] = DIAGONAL_GROUPS[i] as readonly [number, number, number, number]
    inverseQuarterRound(words, a, b, c, d)
  }
  for (let i = COLUMN_GROUPS.length - 1; i >= 0; i--) {
    const [a, b, c, d] = COLUMN_GROUPS[i] as readonly [number, number, number, number]
    inverseQuarterRound(words, a, b, c, d)
  }
}

/** 20 轮（10 个双轮）的逆，不碰最后的 feedforward 加法 */
export function inverseChachaRounds(afterRounds: readonly number[]): number[] {
  const words = [...afterRounds]
  for (let round = 0; round < CHACHA_ROUNDS / 2; round++) inverseDoubleRound(words)
  return words
}

/** S-box 查表落在哪条 64 字节缓存行 */
export function sboxCacheLine(index: number): number {
  return (index >> 6) & 3
}

export function hex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0')
}
