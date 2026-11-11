/**
 * A5 · 一轮
 *
 * 完整跑一轮 AES 的四个步骤：
 *   SubBytes → ShiftRows → MixColumns → AddRoundKey
 *
 * 起点是「轮密钥加 0」之后的状态（那一步只是 16 次异或，作为已知条件给出）。
 * 四步的顺序、每一步的语义、以及末轮为什么没有列混合，都在 A6 里继续。
 *
 * 每个阶段内部的 16/4 个目标互相独立，所以可以乱序做 —— 这也是真实硬件里
 * 这四步能被并行展开的原因。
 */

import type { AssistConfig, Machine, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { addRoundKey, mixColumns, shiftRows } from '../domains/aes/cipher'
import { mul } from '../domains/aes/gf'
import { expandKey, roundKeyAt } from '../domains/aes/keyexp'
import { SBOX } from '../domains/aes/sbox'

export type A5Phase = 'sub' | 'shift' | 'mix' | 'ark' | 'done'

export type A5Target =
  | { readonly kind: 'sub'; readonly cell: number }
  | { readonly kind: 'shift'; readonly row: number }
  | { readonly kind: 'mix'; readonly column: number }
  | { readonly kind: 'ark'; readonly cell: number }

export type A5Op =
  | { readonly kind: 'sub'; readonly cell: number; readonly value: number }
  | { readonly kind: 'shift'; readonly row: number; readonly offset: number }
  | { readonly kind: 'mix'; readonly column: number; readonly values: readonly number[] }
  | { readonly kind: 'ark'; readonly cell: number; readonly value: number }

export type A5Event =
  | { readonly kind: 'subbed'; readonly cell: number; readonly from: number; readonly to: number }
  | { readonly kind: 'shifted'; readonly row: number; readonly offset: number }
  | { readonly kind: 'mixed'; readonly column: number; readonly values: readonly number[] }
  | {
      readonly kind: 'xored'
      readonly cell: number
      readonly from: number
      readonly to: number
      readonly key: number
    }
  | { readonly kind: 'phase'; readonly phase: A5Phase }

export interface A5State {
  readonly key: readonly number[]
  readonly plaintext: readonly number[]
  readonly roundKey0: readonly number[]
  readonly roundKey1: readonly number[]
  /** 轮密钥加 0 之后的状态，也就是本关起点 */
  readonly initial: readonly number[]
  /** 当前阶段开始时的快照。同一阶段内各目标的期望值都以它为准 */
  readonly phaseInput: readonly number[]
  readonly state: readonly number[]
  readonly phase: A5Phase
  readonly flags: readonly boolean[]
  readonly mistakes: number
}

const CELLS = 16

export function phaseLength(phase: A5Phase): number {
  switch (phase) {
    case 'sub':
      return CELLS
    case 'shift':
      return 4
    case 'mix':
      return 4
    case 'ark':
      return CELLS
    default:
      return 0
  }
}

function nextPhase(phase: A5Phase): A5Phase {
  switch (phase) {
    case 'sub':
      return 'shift'
    case 'shift':
      return 'mix'
    case 'mix':
      return 'ark'
    default:
      return 'done'
  }
}

export const a5Round: Machine<A5State, A5Op, A5Event> = {
  id: 'aes.a5',

  init(seed: string, _assist: AssistConfig): A5State {
    const rng = new Rng(`a5:${seed}`)
    const key = Array.from(rng.bytes(16))
    const plaintext = Array.from(rng.bytes(16))
    const schedule = expandKey(Uint8Array.from(key))
    const roundKey0 = Array.from(roundKeyAt(schedule, 0))
    const roundKey1 = Array.from(roundKeyAt(schedule, 1))
    const initial = Array.from(addRoundKey(Uint8Array.from(plaintext), Uint8Array.from(roundKey0)))

    return {
      key,
      plaintext,
      roundKey0,
      roundKey1,
      initial,
      phaseInput: initial,
      state: initial,
      phase: 'sub',
      flags: Array<boolean>(phaseLength('sub')).fill(false),
      mistakes: 0,
    }
  },

  legal(state: A5State): readonly A5Target[] {
    switch (state.phase) {
      case 'sub':
        return state.flags
          .map((done, cell) => ({ kind: 'sub' as const, cell, done }))
          .filter((entry) => !entry.done)
          .map(({ cell }) => ({ kind: 'sub' as const, cell }))
      case 'shift':
        return state.flags
          .map((done, row) => ({ row, done }))
          .filter((entry) => !entry.done)
          .map(({ row }) => ({ kind: 'shift' as const, row }))
      case 'mix':
        return state.flags
          .map((done, column) => ({ column, done }))
          .filter((entry) => !entry.done)
          .map(({ column }) => ({ kind: 'mix' as const, column }))
      case 'ark':
        return state.flags
          .map((done, cell) => ({ cell, done }))
          .filter((entry) => !entry.done)
          .map(({ cell }) => ({ kind: 'ark' as const, cell }))
      default:
        return []
    }
  },

  expected(state: A5State): A5Op | null {
    const firstOpen = state.flags.findIndex((done) => !done)
    if (firstOpen < 0 || state.phase === 'done') return null

    switch (state.phase) {
      case 'sub':
        return {
          kind: 'sub',
          cell: firstOpen,
          value: SBOX[state.phaseInput[firstOpen] as number] as number,
        }
      case 'shift':
        return { kind: 'shift', row: firstOpen, offset: firstOpen }
      case 'mix': {
        const mixed = mixColumns(Uint8Array.from(state.phaseInput))
        return { kind: 'mix', column: firstOpen, values: columnOf(Array.from(mixed), firstOpen) }
      }
      default:
        return {
          kind: 'ark',
          cell: firstOpen,
          value: (state.phaseInput[firstOpen] as number) ^ (state.roundKey1[firstOpen] as number),
        }
    }
  },

  step(state: A5State, op: A5Op): StepResult<A5State, A5Event> {
    if (state.phase === 'done') {
      return { ok: false, state, misstep: { kind: 'illegal', message: '这一轮已经走完了' } }
    }

    switch (op.kind) {
      case 'sub': {
        if (state.phase !== 'sub') return wrongPhase(state, 'SubBytes')
        if (!inRange(op.cell, CELLS)) return outOfRange(state)
        if (state.flags[op.cell] === true) return alreadyDone(state)
        if (!inRange(op.value, 256)) return outOfRange(state)

        const from = state.phaseInput[op.cell] as number
        const expected = SBOX[from] as number
        if (op.value !== expected)
          return wrongValue(state, op.cell, 'S-box', from, expected, op.value)

        const next = state.state.slice()
        next[op.cell] = op.value
        const flags = state.flags.slice()
        flags[op.cell] = true
        return finish(
          { ...state, state: next, flags },
          {
            kind: 'subbed',
            cell: op.cell,
            from,
            to: op.value,
          },
        )
      }

      case 'shift': {
        if (state.phase !== 'shift') return wrongPhase(state, 'ShiftRows')
        if (!inRange(op.row, 4)) return outOfRange(state)
        if (state.flags[op.row] === true) return alreadyDone(state)
        if (!inRange(op.offset, 4)) return outOfRange(state)

        // ShiftRows 的规则：第 r 行循环左移 r 字节。偏移量错了就是错的。
        if (op.offset !== op.row) {
          return {
            ok: false,
            state: { ...state, mistakes: state.mistakes + 1 },
            misstep: {
              kind: 'wrong-value',
              message: `第 ${op.row} 行应该左移 ${op.row} 字节，不是 ${op.offset}`,
              divergenceAt: op.row,
            },
          }
        }

        const shifted = shiftRows(singleRowMask(state.state, op.row))
        const next = state.state.slice()
        for (let column = 0; column < 4; column++) {
          next[op.row + 4 * column] = shifted[op.row + 4 * column] as number
        }
        const flags = state.flags.slice()
        flags[op.row] = true
        return finish(
          { ...state, state: next, flags },
          {
            kind: 'shifted',
            row: op.row,
            offset: op.offset,
          },
        )
      }

      case 'mix': {
        if (state.phase !== 'mix') return wrongPhase(state, 'MixColumns')
        if (!inRange(op.column, 4)) return outOfRange(state)
        if (state.flags[op.column] === true) return alreadyDone(state)
        if (op.values.length !== 4 || op.values.some((value) => !inRange(value, 256))) {
          return outOfRange(state)
        }

        const mixed = mixColumns(Uint8Array.from(state.phaseInput))
        const expected = columnOf(Array.from(mixed), op.column)
        for (let row = 0; row < 4; row++) {
          if (op.values[row] !== expected[row]) {
            return {
              ok: false,
              state: { ...state, mistakes: state.mistakes + 1 },
              misstep: {
                kind: 'wrong-value',
                message: `第 ${op.column} 列第 ${row} 行应为 0x${hex(expected[row] as number)}`,
                divergenceAt: op.column * 4 + row,
              },
            }
          }
        }

        const next = state.state.slice()
        for (let row = 0; row < 4; row++) {
          next[row + 4 * op.column] = op.values[row] as number
        }
        const flags = state.flags.slice()
        flags[op.column] = true
        return finish(
          { ...state, state: next, flags },
          {
            kind: 'mixed',
            column: op.column,
            values: op.values,
          },
        )
      }

      default: {
        if (state.phase !== 'ark') return wrongPhase(state, 'AddRoundKey')
        if (!inRange(op.cell, CELLS)) return outOfRange(state)
        if (state.flags[op.cell] === true) return alreadyDone(state)
        if (!inRange(op.value, 256)) return outOfRange(state)

        const from = state.phaseInput[op.cell] as number
        const key = state.roundKey1[op.cell] as number
        const expected = from ^ key
        if (op.value !== expected)
          return wrongValue(state, op.cell, '异或', from, expected, op.value)

        const next = state.state.slice()
        next[op.cell] = op.value
        const flags = state.flags.slice()
        flags[op.cell] = true
        return finish(
          { ...state, state: next, flags },
          {
            kind: 'xored',
            cell: op.cell,
            from,
            to: op.value,
            key,
          },
        )
      }
    }
  },

  status(state: A5State) {
    return state.phase === 'done' ? 'solved' : 'running'
  },

  view(state: A5State): ViewModel {
    const total = phaseLength(state.phase)
    const done = state.flags.filter(Boolean).length
    return { phase: state.phase, done, total, mistakes: state.mistakes }
  },

  reference(state: A5State): readonly A5Op[] {
    const ops: A5Op[] = []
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

/** 供教学面板使用的列混合逐项展开 */
export interface MixTerm {
  readonly coefficient: number
  readonly input: number
  readonly product: number
}

export interface MixOut {
  readonly terms: readonly MixTerm[]
  readonly result: number
}

const MIX_MATRIX = [
  [2, 3, 1, 1],
  [1, 2, 3, 1],
  [1, 1, 2, 3],
  [3, 1, 1, 2],
] as const

export function mixColumnBreakdown(column: readonly number[]): readonly MixOut[] {
  return MIX_MATRIX.map((row) => {
    const terms = row.map((coefficient, index) => {
      const input = column[index] as number
      return { coefficient, input, product: mul(input, coefficient) }
    })
    const result = terms.reduce((acc, term) => acc ^ term.product, 0)
    return { terms, result }
  })
}

// ---------------------------------------------------------------------------

function columnOf(cells: readonly number[], column: number): number[] {
  return [0, 1, 2, 3].map((row) => cells[row + 4 * column] as number)
}

function singleRowMask(cells: readonly number[], row: number): Uint8Array {
  const out = new Uint8Array(CELLS)
  for (let column = 0; column < 4; column++) {
    out[row + 4 * column] = cells[row + 4 * column] as number
  }
  return out
}

function finish(next: A5State, event: A5Event): StepResult<A5State, A5Event> {
  const completed = next.flags.every(Boolean)
  if (!completed) {
    return { ok: true, state: next, events: [event] }
  }
  const phase = nextPhase(next.phase)
  return {
    ok: true,
    state: {
      ...next,
      phase,
      flags: Array<boolean>(phaseLength(phase)).fill(false),
      phaseInput: next.state,
    },
    events: [event, { kind: 'phase', phase }],
  }
}

function inRange(value: number, limit: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < limit
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}

function alreadyDone(state: A5State): StepResult<A5State, A5Event> {
  return {
    ok: false,
    state,
    misstep: { kind: 'wrong-target', message: '这个目标已经处理过了' },
  }
}

function outOfRange(state: A5State): StepResult<A5State, A5Event> {
  return { ok: false, state, misstep: { kind: 'illegal', message: '目标或取值超出范围' } }
}

function wrongPhase(state: A5State, expected: string): StepResult<A5State, A5Event> {
  return {
    ok: false,
    state,
    misstep: { kind: 'illegal', message: `现在是 ${state.phase} 阶段，该做 ${expected} 了` },
  }
}

function wrongValue(
  state: A5State,
  at: number,
  what: string,
  from: number,
  expected: number,
  got: number,
): StepResult<A5State, A5Event> {
  return {
    ok: false,
    state: { ...state, mistakes: state.mistakes + 1 },
    misstep: {
      kind: 'wrong-value',
      message: `${what}(0x${hex(from)}) = 0x${hex(expected)}，你填的是 0x${hex(got)}`,
      divergenceAt: at,
    },
  }
}
