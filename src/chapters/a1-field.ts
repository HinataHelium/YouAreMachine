/**
 * A1 · GF(2⁸) 逐位运算单元
 *
 * 玩家不是填 7 个答案，而是作为 ALU 执行 39 个微操作：
 *   sum   逐位异或门：8 个_bit 输出，一位一位写进输出寄存器
 *   xtime 左移 + 条件折回：锁存进位位，再按进位决定是否异或 0x1b
 *   mul   8 轮 shift-and-add：每轮按 b 的最低位门控累加，再拨一次时钟
 *   inv   3^k 对数/指数表机器：查 log 位置、算 255-log、读 exp 值
 *
 * 所有微操作作用在可见寄存器上；终局结果逐项等于 gf.ts 的 mul / xtime / inv。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../core/machine'
import { Rng } from '../core/prng'
import { inv, xtime } from '../domains/aes/gf'
import { discreteLog, powerCycle } from '../domains/aes/polynomial'

export type A1TaskKind = 'sum' | 'xtime' | 'mul' | 'inv'

export interface A1Task {
  readonly kind: A1TaskKind
  readonly a: number
  readonly b: number
}

export type A1Commit =
  | { readonly kind: 'setOutBit'; readonly bit: number }
  | { readonly kind: 'shiftWithCarry' }
  | { readonly kind: 'setOut' }
  | { readonly kind: 'setAcc' }
  | { readonly kind: 'clockMul' }
  | { readonly kind: 'setLogIndex' }
  | { readonly kind: 'setExpIndex' }
  | { readonly kind: 'pushOut' }
  | { readonly kind: 'pushAcc' }

export interface A1MicroOp {
  readonly label: string
  readonly rule: string
  readonly kind: 'value' | 'tick'
  /** 该微操作的期望值；tick 为 null */
  readonly expected: number | null
  readonly commit: A1Commit
}

export type A1Op =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'tick' }
  | { readonly kind: 'delegateRest' }

export interface A1State {
  readonly tasks: readonly A1Task[]
  readonly program: readonly A1MicroOp[]
  readonly pc: number
  /** 当前任务的工作寄存器 */
  readonly a: number
  readonly b: number
  readonly acc: number
  readonly out: number
  readonly carry: number
  readonly logIndex: number
  readonly expIndex: number
  /** 已锁存的任务结果 */
  readonly results: readonly number[]
  readonly mistakes: number
  readonly delegated: number
  readonly finished: boolean
}

export const MUL_ROUNDS = 8
export const EXP3 = powerCycle(0x03)
export const LOG3 = discreteLog(0x03)

function buildTasks(rng: Rng): A1Task[] {
  return [
    { kind: 'sum', a: rng.nextInt(256), b: rng.nextInt(256) },
    { kind: 'sum', a: rng.nextInt(256), b: rng.nextInt(256) },
    { kind: 'xtime', a: rng.nextInt(256), b: 0 },
    { kind: 'xtime', a: rng.nextInt(256), b: 0 },
    { kind: 'mul', a: rng.nextInt(256), b: rng.nextInt(256) },
    { kind: 'inv', a: 1 + rng.nextInt(255), b: 0 },
  ]
}

