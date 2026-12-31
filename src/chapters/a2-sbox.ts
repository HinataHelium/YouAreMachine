/**
 * A2 · S-box 生成流水线
 *
 * 玩家不是抽 4 个字节填答案，而是作为 S-box 生成器走完全部 256 个输入：
 *   1. 在 GF(2⁸) 里求逆 b = inv(x)（0 约定映到 0）
 *   2. 5 路仿射异或：b ⊕ rotl(b,1) ⊕ ... ⊕ rotl(b,4) ⊕ 0x63
 *
 * 每个字节 6 个微操作，1536 步填满 16×16 表。
 * 可随时显式授权代做剩余步骤，代做数记账；终局整表逐字节等于 sbox.ts 的 SBOX。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { inv } from '../domains/aes/gf'
import { affine, SBOX } from '../domains/aes/sbox'

export type A2Commit =
  | { readonly kind: 'setInv' }
  | { readonly kind: 'setAcc' }
  | { readonly kind: 'pushTable' }

export interface A2MicroOp {
  readonly index: number
  readonly label: string
  readonly rule: string
  readonly expected: number
  readonly commit: A2Commit
}

export type A2Op =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'delegateRest' }

export interface A2State {
  readonly program: readonly A2MicroOp[]
  readonly pc: number
  readonly invReg: number
  readonly acc: number
  readonly table: readonly number[]
  readonly mistakes: number
  readonly delegated: number
  readonly finished: boolean
}

export function rotl8(value: number, shift: number): number {
  const s = shift & 7
  return ((value << s) | (value >>> (8 - s))) & 0xff
}

function buildProgram(): A2MicroOp[] {
  const program: A2MicroOp[] = []
  for (let index = 0; index < 256; index++) {
    const b = inv(index)
    const computed = affine(b)
    if (computed !== (SBOX[index] as number)) {
      throw new Error(`S-box 生成与参考实现不一致：0x${index.toString(16)}`)
    }
    program.push({
      index,
      label: `0x${hex(index)} · 求逆`,
      rule: '在 GF(2⁸) 中求 x 的乘法逆元（0 映到 0），写入逆元寄存器。',
      expected: b,
      commit: { kind: 'setInv' },
    })
    let acc = b
    for (let step = 1; step <= 4; step++) {
      const rotated = rotl8(b, step)
      acc ^= rotated
      program.push({
        index,
        label: `0x${hex(index)} · 仿射 ${step}/4`,
        rule: `把逆元循环左移 ${step} 位，与累加器异或，写出新累加器。`,
        expected: acc,
        commit: { kind: 'setAcc' },
      })
    }
    program.push({
      index,
      label: `0x${hex(index)} · 异或 0x63`,
      rule: '累加器异或 0x63，写入 S-box 表第 index 格。',
      expected: computed,
      commit: { kind: 'pushTable' },
    })
  }
  return program
}

export const A2_PROGRAM: readonly A2MicroOp[] = buildProgram()

export const a2Sbox: Machine<A2State, A2Op, A2Event> = {
  id: 'aes.a2',

  init(_seed: string, _assist: AssistConfig): A2State {
    return {
      program: A2_PROGRAM,
      pc: 0,
      invReg: 0,
      acc: 0,
      table: [],
      mistakes: 0,
      delegated: 0,
      finished: false,
    }
  },

  legal(state: A2State): readonly Op[] {
    return state.finished ? [] : [{ kind: 'value' }, { kind: 'delegateRest' }]
  },

  expected(state: A2State): A2Op | null {
    const micro = state.program[state.pc]
    return micro ? { kind: 'value', value: micro.expected } : null
  },

  step(state: A2State, op: A2Op): StepResult<A2State, A2Event> {
    const micro = state.program[state.pc]
    if (!micro || state.finished) {
      return { ok: false, state, misstep: { kind: 'illegal', message: 'S-box 表已经填满' } }
    }

    if (op.kind === 'delegateRest') {
      let cursor = state
      const delegated = state.program.length - state.pc
      while (cursor.pc < cursor.program.length) {
        const m = cursor.program[cursor.pc] as A2MicroOp
        cursor = apply(cursor, m)
        cursor = { ...cursor, pc: cursor.pc + 1, finished: cursor.pc + 1 >= cursor.program.length }
      }
      return {
        ok: true,
        state: { ...cursor, delegated },
        events: [{ kind: 'delegated', count: delegated }],
        auto: true,
      }
    }

    if (!Number.isInteger(op.value) || op.value < 0 || op.value > 255) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '结果必须是 0..255 的字节' } }
    }
    if (op.value !== micro.expected) {
      return {
        ok: false,
        state: { ...state, mistakes: state.mistakes + 1 },
        misstep: {
          kind: 'wrong-value',
          message: `${micro.label}：${micro.rule}`,
          divergenceAt: state.pc,
        },
      }
    }

    const next = apply(state, micro)
    const pc = state.pc + 1
    return {
      ok: true,
      state: { ...next, pc, finished: pc >= state.program.length },
      events: [{ kind: 'executed', pc }],
    }
  },

  status(state: A2State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A2State): ViewModel {
    const micro = state.program[state.pc]
    return {
      pc: state.pc,
      total: state.program.length,
      label: micro?.label ?? null,
      rule: micro?.rule ?? null,
      filled: state.table.length,
      mistakes: state.mistakes,
      delegated: state.delegated,
    }
  },

  reference(state: A2State): readonly A2Op[] {
    return state.program.slice(state.pc).map((micro) => ({ kind: 'value', value: micro.expected }))
  },
}

export type A2Event =
  | { readonly kind: 'executed'; readonly pc: number }
  | { readonly kind: 'delegated'; readonly count: number }

function apply(state: A2State, micro: A2MicroOp): A2State {
  switch (micro.commit.kind) {
    case 'setInv':
      return { ...state, invReg: micro.expected, acc: micro.expected }
    case 'setAcc':
      return { ...state, acc: micro.expected }
    case 'pushTable':
      return { ...state, table: [...state.table, micro.expected] }
  }
}

export function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
