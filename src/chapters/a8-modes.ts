/**
 * A8 · 分组模式执行台
 *
 * 分组密码只会加密 16 字节。三种模式的差别全在 AES 外面：
 *   ECB  明文 ──────────────▶ [AES] ──▶ 密文
 *   CBC  明文 ⊕ 上一块密文 ──▶ [AES] ──▶ 密文
 *   CTR  明文 ⊕ 密钥流 ────────────────▶ 密文
 *
 * 玩家亲手做这一层"外面"的所有机械工作：
 *   1. 三种模式各手动接 3 个块（4 字节抽查）并补齐整图；
 *   2. 同一 nonce 双消息 CTR：逐字节算 C1 ⊕ C2，摊出 C1 ⊕ C2 = P1 ⊕ P2；
 *   3. 翻转明文第 0 块一个比特：逐块比对前后密文，摊出只有第 0 块变化。
 *
 * 没有问答题：结论由机器跑出来、由玩家逐项核对，记在状态账本里。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { encryptBlock } from '../domains/aes/cipher'

export const BLOCK_SIZE = 16
export const IMAGE_SIDE = 16
export const TOTAL_BLOCKS = (IMAGE_SIDE * IMAGE_SIDE) / BLOCK_SIZE

export type A8Mode = 'ecb' | 'cbc' | 'ctr'
export const MODES: readonly A8Mode[] = ['ecb', 'cbc', 'ctr']

export const MODE_TITLE: Record<A8Mode, string> = {
  ecb: 'ECB · 每块各干各的',
  cbc: 'CBC · 把上一块接进来',
  ctr: 'CTR · 把块密码当流密码用',
}

/** 手动接的块。0 与 1 在图上完全相同，5 落在圆里 */
export const MANUAL_BLOCKS: readonly number[] = [0, 1, 5]

/** 抽查前 4 个字节 */
export const SPOT_BYTES: readonly number[] = [0, 1, 2, 3]

export interface A8BlockStep {
  readonly kind: 'block'
  readonly mode: A8Mode
  readonly block: number
}
export interface A8RevealStep {
  readonly kind: 'reveal'
  readonly mode: A8Mode
}
export interface A8XorStep {
  readonly kind: 'xor'
  readonly index: number
}
export interface A8DiffStep {
  readonly kind: 'diff'
  readonly index: number
}
export type A8Step = A8BlockStep | A8RevealStep | A8XorStep | A8DiffStep

export const BYTE_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const

export function buildSchedule(): A8Step[] {
  const steps: A8Step[] = []
  for (const mode of MODES) {
    for (const block of MANUAL_BLOCKS) steps.push({ kind: 'block', mode, block })
    steps.push({ kind: 'reveal', mode })
  }
  for (const index of BYTE_SLOTS) steps.push({ kind: 'xor', index })
  for (const index of BYTE_SLOTS) steps.push({ kind: 'diff', index })
  return steps
}

export const A8_SCHEDULE: readonly A8Step[] = buildSchedule()

export interface A8State {
  readonly key: readonly number[]
  readonly image: readonly number[]
  readonly iv: readonly number[]
  readonly nonce: readonly number[]
  readonly index: number
  readonly mistakes: number
  readonly finished: boolean
  /** nonce 重用实验：同 nonce 下的第二条明文 */
  readonly otherImage: readonly number[]
  readonly c1: readonly number[]
  readonly c2: readonly number[]
  /** 玩家逐字节算出的 C1 ⊕ C2（第 0 块） */
  readonly xorResult: readonly number[]
  /** 翻转明文第 0 块最高位后的 CTR 密文 */
  readonly flippedCipher: readonly number[]
  /** 玩家逐块核对出的首个差异字节下标，-1 表示无差异 */
  readonly diffIndices: readonly number[]
}

export type A8Op =
  | { readonly kind: 'block'; readonly values: readonly number[] }
  | { readonly kind: 'reveal' }
  | { readonly kind: 'xor'; readonly value: number }
  | { readonly kind: 'diff'; readonly byte: number }

export type A8Event = { readonly kind: 'advanced'; readonly index: number }

// ---------------------------------------------------------------------------
// 三种模式（真实 AES）
// ---------------------------------------------------------------------------

export function encryptEcb(plain: readonly number[], key: readonly number[]): number[] {
  const out: number[] = []
  for (let index = 0; index < TOTAL_BLOCKS; index++) {
    out.push(...blockCipher(sliceBlock(plain, index), key))
  }
  return out
}

export function encryptCbc(
  plain: readonly number[],
  key: readonly number[],
  iv: readonly number[],
): number[] {
  const out: number[] = []
  let previous = Array.from(iv)
  for (let index = 0; index < TOTAL_BLOCKS; index++) {
    const input = sliceBlock(plain, index).map((byte, i) => byte ^ (previous[i] as number))
    const encrypted = blockCipher(input, key)
    out.push(...encrypted)
    previous = encrypted
  }
  return out
}

