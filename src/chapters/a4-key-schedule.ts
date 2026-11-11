/**
 * A4 · 密钥扩展
 *
 * 44 个字（AES-128）从 4 个种子字长出来，每个新字都由两个旧字决定：
 *   w[i] = w[i-4] ⊕ temp
 * 其中 temp 一般是 w[i-1]；但每当 i 是 Nk 的倍数，要先过一次 g 函数：
 *   g(w) = SubWord(RotWord(w)) ⊕ Rcon
 *
 * 本关让玩家亲手做 w4–w11（两个 g 字 + 六个普通字），剩下的 32 个字用一次
 * 显式的「展开」动作补齐 —— 跳过可以，但要自己按下去（和 A5 的信任剩余同一条原则）。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { rconSequence } from '../domains/aes/keyexp'
import { SBOX } from '../domains/aes/sbox'

export const A4_TOTAL_WORDS = 44
export const A4_HANDS_ON = 12
export const A4_NK = 4

export type A4Stage = 'rotate' | 'substitute' | 'rcon' | 'combine' | 'finish' | 'done'

export type A4Op =
  | { readonly kind: 'rotate' }
  | { readonly kind: 'substitute'; readonly values: readonly number[] }
  | { readonly kind: 'rcon'; readonly value: number }
  | { readonly kind: 'combine'; readonly values: readonly number[] }
  | { readonly kind: 'finish' }

export type A4Event =
  | { readonly kind: 'stage'; readonly stage: A4Stage }
  | { readonly kind: 'word'; readonly word: readonly number[]; readonly index: number }
  | { readonly kind: 'expanded' }

export interface A4State {
  readonly key: readonly number[]
  /** 已算出的字；长度就是下一个待算字的编号 */
  readonly words: readonly (readonly number[])[]
  readonly stage: A4Stage
  readonly mistakes: number
}

/** 给 UI 用的中间量，避免界面重算一遍逻辑 */
export interface A4Preview {
  readonly index: number
  readonly prev: readonly number[] | null
  readonly rotated: readonly number[] | null
  readonly substituted: readonly number[] | null
  readonly rcon: number | null
  /** 异或 Rcon 之后的首字节 */
  readonly rconResult: number | null
  readonly base: readonly number[] | null
  readonly expected: readonly number[] | null
}

export function rotWord(word: readonly number[]): number[] {
  return [word[1] as number, word[2] as number, word[3] as number, word[0] as number]
}

export function subWord(word: readonly number[]): number[] {
  return word.map((byte) => SBOX[byte] as number)
}

export function xorWords(a: readonly number[], b: readonly number[]): number[] {
  return a.map((byte, index) => byte ^ (b[index] as number))
}

/** 第 index 个字（必须是 4 的倍数）用的 Rcon */
export function rconFor(index: number): number {
  const step = index / A4_NK
  const sequence = rconSequence(step + 1)
  return sequence[step - 1] as number
}

/** 第 index 个字的期望值。纯函数，UI 和判分都用它。 */
export function expectedWordAt(
  words: readonly (readonly number[])[],
  index: number,
): readonly number[] {
  const prev = words[index - 1] as readonly number[]
  const base = words[index - A4_NK] as readonly number[]

  if (index % A4_NK !== 0) return xorWords(base, prev)

  const g = subWord(rotWord(prev))
  g[0] = (g[0] as number) ^ rconFor(index)
  return xorWords(base, g)
}

export function preview(state: A4State): A4Preview {
  const index = state.words.length
  const base = state.words[index - A4_NK] ?? null
  const prev = state.words[index - 1] ?? null

  if (!prev || state.stage === 'finish' || state.stage === 'done') {
    return {
      index,
      prev,
      rotated: null,
      substituted: null,
      rcon: null,
      rconResult: null,
      base,
      expected: null,
    }
  }

  if (index % A4_NK !== 0) {
    return {
      index,
      prev,
      rotated: null,
      substituted: null,
      rcon: null,
      rconResult: null,
      base,
      expected: expectedWordAt(state.words, index),
    }
  }

  const rotated = rotWord(prev)
  const substituted = subWord(rotated)
  const rcon = rconFor(index)
  const rconResult = ((substituted[0] as number) ^ rcon) & 0xff
  const withRcon = [...substituted]
  withRcon[0] = rconResult

  return {
    index,
    prev,
    rotated,
    substituted,
    rcon,
    rconResult,
    base,
    expected: xorWords(base as readonly number[], withRcon),
  }
}

function nextStage(count: number): A4Stage {
  if (count >= A4_TOTAL_WORDS) return 'done'
  if (count >= A4_HANDS_ON) return 'finish'
  return count % A4_NK === 0 ? 'rotate' : 'combine'
}

function chunkKey(key: readonly number[]): number[][] {
  return [0, 1, 2, 3].map((index) => key.slice(index * 4, index * 4 + 4))
}

/** 补齐剩余的字，等价于 expandKey，但用的是同一套 expectedWordAt */
export function completeSchedule(words: readonly (readonly number[])[]): number[][] {
  const filled = words.map((word) => [...word])
  while (filled.length < A4_TOTAL_WORDS) {
    filled.push(expectedWordAt(filled, filled.length) as number[])
  }
  return filled
}

