/**
 * C0 · 32-bit 字装配台
 *
 * 玩家把 64 字节输入「常量 + 密钥 + counter + nonce」逐字装进 16 个 32-bit 字。
 * 16 次小端装配，每一个字都进 4×4 状态矩阵；终局逐字等于 initialState。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { hex32, initialState, keystreamBytes } from '../../domains/chacha'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export interface C0State extends LabState {
  readonly key: readonly number[]
  readonly nonce: readonly number[]
  readonly counter: number
  readonly inputBytes: readonly number[]
  readonly target: readonly number[]
  readonly bytesOf: readonly (readonly number[])[]
  readonly words: readonly (number | null)[]
  readonly cursor: number
  readonly done: readonly boolean[]
}

export type C0Op =
  | { readonly kind: 'pack'; readonly value: number }
  | { readonly kind: 'trustRest' }

const PHASES = [
  { title: '常量 c0–c3', detail: '"expand 32-byte k" 四个小端字' },
  { title: '密钥 c4–c7', detail: '密钥字节 0–15' },
  { title: '密钥 c8–c11', detail: '密钥字节 16–31' },
  { title: '计数与 nonce c12–c15', detail: 'counter 一字 + 12 字节 nonce' },
] as const

export function c0SourceBytes(state: C0State, slot: number): readonly number[] {
  if (slot < 4) {
    const text = 'expand 32-byte k'
    const offset = slot * 4
    return Array.from({ length: 4 }, (_, i) => text.charCodeAt(offset + i))
  }
  return state.inputBytes.slice(slot * 4, slot * 4 + 4)
}

export const c0Assemble: Machine<C0State, C0Op, void> = {
  id: 'chacha.c0',

  init(seed: string, _assist: AssistConfig): C0State {
    const rng = new Rng(`c0:${seed}`)
    const key = Array.from(rng.bytes(32))
    const nonce = Array.from(rng.bytes(12))
    const counter = 1 + rng.nextInt(999)
    const inputBytes = [
      ...Array.from({ length: 4 }, (_, i) => 'expand 32-byte k'.charCodeAt(i)),
      ...key,
      counter & 0xff,
      (counter >>> 8) & 0xff,
      (counter >>> 16) & 0xff,
      (counter >>> 24) & 0xff,
      ...nonce,
    ]
    const target = initialState(key, counter, nonce)
    return {
      key,
      nonce,
      counter,
      inputBytes,
      target,
      bytesOf: Array.from({ length: 16 }, (_, slot) => c0SourceBytesOf(inputBytes, slot)),
      words: Array.from({ length: 16 }, () => null),
      cursor: 0,
      done: Array.from({ length: 16 }, () => false),
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: C0State): readonly Op[] {
    if (state.finished) return []
    return [{ kind: 'pack' }, { kind: 'trustRest' }]
  },

  expected(state: C0State): C0Op | null {
    const slot = state.cursor
    if (slot >= 16) return null
    return { kind: 'pack', value: state.target[slot] as number }
  },

  step(state: C0State, op: C0Op): StepResult<C0State, void> {
    if (state.finished) return illegal(state, '16 个字已经全部装好')

    if (op.kind === 'trustRest') {
      const rest = state.target.slice(state.cursor)
      const words = [...state.words]
      const done = [...state.done]
      rest.forEach((value, offset) => {
        const slot = state.cursor + offset
        words[slot] = value
        done[slot] = true
      })
      return ok({
        ...state,
        words,
        done,
        cursor: 16,
        delegated: state.delegated + rest.length,
        phase: 3,
        finished: true,
      })
    }

    const slot = state.cursor
    const expected = state.target[slot] as number
    if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
      return illegal(state, '要填 0x00000000–0xffffffff 的 32 位字')
    }
    if (op.value !== expected) {
      const bytes = state.bytesOf[slot] as readonly number[]
      const reversed =
        ((bytes[3] as number) |
          ((bytes[2] as number) << 8) |
          ((bytes[1] as number) << 16) |
          ((bytes[0] as number) << 24)) >>>
        0
      const hint =
        op.value === reversed
          ? `你把字节序装反了。小端是 b0 在最低位：0x${hex32(expected)}，不是 0x${hex32(reversed)}。`
          : `b0 是最低位：b0 | b1<<8 | b2<<16 | b3<<24 = 0x${hex32(expected)}。`
      return fail(state, hint, slot)
    }

    const words = [...state.words]
    const done = [...state.done]
    words[slot] = expected
    done[slot] = true
    const cursor = slot + 1
    return ok({
      ...state,
      words,
      done,
      cursor,
      phase: Math.min(3, Math.floor(cursor / 4)),
      finished: cursor >= 16,
    })
  },

  status(state: C0State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: C0State): ViewModel {
    const slot = Math.min(state.cursor, 15)
    const bytes = state.bytesOf[slot] as readonly number[]
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule: [
        { label: '当前槽位', value: `c${slot} · ${c0SlotName(slot)}` },
        {
          label: '四个字节',
          value: bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' '),
        },
        { label: '装配式', value: 'b0 | b1<<8 | b2<<16 | b3<<24' },
        { label: '字节序', value: '小端：b0 在最低位' },
      ],
      ledger: [
        { label: '已装字', value: `${state.cursor} / 16`, tone: 'hand' },
        {
          label: '机器代做',
          value: `${state.delegated} 字`,
          tone: state.delegated ? 'auto' : 'observe',
        },
        { label: '输入来源', value: '4 常量 + 8 密钥 + 1 counter + 3 nonce' },
        { label: '终局校验', value: state.finished ? '逐字等于 initialState' : '等待装满 16 字' },
      ],
      progress: { done: state.cursor, total: 16 },
      completed: state.finished,
      delegated: state.delegated,
    }
    return view
  },

  reference(state: C0State): readonly C0Op[] {
    return referenceOf(c0Assemble, state)
  },
}

function c0SourceBytesOf(inputBytes: readonly number[], slot: number): number[] {
  return inputBytes.slice(slot * 4, slot * 4 + 4)
}

function c0SlotName(slot: number): string {
  if (slot < 4) return `常量 "${'expand 32-byte k'.slice(slot * 4, slot * 4 + 4)}"`
  if (slot < 12) return `密钥字 ${slot - 4}`
  if (slot === 12) return 'counter'
  return `nonce 字 ${slot - 13}`
}

/** 终局校验：16 个字逐字等于参考实现 */
export function c0ExpectedWords(state: C0State): readonly number[] {
  return initialState(state.key, state.counter, state.nonce)
}

export function c0ExpectedStream(state: C0State): readonly number[] {
  return keystreamBytes(c0ExpectedWords(state))
}