export function encryptCtr(
  plain: readonly number[],
  key: readonly number[],
  nonce: readonly number[],
): number[] {
  const out: number[] = []
  for (let index = 0; index < TOTAL_BLOCKS; index++) {
    const keystream = ctrKeystream(key, nonce, index)
    const block = sliceBlock(plain, index)
    out.push(...block.map((byte, i) => byte ^ (keystream[i] as number)))
  }
  return out
}

export function ctrKeystream(
  key: readonly number[],
  nonce: readonly number[],
  counter: number,
): number[] {
  const block = new Uint8Array(BLOCK_SIZE)
  block.set(nonce.slice(0, 12), 0)
  const view = new DataView(block.buffer)
  view.setUint32(12, counter, false)
  return Array.from(encryptBlock(block, Uint8Array.from(key)))
}

export function modeCipher(state: A8State, mode: A8Mode): number[] {
  if (mode === 'ecb') return encryptEcb(state.image, state.key)
  if (mode === 'cbc') return encryptCbc(state.image, state.key, state.iv)
  return encryptCtr(state.image, state.key, state.nonce)
}

/** CBC 第 block 块送进 AES 之前的输入（= 明文 ⊕ 上一块密文） */
export function cbcInput(state: A8State, block: number): number[] {
  const previous = block === 0 ? state.iv : sliceBlock(modeCipher(state, 'cbc'), block - 1)
  const plain = sliceBlock(state.image, block)
  return plain.map((byte, i) => byte ^ (previous[i] as number))
}

export function expectedValues(state: A8State, step: A8BlockStep): number[] {
  if (step.mode === 'ecb') return []
  if (step.mode === 'cbc') {
    const input = cbcInput(state, step.block)
    return SPOT_BYTES.map((at) => input[at] as number)
  }
  const keystream = ctrKeystream(state.key, state.nonce, step.block)
  const plain = sliceBlock(state.image, step.block)
  return SPOT_BYTES.map((at) => (plain[at] as number) ^ (keystream[at] as number))
}

/** nonce 重用实验第 index 字节的期望值 = C1[index] ⊕ C2[index] = P1[index] ⊕ P2[index] */
export function expectedXor(state: A8State, index: number): number {
  return (state.c1[index] as number) ^ (state.c2[index] as number)
}

