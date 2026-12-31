/**
 * K2 · 冒险与转发 —— 你是一条 5 级流水线的冒险检测与转发单元。
 *
 * 每个周期玩家要做三件事：
 *   1. 给正在 EX 的指令执行转发：源操作数优先取 EX/MEM 的结果，
 *      其次是 MEM/WB 的结果，最后才读寄存器堆；写出转发后的 a、b。
 *   2. 检查 load-use 冒险：EX 是 lw，且 ID 里的指令马上要读它的目标寄存器 → 插一个空泡（stall = 1）。
 *   3. 写出 EX 级指令号（空泡写 0）与 stall。
 *
 * 程序：lw r4 ← mem[r0]；add r5, r4, r1；sub r6, r5, r2；xor r7, r6, r3。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export type K2Op2 = 'add' | 'sub' | 'xor'

export interface K2Instr {
  readonly id: number
  readonly op: 'lw' | K2Op2
  readonly rd: number
  readonly rs1: number
  readonly rs2: number
}

export interface K2Mem {
  readonly addr: number
  readonly value: number
}

export interface K2State extends LabState {
  readonly initRegs: readonly number[]
  readonly memory: readonly K2Mem[]
  readonly instrs: readonly K2Instr[]
  readonly regs: readonly number[]
  readonly ifid: number | null
  readonly idex: number | null
  readonly exmem: { readonly id: number; readonly result: number } | null
  readonly memwb: { readonly id: number; readonly result: number } | null
  readonly nextFetch: number
  readonly cycle: number
}

export type K2Op = {
  readonly kind: 'cycle'
  readonly exId: number
  readonly a: number
  readonly b: number
  readonly stall: number
}

export function k2Instr(state: K2State, id: number): K2Instr | null {
  return state.instrs.find((instr) => instr.id === id) ?? null
}

export function k2Reads(instr: K2Instr, reg: number): boolean {
  if (instr.op === 'lw') return instr.rs1 === reg
  return instr.rs1 === reg || instr.rs2 === reg
}

export function k2Alu(op: K2Op2, a: number, b: number): number {
  if (op === 'add') return a + b
  if (op === 'sub') return a - b
  return a ^ b
}

export function k2MemoryAt(state: K2State, addr: number): number {
  const slot = state.memory.find((entry) => entry.addr === addr)
  return slot?.value ?? 0
}

/** 转发后的源操作数 */
export function k2Forward(state: K2State, reg: number): number {
  if (state.exmem) {
    const producer = k2Instr(state, state.exmem.id)
    if (producer?.rd === reg) return state.exmem.result
  }
  if (state.memwb) {
    const producer = k2Instr(state, state.memwb.id)
    if (producer?.rd === reg) return state.memwb.result
  }
  return state.regs[reg] as number
}

/** 当前周期的期望动作：EX 级指令、转发后的 a/b、是否 stall */
export function k2Expected(state: K2State): {
  exId: number
  a: number
  b: number
  stall: number
} {
  if (state.idex === null) return { exId: 0, a: 0, b: 0, stall: 0 }
  const instr = k2Instr(state, state.idex) as K2Instr
  const a = k2Forward(state, instr.rs1)
  const b = instr.op === 'lw' ? 0 : k2Forward(state, instr.rs2)
  const dependent = state.ifid === null ? null : k2Instr(state, state.ifid)
  const stall = instr.op === 'lw' && dependent !== null && k2Reads(dependent, instr.rd) ? 1 : 0
  return { exId: instr.id, a, b, stall }
}

function makeState(seed: string): K2State {
  const rng = new Rng(`k2:${seed}`)
  const memory: K2Mem[] = [
    { addr: 0x10, value: 10 + rng.nextInt(20) },
    { addr: 0x11, value: 10 + rng.nextInt(20) },
    { addr: 0x12, value: 10 + rng.nextInt(20) },
    { addr: 0x13, value: 10 + rng.nextInt(20) },
  ]
  const ptr = 0x10 + rng.nextInt(4)
  const initRegs = [ptr, 1 + rng.nextInt(7), 1 + rng.nextInt(7), 1 + rng.nextInt(7), 0, 0, 0, 0]
  const ops: readonly K2Op2[] = ['add', 'sub', 'xor']
  const instrs: K2Instr[] = [
    { id: 1, op: 'lw', rd: 4, rs1: 0, rs2: 0 },
    { id: 2, op: rng.pick(ops), rd: 5, rs1: 4, rs2: 1 },
    { id: 3, op: rng.pick(ops), rd: 6, rs1: 5, rs2: 2 },
    { id: 4, op: rng.pick(ops), rd: 7, rs1: 6, rs2: 3 },
  ]
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    initRegs,
    memory,
    instrs,
    regs: initRegs,
    ifid: null,
    idex: null,
    exmem: null,
    memwb: null,
    nextFetch: 0,
    cycle: 0,
  }
}

