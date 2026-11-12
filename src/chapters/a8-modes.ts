/**
 * A8 · 分组模式
 *
 * 四个实验，全部用真实的 AES 计算，不是示意。
 *
 * 核心演示：把一张 16×16 的图（16 个块）分别用 ECB / CBC / CTR 加密，
 * 然后数「有多少个密文块是重复的」。
 * 图里有大片纯色背景和上下对称的圆，所以明文块本来就大量重复：
 *   ECB → 重复的明文块得到重复的密文块，块数原样泄漏
 *   CBC / CTR → 每块都不同，16 个块 16 个密文
 *
 * 最后一个实验是 CTR 的经典致命错误：nonce 重用。
 * C1 ⊕ C2 = P1 ⊕ P2 —— 两条明文的异或直接露出来。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { encryptBlock } from '../domains/aes/cipher'

export const BLOCK_SIZE = 16
export const IMAGE_SIDE = 16
export const TOTAL_BLOCKS = (IMAGE_SIDE * IMAGE_SIDE) / BLOCK_SIZE

export type A8ExperimentId = 'ecb' | 'cbc' | 'ctr' | 'nonce'

export interface A8Experiment {
  readonly id: A8ExperimentId
  readonly title: string
  readonly question: string
  readonly options: readonly string[]
  readonly answer: number
  readonly explain: string
}

export const EXPERIMENTS: readonly A8Experiment[] = [
  {
    id: 'ecb',
    title: 'ECB · 每块各干各的',
    question: '这张图用 ECB 加密后，还能从密文看出圆在哪儿吗？',
    options: ['能 —— 结构会原样泄漏', '不能 —— 密文是噪声'],
    answer: 0,
    explain:
      '相同的明文块一定得到相同的密文块。图里大片纯色背景、加上上下对称的圆，本来就有很多重复块；ECB 把它们一一原样映射过去，等于把图的形状印在密文上。',
  },
  {
    id: 'cbc',
    title: 'CBC · 把上一块接进来',
    question: '同样的图，换成 CBC，还能看出圆的位置吗？',
    options: ['能', '不能'],
    answer: 1,
    explain:
      'CBC 先把明文块和上一块的密文异或，再送进 AES。于是相同的明文块在不同的位置得到不同的输入，重复结构被彻底打散。代价是三件事：必须串行、需要 IV、需要填充。',
  },
  {
    id: 'ctr',
    title: 'CTR · 把块密码当流密码用',
    question: 'CTR 下，只改动明文第 0 块的一个比特，会有多少个密文块发生变化？',
    options: ['1 块', '全部 16 块', '0 块'],
    answer: 0,
    explain:
      'CTR 的密文 = 明文 ⊕ 密钥流，逐位异或。改明文的一个比特只改对应密文的一个比特，其余 15 块纹丝不动。好处是可并行、可随机访问、无需填充；坏处是它没有扩散，而且一旦 nonce 重用就全完了 —— 下一个实验。',
  },
  {
    id: 'nonce',
    title: 'nonce 重用 · 一次一密的头号禁忌',
    question: '用同一个 nonce 加密两条不同的消息，把两个密文异或，会得到什么？',
    options: ['一团随机噪声', '两条明文的异或', '全零'],
    answer: 1,
    explain:
      'C1 = P1 ⊕ KS，C2 = P2 ⊕ KS，所以 C1 ⊕ C2 = P1 ⊕ P2 —— 密钥流被整个消掉。这不是"削弱"，是直接给出明文之间的关系。CTR（以及所有流密码）的 nonce 绝对不能重复。',
  },
]

export interface A8State {
  readonly key: readonly number[]
  readonly image: readonly number[]
  readonly imageShifted: readonly number[]
  readonly iv: readonly number[]
  readonly nonce: readonly number[]
  readonly index: number
  readonly answered: boolean
  readonly mistakes: number
  readonly finished: boolean
}

export type A8Op = { readonly kind: 'answer'; readonly choice: number } | { readonly kind: 'next' }

export type A8Event = { readonly kind: 'revealed'; readonly id: A8ExperimentId }

// ---------------------------------------------------------------------------
// 真实的三种模式
// ---------------------------------------------------------------------------

export function encryptEcb(plain: readonly number[], key: readonly number[]): number[] {
  const out: number[] = []
  for (let index = 0; index < TOTAL_BLOCKS; index++) {
    out.push(...blockCipher(plain, key, index))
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
    const encrypted = Array.from(encryptBlock(Uint8Array.from(input), Uint8Array.from(key)))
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

/** 有多少个互不相同的块 */
export function distinctBlocks(bytes: readonly number[]): number {
  const seen = new Set<string>()
  for (let index = 0; index < TOTAL_BLOCKS; index++) {
    seen.add(sliceBlock(bytes, index).join(','))
  }
  return seen.size
}