export const a4KeySchedule: Machine<A4State, A4Op, A4Event> = {
  id: 'aes.a4',

  init(seed: string, _assist: AssistConfig): A4State {
    const rng = new Rng(`a4:${seed}`)
    const key = Array.from(rng.bytes(16))
    return { key, words: chunkKey(key), stage: 'rotate', mistakes: 0 }
  },

  legal(state: A4State): readonly Op[] {
    switch (state.stage) {
      case 'rotate':
        return [{ kind: 'rotate' }]
      case 'substitute':
        return [{ kind: 'substitute' }]
      case 'rcon':
        return [{ kind: 'rcon' }]
      case 'combine':
        return [{ kind: 'combine' }]
      case 'finish':
        return [{ kind: 'finish' }]
      default:
        return []
    }
  },

  expected(state: A4State): A4Op | null {
    const view = preview(state)
    switch (state.stage) {
      case 'rotate':
        return { kind: 'rotate' }
      case 'substitute':
        return { kind: 'substitute', values: view.substituted as number[] }
      case 'rcon':
        return { kind: 'rcon', value: view.rconResult as number }
      case 'combine':
        return { kind: 'combine', values: view.expected as number[] }
      case 'finish':
        return { kind: 'finish' }
      default:
        return null
    }
  },

  step(state: A4State, op: A4Op): StepResult<A4State, A4Event> {
    const view = preview(state)

    switch (state.stage) {
      case 'rotate': {
        if (op.kind !== 'rotate') return wrongStage(state, 'rotWord')
        return {
          ok: true,
          state: { ...state, stage: 'substitute' },
          events: [{ kind: 'stage', stage: 'substitute' }],
        }
      }

      case 'substitute': {
        if (op.kind !== 'substitute') return wrongStage(state, 'SubWord')
        if (!validWord(op.values)) return illegal(state)
        const expected = view.substituted as number[]
        if (!sameBytes(op.values, expected)) {
          return wrongValue(state, `SubWord 之后应该是 ${hexWord(expected)}`, view.index)
        }
        return {
          ok: true,
          state: { ...state, stage: 'rcon' },
          events: [{ kind: 'stage', stage: 'rcon' }],
        }
      }

      case 'rcon': {
        if (op.kind !== 'rcon') return wrongStage(state, 'Rcon')
        if (!Number.isInteger(op.value) || op.value < 0 || op.value > 255) return illegal(state)
        const expected = view.rconResult as number
        if (op.value !== expected) {
          return wrongValue(state, `异或 Rcon 之后首字节应该是 0x${hex(expected)}`, view.index)
        }
        return {
          ok: true,
          state: { ...state, stage: 'combine' },
          events: [{ kind: 'stage', stage: 'combine' }],
        }
      }

      case 'combine': {
        if (op.kind !== 'combine') return wrongStage(state, '异或出这一个字')
        if (!validWord(op.values)) return illegal(state)
        const expected = view.expected as number[]
        if (!sameBytes(op.values, expected)) {
          return wrongValue(state, `w${view.index} 应该是 ${hexWord(expected)}`, view.index)
        }
        const words = [...state.words, [...op.values]]
        return {
          ok: true,
          state: { ...state, words, stage: nextStage(words.length) },
          events: [
            { kind: 'word', word: [...op.values], index: view.index },
            { kind: 'stage', stage: nextStage(words.length) },
          ],
        }
      }

      case 'finish': {
        if (op.kind !== 'finish') return wrongStage(state, '展开剩余的字')
        return {
          ok: true,
          state: { ...state, words: completeSchedule(state.words), stage: 'done' },
          events: [{ kind: 'expanded' }, { kind: 'stage', stage: 'done' }],
        }
      }

      default:
        return { ok: false, state, misstep: { kind: 'illegal', message: '密钥扩展已经完成了' } }
    }
  },

  status(state: A4State) {
    return state.stage === 'done' ? 'solved' : 'running'
  },

  view(state: A4State): ViewModel {
    return {
      stage: state.stage,
      index: state.words.length,
      total: A4_TOTAL_WORDS,
      mistakes: state.mistakes,
    }
  },

  reference(state: A4State): readonly A4Op[] {
    const ops: A4Op[] = []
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

// ---------------------------------------------------------------------------

function validWord(values: readonly number[]): boolean {
  return (
    values.length === 4 &&
    values.every((value) => Number.isInteger(value) && value >= 0 && value <= 255)
  )
}

function sameBytes(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}

function hexWord(word: readonly number[]): string {
  return word.map((byte) => hex(byte)).join('')
}

function illegal(state: A4State): StepResult<A4State, A4Event> {
  return { ok: false, state, misstep: { kind: 'illegal', message: '参数不合法' } }
}

function wrongStage(state: A4State, what: string): StepResult<A4State, A4Event> {
  return {
    ok: false,
    state,
    misstep: { kind: 'illegal', message: `现在该做的是 ${what}` },
  }
}

function wrongValue(state: A4State, message: string, at: number): StepResult<A4State, A4Event> {
  return {
    ok: false,
    state: { ...state, mistakes: state.mistakes + 1 },
    misstep: { kind: 'wrong-value', message, divergenceAt: at },
  }
}