export const k2Hazard: Machine<K2State, K2Op, void> = {
  id: 'sys.hazard',

  init(seed: string, _assist: AssistConfig): K2State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    return [{ kind: 'cycle' }]
  },

  expected(state) {
    if (state.finished) return null
    const expected = k2Expected(state)
    return { kind: 'cycle', ...expected }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')
    if (op.kind !== 'cycle') return fail(state, '现在要写这个周期的转发与冒险判断')

    const expected = k2Expected(state)
    if (op.exId !== expected.exId) {
      return fail(
        state,
        expected.exId === 0
          ? '这个周期 ID/EX 里是空泡：exId 填 0、a/b 填 0、stall 填 0。'
          : `ID/EX 级（正在 EX 执行）里是 I${expected.exId}，不是 ${op.exId}。`,
      )
    }
    if (expected.exId !== 0) {
      if (op.a !== expected.a) {
        return fail(
          state,
          `I${expected.exId} 的第一个源操作数是 r${k2Instr(state, expected.exId)?.rs1}。转发优先级：EX/MEM 里同号目标寄存器 → MEM/WB 里同号目标寄存器 → 寄存器堆。`,
        )
      }
      if (op.b !== expected.b) {
        const instr = k2Instr(state, expected.exId) as K2Instr
        return fail(
          state,
          instr.op === 'lw'
            ? 'lw 只有一个源操作数（基址），b 填 0。'
            : `I${expected.exId} 的第二个源操作数是 r${instr.rs2}，同样先看 EX/MEM、MEM/WB 有没有更新的值。`,
        )
      }
      if (op.stall !== expected.stall) {
        return fail(
          state,
          '只有 load-use 冒险才停顿：EX 是 lw，且 IF/ID 的下一条指令要读这个 lw 的目标寄存器 —— 此时插一个空泡（stall=1），其余情况 stall=0（ALU 结果可转发）。',
        )
      }
    }

    const exResult =
      expected.exId === 0
        ? null
        : (() => {
            const instr = k2Instr(state, expected.exId) as K2Instr
            const result =
              instr.op === 'lw'
                ? k2MemoryAt(state, expected.a)
                : k2Alu(instr.op, expected.a, expected.b)
            return { id: instr.id, result }
          })()

    const regs = [...state.regs]
    if (state.memwb) {
      const producer = k2Instr(state, state.memwb.id)
      if (producer) regs[producer.rd] = state.memwb.result
    }

    const newMemwb = state.exmem
    const newExmem = exResult
    let newIdex: number | null
    let newIfid: number | null
    let nextFetch = state.nextFetch
    if (expected.stall === 1) {
      newIdex = null
      newIfid = state.ifid
    } else {
      newIdex = state.ifid
      newIfid =
        state.nextFetch < state.instrs.length ? (state.instrs[state.nextFetch] as K2Instr).id : null
      if (newIfid !== null) nextFetch += 1
    }

    const finished =
      nextFetch === state.instrs.length &&
      newIfid === null &&
      newIdex === null &&
      newExmem === null &&
      newMemwb === null

    return ok({
      ...state,
      regs,
      ifid: newIfid,
      idex: newIdex,
      exmem: newExmem,
      memwb: newMemwb,
      nextFetch,
      cycle: state.cycle + 1,
      finished,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeK2(state)
  },

  reference(state) {
    return referenceOf(k2Hazard, state)
  },
}

export function describeK2(state: K2State): LabView {
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value: `第 ${state.cycle + 1} 拍 · ID/EX = ${state.idex === null ? '空泡' : `I${state.idex}`} · IF/ID = ${state.ifid === null ? '空泡' : `I${state.ifid}`}`,
    },
    {
      label: '本步输入',
      value: '手写 exId、转发后的 a 与 b（lw 的 b 写 0）、stall（0 或 1）',
    },
    { label: '输出', value: 'EX 级计算结果送进 EX/MEM；是否插空泡' },
    {
      label: '状态怎么变',
      value:
        '转发：EX/MEM → MEM/WB → 寄存器堆；load-use 冒险：EX 是 lw 且 IF/ID 读它的 rd → stall=1（ID/EX 清空、IF/ID 保持）',
    },
  ]
  const memText = state.memory
    .map((entry) => `mem[0x${entry.addr.toString(16)}]=${entry.value}`)
    .join(' ')
  const ledger: LedgerRow[] = [
    {
      label: '流水级',
      value: `IF/ID ${state.ifid === null ? '—' : `I${state.ifid}`} | ID/EX ${state.idex === null ? '—' : `I${state.idex}`} | EX/MEM ${state.exmem === null ? '—' : `I${state.exmem.id}=${state.exmem.result}`} | MEM/WB ${state.memwb === null ? '—' : `I${state.memwb.id}=${state.memwb.result}`}`,
      tone: 'observe',
    },
    {
      label: '寄存器',
      value: state.regs.map((value, index) => `r${index}=${value}`).join(' '),
    },
    { label: '内存', value: memText, tone: 'observe' },
    { label: '拍数', value: `${state.cycle}` },
  ]
  return {
    phase: 0,
    phases: [{ title: '冒险与转发', detail: '转发操作数、检测 load-use 停一拍的时机' }],
    rule,
    ledger,
    progress: { done: state.nextFetch, total: state.instrs.length },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const K2_META: LabMeta = {
  id: 'k2',
  code: 'K2',
  title: '冒险与转发',
  role: '你是一条 5 级流水线的冒险检测与转发单元',
  intro:
    '每周期写 EX 级指令号、两个转发后的源操作数、以及是否因 load-use 冒险插空泡。转发优先级 EX/MEM → MEM/WB → 寄存器堆。',
  minutes: 12,
  series: '系统底层',
}
