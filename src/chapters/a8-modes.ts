/**
 * A8 · 分组模式
 *
 * 先手动，再提问。
 *
 * 关键认识：AES 只会加密 16 字节，三种模式的差别**全在 AES 外面**：
 *   ECB  明文 ──────────────▶ [AES] ──▶ 密文          外面什么都不做
 *   CBC  明文 ⊕ 上一块密文 ──▶ [AES] ──▶ 密文          入口加一个异或
 *   CTR  明文 ⊕ 密钥流 ─────────────────▶ 密文          出口加一个异或
 *
 * 所以玩家手动做的，正好就是这一层"外面"：
 *   ECB  确认（这里什么也没发生）
 *   CBC  算出送进 AES 的输入（明文 ⊕ 上一块密文）
 *   CTR  算出输出的密文（明文 ⊕ E(nonce‖计数)）
 *
 * 每种模式手动接 3 个块，其中前两块在图上完全相同 ——
 * 于是 ECB 下会立刻看到两块密文一模一样，而 CBC 下不会。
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
export interface A8QuestionStep {
  readonly kind: 'question'
  readonly index: number
}
export type A8Step = A8BlockStep | A8RevealStep | A8QuestionStep

export interface A8Question {
  readonly id: string
  readonly question: string
  readonly options: readonly string[]
  readonly answer: number
  readonly explain: string
}

export const QUESTIONS: readonly A8Question[] = [
  {
    id: 'ecb',
    question: '这张图用 ECB 加密后，还能从密文看出圆在哪儿吗？',
    options: ['能 —— 结构会原样泄漏', '不能 —— 密文是噪声'],
    answer: 0,
    explain:
      '相同的明文块一定得到相同的密文块。图里大片纯色背景、加上上下对称的圆，本来就有很多重复块；ECB 把它们一一原样映射过去，等于把图的形状印在密文上。',
  },
  {
    id: 'cbc',
    question: '同样的图，换成 CBC，还能看出圆的位置吗？',
    options: ['能', '不能'],
    answer: 1,
    explain:
      'CBC 先把明文块和上一块的密文异或，再送进 AES。于是相同的明文块在不同的位置得到不同的输入，重复结构被彻底打散。代价是三件事：必须串行、需要 IV、需要填充。',
  },
  {
    id: 'ctr',
    question: 'CTR 下，只改动明文第 0 块的一个比特，会有多少个密文块发生变化？',
    options: ['1 块', '全部 16 块', '0 块'],
    answer: 0,
    explain:
      'CTR 的密文 = 明文 ⊕ 密钥流，逐位异或。改明文的一个比特只改对应密文的一个比特，其余 15 块纹丝不动。好处是可并行、可随机访问、无需填充；坏处是它没有扩散，而且一旦 nonce 重用就全完了 —— 下一问。',
  },
  {
    id: 'nonce',
    question: '用同一个 nonce 加密两条不同的消息，把两个密文异或，会得到什么？',
    options: ['一团随机噪声', '两条明文的异或', '全零'],
    answer: 1,
    explain:
      'C1 = P1 ⊕ KS，C2 = P2 ⊕ KS，所以 C1 ⊕ C2 = P1 ⊕ P2 —— 密钥流被整个消掉。这不是"削弱"，是直接给出明文之间的关系。CTR（以及所有流密码）的 nonce 绝对不能重复。',
  },
]

export function buildSchedule(): A8Step[] {
  const steps: A8Step[] = []
  MODES.forEach((mode, index) => {
    for (const block of MANUAL_BLOCKS) steps.push({ kind: 'block', mode, block })
    steps.push({ kind: 'reveal', mode })
    steps.push({ kind: 'question', index })
  })
  steps.push({ kind: 'question', index: QUESTIONS.length - 1 })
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
}

export type A8Op =
  | { readonly kind: 'block'; readonly values: readonly number[] }
  | { readonly kind: 'reveal' }
  | { readonly kind: 'question'; readonly choice: number }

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
    return {
      key: Array.from(rng.bytes(16)),
      image: buildImage(seed),
      iv: Array.from(rng.bytes(16)),
      nonce: Array.from(rng.bytes(12)),
      index: 0,
      mistakes: 0,
      finished: false,
    }
  },

  legal(state: A8State): readonly Op[] {
    const step = A8_SCHEDULE[state.index]
    if (!step) return []
    if (step.kind === 'block') return [{ kind: 'block' }]
    if (step.kind === 'reveal') return [{ kind: 'reveal' }]
    return [{ kind: 'question' }]
  },

  expected(state: A8State): A8Op | null {
    const step = A8_SCHEDULE[state.index]
    if (!step) return null
    if (step.kind === 'block') return { kind: 'block', values: expectedValues(state, step) }
    if (step.kind === 'reveal') return { kind: 'reveal' }
    return { kind: 'question', choice: (QUESTIONS[step.index] as A8Question).answer }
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

    if (op.kind !== 'question') {
      return { ok: false, state, misstep: { kind: 'illegal', message: '先回答问题' } }
    }
    const question = QUESTIONS[step.index] as A8Question
    if (op.choice !== question.answer) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message: '再想想 —— 跑过的三个实验里就能看出来。',
          divergenceAt: state.index,
        },
      }
    }
    return advance(state)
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