function buildProgram(tasks: readonly A1Task[]): A1MicroOp[] {
  const program: A1MicroOp[] = []
  for (const task of tasks) {
    if (task.kind === 'sum') {
      for (let bit = 0; bit < 8; bit++) {
        const value = (((task.a >> bit) & 1) ^ ((task.b >> bit) & 1)) & 1
        program.push({
          label: `异或门 bit ${bit}`,
          rule: '把 a 和 b 的第 bit 位异或，写入输出寄存器的第 bit 位。',
          kind: 'value',
          expected: value,
          commit: { kind: 'setOutBit', bit },
        })
      }
      program.push({
        label: '锁存结果',
        rule: '把 8 位输出寄存器锁存到结果队列。',
        kind: 'tick',
        expected: null,
        commit: { kind: 'pushOut' },
      })
    } else if (task.kind === 'xtime') {
      program.push({
        label: '左移一位',
        rule: '把 a 左移一位写入输出寄存器，最高位锁存到进位标志。',
        kind: 'tick',
        expected: null,
        commit: { kind: 'shiftWithCarry' },
      })
      program.push({
        label: '条件折回',
        rule: '若进位标志为 1，把输出寄存器异或 0x1b；否则原样保留。',
        kind: 'value',
        expected: xtime(task.a),
        commit: { kind: 'setOut' },
      })
      program.push({
        label: '锁存结果',
        rule: '把输出寄存器锁存到结果队列。',
        kind: 'tick',
        expected: null,
        commit: { kind: 'pushOut' },
      })
    } else if (task.kind === 'mul') {
      let a = task.a
      let b = task.b
      let acc = 0
      for (let round = 0; round < MUL_ROUNDS; round++) {
        const value = (b & 1) === 1 ? acc ^ a : acc
        program.push({
          label: `第 ${round + 1} 轮 · 门控累加`,
          rule: '按 b 的最低位决定是否把 a 异或进累加器，写出新的累加器。',
          kind: 'value',
          expected: value,
          commit: { kind: 'setAcc' },
        })
        program.push({
          label: `第 ${round + 1} 轮 · 拨时钟`,
          rule: 'a ← xtime(a)，b ← b >> 1。',
          kind: 'tick',
          expected: null,
          commit: { kind: 'clockMul' },
        })
        acc = value
        a = xtime(a)
        b >>= 1
      }
      program.push({
        label: '锁存结果',
        rule: '把 8 轮累加器锁存到结果队列。',
        kind: 'tick',
        expected: null,
        commit: { kind: 'pushAcc' },
      })
    } else {
      const e = LOG3.get(task.a) as number
      const t = (255 - e) % 255
      program.push({
        label: '查离散对数',
        rule: '在 3^k 表中找到值等于 a 的指数 k，写入 log 指针。',
        kind: 'value',
        expected: e,
        commit: { kind: 'setLogIndex' },
      })
      program.push({
        label: '计算逆指数',
        rule: '写入 (255 - log) mod 255 作为 exp 指针。',
        kind: 'value',
        expected: t,
        commit: { kind: 'setExpIndex' },
      })
      program.push({
        label: '读指数表',
        rule: '读出 3^exp 的值，写入输出寄存器。',
        kind: 'value',
        expected: inv(task.a),
        commit: { kind: 'setOut' },
      })
      program.push({
        label: '锁存结果',
        rule: '把输出寄存器锁存到结果队列。',
        kind: 'tick',
        expected: null,
        commit: { kind: 'pushOut' },
      })
    }
  }
  return program
}

function startTask(state: A1State, index: number): A1State {
  const task = state.tasks[index]
  if (!task) return { ...state, a: 0, b: 0, acc: 0, out: 0, carry: 0, logIndex: 0, expIndex: 0 }
  return {
    ...state,
    a: task.a,
    b: task.b,
    acc: 0,
    out: 0,
    carry: 0,
    logIndex: 0,
    expIndex: 0,
  }
}

function applyCommit(state: A1State, micro: A1MicroOp): A1State {
  const expected = micro.expected ?? 0
  switch (micro.commit.kind) {
    case 'setOutBit': {
      const mask = 1 << micro.commit.bit
      return { ...state, out: (state.out & ~mask) | (expected << micro.commit.bit) }
    }
    case 'shiftWithCarry':
      return { ...state, out: (state.a << 1) & 0xff, carry: (state.a >> 7) & 1 }
    case 'setOut':
      return { ...state, out: expected }
    case 'setAcc':
      return { ...state, acc: expected }
    case 'clockMul':
      return { ...state, a: xtime(state.a), b: state.b >> 1 }
    case 'setLogIndex':
      return { ...state, logIndex: expected }
    case 'setExpIndex':
      return { ...state, expIndex: expected }
    case 'pushOut':
      return { ...state, results: [...state.results, state.out] }
    case 'pushAcc':
      return { ...state, results: [...state.results, state.acc] }
  }
}

