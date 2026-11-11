/**
 * A0 · 成为字节
 *
 * 唯一目标：把列主序刻进肌肉记忆。
 * 明文在协议里是一个 16 字节的一维数组，AES 却把它看成一个 4×4 矩阵，
 * 映射关系是 s[r][c] = in[r + 4c] —— 也就是说，字节是按「列」往下走的，不是按行。
 *
 * 绝大多数 AES 实现错误都始于这里，所以它值得单独一关。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'

export interface A0Op extends Op {
  readonly kind: 'place'
  readonly row: number
  readonly column: number
}

export interface A0Event {
  readonly kind: 'placed'
  readonly index: number
  readonly row: number
  readonly column: number
}

export interface A0State {
  /** 待放置的 16 个字节，顺序即传输顺序 */
  readonly bytes: readonly number[]
  /** 16 格，下标 = row + 4 * column；null 表示空格 */
  readonly cells: readonly (number | null)[]
  /** 已放置数量，也是下一个该放哪个字节的下标 */
  readonly placed: number
  readonly mistakes: number
}

const BITS = 16

/** 第 index 个字节应该落在哪一格：列主序 */
export function targetCellFor(index: number): { row: number; column: number } {
  return { row: index % 4, column: Math.floor(index / 4) }
}

export const a0Bytes: Machine<A0State, A0Op, A0Event> = {
  id: 'aes.a0',

  init(seed: string, _assist: AssistConfig): A0State {
    const rng = new Rng(`a0:${seed}`)
    return {
      bytes: Array.from(rng.bytes(BITS)),
      cells: Array<number | null>(BITS).fill(null),
      placed: 0,
      mistakes: 0,
    }
  },

  legal(state: A0State): readonly A0Op[] {
    if (state.placed >= BITS) return []
    const ops: A0Op[] = []
    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < 4; row++) {
        if (state.cells[row + 4 * column] === null) ops.push({ kind: 'place', row, column })
      }
    }
    return ops
  },

  expected(state: A0State): A0Op | null {
    if (state.placed >= BITS) return null
    const target = targetCellFor(state.placed)
    return { kind: 'place', row: target.row, column: target.column }
  },

  step(state: A0State, op: A0Op): StepResult<A0State, A0Event> {
    if (state.placed >= BITS) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '16 个字节已经全部归位' } }
    }
    if (op.row < 0 || op.row > 3 || op.column < 0 || op.column > 3) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '格子坐标越界' } }
    }

    const target = op.row + 4 * op.column
    if (state.cells[target] !== null) {
      return {
        ok: false,
        state,
        misstep: { kind: 'wrong-target', message: '这个格子已经有字节了' },
      }
    }

    const correct = targetCellFor(state.placed)
    const index = state.placed
    const value = state.bytes[index] as number

    if (op.row !== correct.row || op.column !== correct.column) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-target',
          message: `字节 #${index} = 0x${hex(value)} 不在 r${op.row}c${op.column}`,
          divergenceAt: index,
        },
      }
    }

    const cells = state.cells.slice()
    cells[target] = value
    return {
      ok: true,
      state: { ...state, cells, placed: index + 1 },
      events: [{ kind: 'placed', index, row: op.row, column: op.column }],
    }
  },

  status(state: A0State) {
    return state.placed >= BITS ? 'solved' : 'running'
  },

  view(state: A0State): ViewModel {
    return {
      progress: `${state.placed}/${BITS}`,
      nextByte: state.placed < BITS ? state.bytes[state.placed] : null,
      mistakes: state.mistakes,
    }
  },

  reference(state: A0State): readonly A0Op[] {
    const ops: A0Op[] = []
    for (let index = state.placed; index < BITS; index++) {
      const target = targetCellFor(index)
      ops.push({ kind: 'place', row: target.row, column: target.column })
    }
    return ops
  },
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