/** CTR 明文第 0 块第 0 字节翻转最高位后，某块的首个差异字节下标（-1 表示无差异） */
export function expectedDiffAt(state: A8State, block: number): number {
  const before = encryptCtr(state.image, state.key, state.nonce)
  for (let i = 0; i < BLOCK_SIZE; i++) {
    if (before[block * BLOCK_SIZE + i] !== state.flippedCipher[block * BLOCK_SIZE + i]) return i
  }
  return -1
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

export function distinctBlocks(bytes: readonly number[]): number {
  const seen = new Set<string>()
  for (let index = 0; index < TOTAL_BLOCKS; index++) {
    seen.add(sliceBlock(bytes, index).join(','))
  }
  return seen.size
}

export function duplicateFlags(bytes: readonly number[]): boolean[] {
  const seen = new Set<string>()
  return Array.from({ length: TOTAL_BLOCKS }, (_, index) => {
    const key = sliceBlock(bytes, index).join(',')
    const duplicate = seen.has(key)
    seen.add(key)
    return duplicate
  })
}

export function xorBytes(a: readonly number[], b: readonly number[]): number[] {
  return a.map((byte, index) => byte ^ (b[index] as number))
}

export function sliceBlock(bytes: readonly number[], index: number): number[] {
  return bytes.slice(index * BLOCK_SIZE, index * BLOCK_SIZE + BLOCK_SIZE)
}

function blockCipher(block: readonly number[], key: readonly number[]): number[] {
  return Array.from(encryptBlock(Uint8Array.from(block), Uint8Array.from(key)))
}

/** 造一张 16×16 的单通道图：纯色背景 + 上下左右对称的圆，顶上两行保证是纯背景 */
export function buildImage(seed: string): number[] {
  const rng = new Rng(`a8-image:${seed}`)
  const radius = 3 + rng.nextInt(2)
  const centerX = 6 + rng.nextInt(4)
  const centerY = 7 + rng.nextInt(2)
  const background = 0x22
  const edge = 0x7a
  const fill = 0xd6

  const image: number[] = new Array(IMAGE_SIDE * IMAGE_SIDE).fill(background)
  for (let y = 0; y < IMAGE_SIDE; y++) {
    for (let x = 0; x < IMAGE_SIDE; x++) {
      const distance = Math.hypot(x - centerX, y - centerY)
      const at = y * IMAGE_SIDE + x
      if (distance <= radius - 0.5) image[at] = fill
      else if (distance <= radius + 0.4) image[at] = edge
    }
  }
  return image
}

// ---------------------------------------------------------------------------

export const a8Modes: Machine<A8State, A8Op, A8Event> = {
  id: 'aes.a8',

  init(seed: string, _assist: AssistConfig): A8State {
    const rng = new Rng(`a8:${seed}`)
    const key = Array.from(rng.bytes(16))
    const image = buildImage(seed)
    const iv = Array.from(rng.bytes(16))
    const nonce = Array.from(rng.bytes(12))
    const otherImage = [...image.slice(16), ...image.slice(0, 16)]
    const c1 = encryptCtr(image, key, nonce)
    const c2 = encryptCtr(otherImage, key, nonce)
    const flipped = [...image]
    flipped[0] = (flipped[0] as number) ^ 0x80
    return {
      key,
      image,
      iv,
      nonce,
      index: 0,
      mistakes: 0,
      finished: false,
      otherImage,
      c1,
      c2,
      xorResult: [],
      flippedCipher: encryptCtr(flipped, key, nonce),
      diffIndices: [],
    }
  },

  legal(state: A8State): readonly Op[] {
    const step = A8_SCHEDULE[state.index]
    if (!step) return []
    switch (step.kind) {
      case 'block':
        return [{ kind: 'block' }]
      case 'reveal':
        return [{ kind: 'reveal' }]
      case 'xor':
        return [{ kind: 'xor' }]
      case 'diff':
        return [{ kind: 'diff' }]
    }
  },

  expected(state: A8State): A8Op | null {
    const step = A8_SCHEDULE[state.index]
    if (!step) return null
    switch (step.kind) {
      case 'block':
        return { kind: 'block', values: expectedValues(state, step) }
      case 'reveal':
        return { kind: 'reveal' }
      case 'xor':
        return { kind: 'xor', value: expectedXor(state, step.index) }
      case 'diff':
        return { kind: 'diff', byte: expectedDiffAt(state, step.index) }
    }
  },

  step(state: A8State, op: A8Op): StepResult<A8State, A8Event> {
    const step = A8_SCHEDULE[state.index]
    if (!step) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '这一关已经做完了' } }
    }

    if (step.kind === 'block') {
      if (op.kind !== 'block') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '现在该接这一块' } }
      }
      const expected = expectedValues(state, step)
      if (expected.length === 0) {
        if (op.values.length !== 0) {
          return { ok: false, state, misstep: { kind: 'illegal', message: 'ECB 这一步没有取值' } }
        }
      } else {
        if (op.values.length !== expected.length) {
          return { ok: false, state, misstep: { kind: 'illegal', message: '字节数不对' } }
        }
        for (let i = 0; i < expected.length; i++) {
          if (op.values[i] !== expected[i]) {
            return {
              ok: false,
              state: { ...state, mistakes: state.mistakes + 1 },
              misstep: {
                kind: 'wrong-value',
                message: `第 ${i + 1} 个字节应该是 0x${hex(expected[i] as number)}`,
                divergenceAt: state.index,
              },
            }
          }
        }
      }
      return advance(state)
    }

    if (step.kind === 'reveal') {
      if (op.kind !== 'reveal') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '补齐剩余块，看看整张图' } }
      }
      return advance(state)
    }

    if (step.kind === 'xor') {
      if (op.kind !== 'xor') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '现在该做逐字节异或' } }
      }
      const want = expectedXor(state, step.index)
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 255 || op.value !== want) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: `第 ${step.index} 字节：0x${hex(state.c1[step.index] as number)} ⊕ 0x${hex(state.c2[step.index] as number)} 应为 0x${hex(want)}`,
            divergenceAt: state.index,
          },
        }
      }
      return advance({ ...state, xorResult: [...state.xorResult, op.value] })
    }

    if (op.kind !== 'diff') {
      return {
        ok: false,
        state,
        misstep: { kind: 'illegal', message: '现在该定位这一块的首个差异字节' },
      }
    }
    const want = expectedDiffAt(state, step.index)
    if (op.byte !== want) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message: `第 ${step.index} 块首个差异字节是 ${want === -1 ? '无（-1）' : want}，请逐字节比对前后密文`,
          divergenceAt: state.index,
        },
      }
    }
    return advance({ ...state, diffIndices: [...state.diffIndices, op.byte] })
  },

  status(state: A8State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A8State): ViewModel {
    const step = A8_SCHEDULE[state.index]
    return {
      index: state.index,
      total: A8_SCHEDULE.length,
      kind: step?.kind ?? null,
      mistakes: state.mistakes,
      delegated: 0,
    }
  },

  reference(state: A8State): readonly A8Op[] {
    const ops: A8Op[] = []
    let cursor = state
    for (let guard = 0; guard < 64; guard++) {
      const next = this.expected(cursor)
      if (next === null) break
      const result = this.step(cursor, next)
      if (!result.ok) break
      ops.push(next)
      cursor = result.state
    }
    return ops
  },
}

function advance(state: A8State): StepResult<A8State, A8Event> {
  const index = state.index + 1
  return {
    ok: true,
    state: { ...state, index, finished: index >= A8_SCHEDULE.length },
    events: [{ kind: 'advanced', index }],
  }
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