export const a1Field: Machine<A1State, A1Op, A1Event> = {
  id: 'aes.a1',

  init(seed: string, _assist: AssistConfig): A1State {
    const rng = new Rng(`a1:${seed}`)
    const tasks = buildTasks(rng)
    const program = buildProgram(tasks)
    return startTask(
      {
        tasks,
        program,
        pc: 0,
        a: 0,
        b: 0,
        acc: 0,
        out: 0,
        carry: 0,
        logIndex: 0,
        expIndex: 0,
        results: [],
        mistakes: 0,
        delegated: 0,
        finished: false,
      },
      0,
    )
  },

  legal(state: A1State): readonly Op[] {
    if (state.finished) return []
    return [
      { kind: state.program[state.pc]?.kind === 'tick' ? 'tick' : 'value' },
      { kind: 'delegateRest' },
    ]
  },

  expected(state: A1State): A1Op | null {
    const op = state.program[state.pc]
    if (!op) return null
    return op.kind === 'tick' ? { kind: 'tick' } : { kind: 'value', value: op.expected as number }
  },

  step(state: A1State, op: A1Op): StepResult<A1State, A1Event> {
    const micro = state.program[state.pc]
    if (!micro || state.finished) {
      return { ok: false, state, misstep: { kind: 'illegal', message: '运算单元已经停机' } }
    }

    if (op.kind === 'delegateRest') {
      let cursor = state
      const delegated = state.program.length - state.pc
      while (cursor.pc < cursor.program.length) {
        const m = cursor.program[cursor.pc] as A1MicroOp
        cursor = applyCommit(cursor, m)
        const pc = cursor.pc + 1
        cursor = { ...cursor, pc, finished: pc >= cursor.program.length }
        if (
          pc < cursor.program.length &&
          taskForPc(cursor.program, pc) !== taskForPc(cursor.program, pc - 1)
        ) {
          cursor = startTask(cursor, taskIndexOf(cursor))
        }
      }
      return {
        ok: true,
        state: { ...cursor, delegated },
        events: [{ kind: 'delegated', count: delegated }],
        auto: true,
      }
    }

    if (micro.kind === 'value') {
      if (op.kind !== 'value') {
        return {
          ok: false,
          state,
          misstep: { kind: 'illegal', message: `现在该执行：${micro.label}` },
        }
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
    } else if (op.kind !== 'tick') {
      return {
        ok: false,
        state,
        misstep: { kind: 'illegal', message: `现在该执行：${micro.label}` },
      }
    }

    const applied = applyCommit(state, micro)
    const pc = state.pc + 1
    let next = { ...applied, pc, finished: pc >= state.program.length }
    if (
      pc < state.program.length &&
      taskForPc(state.program, pc) !== taskForPc(state.program, pc - 1)
    ) {
      next = startTask(next, taskIndexOf(next))
    }
    return { ok: true, state: next, events: [{ kind: 'executed', pc }] }
  },

  status(state: A1State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: A1State): ViewModel {
    const micro = state.program[state.pc]
    return {
      pc: state.pc,
      total: state.program.length,
      label: micro?.label ?? null,
      rule: micro?.rule ?? null,
      results: state.results.length,
      mistakes: state.mistakes,
      delegated: state.delegated,
    }
  },

  reference(state: A1State): readonly A1Op[] {
    const ops: A1Op[] = []
    let cursor = state
    for (let guard = 0; guard < 256; guard++) {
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

export interface A1Event {
  readonly kind: 'executed' | 'delegated'
  readonly pc?: number
  readonly count?: number
}

/** 每个任务在 program 中的起始 pc（任务切换点 = pushOut / pushAcc 之后） */
export function taskBoundaries(program: readonly A1MicroOp[]): readonly number[] {
  const bounds = [0]
  for (let i = 0; i < program.length; i++) {
    const c = program[i]?.commit.kind
    if (c === 'pushOut' || c === 'pushAcc') bounds.push(i + 1)
  }
  return bounds
}

export function taskForPc(program: readonly A1MicroOp[], pc: number): number {
  const bounds = taskBoundaries(program)
  let found = 0
  for (let i = 0; i < bounds.length; i++) {
    if ((bounds[i] as number) <= pc) found = i
  }
  return found
}

function taskIndexOf(state: A1State): number {
  return taskForPc(state.program, state.pc)
}

export function describe(task: A1Task): string {
  switch (task.kind) {
    case 'sum':
      return `0x${hex(task.a)} ⊕ 0x${hex(task.b)}`
    case 'xtime':
      return `0x${hex(task.a)} · x`
    case 'mul':
      return `0x${hex(task.a)} ⊗ 0x${hex(task.b)}`
    case 'inv':
      return `0x${hex(task.a)} 的乘法逆元`
  }
}

export function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}