/** 第 i 块是否与前面某一块完全相同 */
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

/** 从字节数组里取第 index 块 */
export function sliceBlock(bytes: readonly number[], index: number): number[] {
  return bytes.slice(index * BLOCK_SIZE, index * BLOCK_SIZE + BLOCK_SIZE)
}

function blockCipher(plain: readonly number[], key: readonly number[], index: number): number[] {
  return Array.from(encryptBlock(Uint8Array.from(sliceBlock(plain, index)), Uint8Array.from(key)))
}

// ---------------------------------------------------------------------------
// 图像
// ---------------------------------------------------------------------------

/** 造一张 16×16 的单通道图：纯色背景 + 一个上下左右对称的圆 */
export function buildImage(seed: string, shift = 0): number[] {
  const rng = new Rng(`a8-image:${seed}`)
  const radius = 3 + rng.nextInt(3)
  const centerX = 6 + rng.nextInt(4)
  const centerY = 5 + rng.nextInt(4)
  const background = 0x22
  const edge = 0x7a
  const fill = 0xd6

  const image: number[] = new Array(IMAGE_SIDE * IMAGE_SIDE).fill(background)
  for (let y = 0; y < IMAGE_SIDE; y++) {
    for (let x = 0; x < IMAGE_SIDE; x++) {
      const dx = x - centerX
      const dy = ((y + shift) % IMAGE_SIDE) - centerY
      const distance = Math.sqrt(dx * dx + dy * dy)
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
    return {
      key: Array.from(rng.bytes(16)),
      image: buildImage(seed),
      imageShifted: buildImage(seed, 4),
      iv: Array.from(rng.bytes(16)),
      nonce: Array.from(rng.bytes(12)),
      index: 0,
      answered: false,
      mistakes: 0,
      finished: false,
    }
  },

  legal(state: A8State): readonly Op[] {
    return state.answered ? [{ kind: 'next' }] : [{ kind: 'answer' }]
  },

  expected(state: A8State): A8Op | null {
    const experiment = EXPERIMENTS[state.index]
    if (!experiment) return null
    return state.answered ? { kind: 'next' } : { kind: 'answer', choice: experiment.answer }
  },

  step(state: A8State, op: A8Op): StepResult<A8State, A8Event> {
    const experiment = EXPERIMENTS[state.index]
    if (!experiment) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '四个实验都做完了' } }
    }

    if (!state.answered) {
      if (op.kind !== 'answer') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '先选一个答案' } }
      }
      if (op.choice !== experiment.answer) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: '不对。跑一遍真实的加密看看结果。',
            divergenceAt: state.index,
          },
        }
      }
      return {
        ok: true,
        state: { ...state, answered: true },
        events: [{ kind: 'revealed', id: experiment.id }],
      }
    }

    if (op.kind !== 'next') {
      return { ok: false, state, misstep: { kind: 'illegal', message: '看完结果后点下一步' } }
    }

    const next = state.index + 1
    return {
      ok: true,
      state: { ...state, index: next, answered: false, finished: next >= EXPERIMENTS.length },
      events: [],
    }
  },

  status(state: A8State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A8State): ViewModel {
    return {
      index: state.index,
      total: EXPERIMENTS.length,
      answered: state.answered,
      mistakes: state.mistakes,
    }
  },

  reference(state: A8State): readonly A8Op[] {
    const ops: A8Op[] = []
    let cursor = state
    for (let guard = 0; guard < 32; guard++) {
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
