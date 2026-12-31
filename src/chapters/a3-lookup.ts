/**
 * A3 · SubBytes 查表执行器
 *
 * 不是 10 道"点中格子"的训练题，而是一台真的在做 SubBytes 的查表机：
 * 对两个 16 字节状态块逐字节执行「地址译码 → 读数据 → 写入输出缓冲」。
 *   地址译码：高 4 位给行，低 4 位给列，锁存到地址寄存器
 *   读数据：读该格的 S-box 值并写入输出缓冲
 *
 * 32 字节 × 2 个微操作 = 64 步；终局两个输出块逐字节等于 subBytes(输入块)。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { subBytes } from '../domains/aes/cipher'
import { SBOX } from '../domains/aes/sbox'

export const A3_BLOCKS = 2
export const A3_BLOCK_BYTES = 16

export interface A3State {
  readonly blocks: readonly (readonly number[])[]
  readonly outputs: readonly (readonly number[])[]
  readonly blockIndex: number
  readonly cursor: number
  /** 已锁存的地址（行/列），未译码时为 null */
  readonly selected: { readonly row: number; readonly col: number } | null
  readonly mistakes: number
  readonly delegated: number
  readonly finished: boolean
}

export type A3Op =
  | { readonly kind: 'address'; readonly row: number; readonly col: number }
  | { readonly kind: 'write'; readonly value: number }
  | { readonly kind: 'delegateRest' }

export type A3Event =
  | { readonly kind: 'addressed'; readonly row: number; readonly col: number }
  | {
      readonly kind: 'written'
      readonly block: number
      readonly index: number
      readonly value: number
    }
  | { readonly kind: 'delegated'; readonly count: number }

function currentInput(state: A3State): number | null {
  const block = state.blocks[state.blockIndex]
  if (!block) return null
  return (block[state.cursor] as number) ?? null
}

export const a3Lookup: Machine<A3State, A3Op, A3Event> = {
  id: 'aes.a3',

  init(seed: string, _assist: AssistConfig): A3State {
    const rng = new Rng(`a3:${seed}`)
    const blocks = [Array.from(rng.bytes(A3_BLOCK_BYTES)), Array.from(rng.bytes(A3_BLOCK_BYTES))]
    return {
      blocks,
      outputs: blocks.map(() => [] as readonly number[]),
      blockIndex: 0,
      cursor: 0,
      selected: null,
      mistakes: 0,
      delegated: 0,
      finished: false,
    }
  },

  legal(state: A3State): readonly Op[] {
    if (state.finished) return []
    return [{ kind: state.selected ? 'write' : 'address' }, { kind: 'delegateRest' }]
  },

  expected(state: A3State): A3Op | null {
    const input = currentInput(state)
    if (input === null) return null
    if (!state.selected) {
      return { kind: 'address', row: input >> 4, col: input & 0x0f }
    }
    return { kind: 'write', value: SBOX[input] as number }
  },

  step(state: A3State, op: A3Op): StepResult<A3State, A3Event> {
    const input = currentInput(state)
    if (input === null || state.finished) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '两个块都查完了' } }
    }

    if (op.kind === 'delegateRest') {
      let cursor = state
      let count = 0
      while (!cursor.finished) {
        const next = a3Lookup.expected(cursor)
        if (!next) break
        const result = a3Lookup.step(cursor, next)
        if (!result.ok) break
        cursor = result.state
        count++
      }
      return {
        ok: true,
        state: { ...cursor, delegated: count },
        events: [{ kind: 'delegated', count }],
        auto: true,
      }
    }

    if (!state.selected) {
      if (op.kind !== 'address') {
        return { ok: false, state, misstep: { kind: 'illegal', message: '先译码地址' } }
      }
      if (
        !Number.isInteger(op.row) ||
        !Number.isInteger(op.col) ||
        op.row < 0 ||
        op.row > 15 ||
        op.col < 0 ||
        op.col > 15
      ) {
        return { ok: false, state, misstep: { kind: 'illegal', message: '行列必须在 0..15' } }
      }
      if (op.row !== input >> 4 || op.col !== (input & 0x0f)) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-target',
            message: `0x${hex(input)}：高 4 位给行、低 4 位给列，地址应为第 ${input >> 4} 行第 ${input & 0x0f} 列`,
            divergenceAt: state.cursor,
          },
        }
      }
      return {
        ok: true,
        state: { ...state, selected: { row: op.row, col: op.col } },
        events: [{ kind: 'addressed', row: op.row, col: op.col }],
      }
    }

    if (op.kind !== 'write') {
      return {
        ok: false,
        state,
        misstep: { kind: 'illegal', message: '地址已锁存，现在读数据并写入输出' },
      }
    }
    if (!Number.isInteger(op.value) || op.value < 0 || op.value > 255) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '输出必须是 0..255 的字节' } }
    }
    const want = SBOX[input] as number
    if (op.value !== want) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message: `S[0x${hex(input)}] 的值与写入值不符`,
          divergenceAt: state.cursor,
        },
      }
    }

    const block = state.blockIndex
    const index = state.cursor
    const outputs = state.outputs.map((row, at) => (at === block ? [...row, op.value] : row))
    let blockIndex = state.blockIndex
    let cursor = state.cursor + 1
    if (cursor >= A3_BLOCK_BYTES) {
      cursor = 0
      blockIndex += 1
    }
    const finished = blockIndex >= A3_BLOCKS
    return {
      ok: true,
      state: { ...state, outputs, blockIndex, cursor, selected: null, finished },
      events: [{ kind: 'written', block, index, value: op.value }],
    }
  },

  status(state: A3State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A3State): ViewModel {
    return {
      block: state.blockIndex,
      cursor: state.cursor,
      selected: state.selected,
      mistakes: state.mistakes,
      delegated: state.delegated,
    }
  },

  reference(state: A3State): readonly A3Op[] {
    const ops: A3Op[] = []
    let cursor = state
    for (let guard = 0; guard < 128; guard++) {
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

/** 参考输出：每个输入块真的做一遍 SubBytes */
export function referenceOutputs(state: A3State): number[][] {
  return state.blocks.map((block) => Array.from(subBytes(Uint8Array.from(block))))
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
