/**
 * K1 · 五级流水线 —— 你是一颗 5 级顺序流水线的控制单元。
 *
 * 每个周期：处于 WB 的指令退休并写回寄存器，然后整条流水线前进一级
 * （MEM→WB、EX→MEM、ID→EX、IF→ID、IF 取指下一条）。
 * 程序由 5 条互不依赖的指令组成（源寄存器只用初始的 r0..r3），
 * 玩家要逐周期写出：退休的是哪条指令（空泡填 0）、写回值是多少（空泡填 0000）。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export const K1_INSTR_COUNT = 5
export const K1_REG_COUNT = 8

export type K1AluOp = 'add' | 'sub' | 'xor' | 'and'
export const K1_OP_LABEL: Record<K1AluOp, string> = {
  add: 'add',
  sub: 'sub',
  xor: 'xor',
  and: 'and',
}

export interface K1Instr {
  readonly id: number
  readonly op: K1AluOp
  readonly rd: number
  readonly rs: number
  readonly imm: number
}

export function k1Alu(op: K1AluOp, a: number, b: number): number {
  if (op === 'add') return (a + b) & 0xffff
  if (op === 'sub') return (a - b) & 0xffff
  if (op === 'xor') return (a ^ b) & 0xffff
  return a & b
}

export function k1Result(state: K1State, instr: K1Instr): number {
  return k1Alu(instr.op, state.initRegs[instr.rs] as number, instr.imm)
}

export interface K1State extends LabState {
  readonly initRegs: readonly number[]
  readonly instrs: readonly K1Instr[]
  readonly regs: readonly number[]
  readonly ifStage: number | null
  readonly idStage: number | null
  readonly exStage: number | null
  readonly memStage: number | null
  readonly wbStage: number | null
  readonly nextFetch: number
  readonly retired: readonly number[]
  readonly cycle: number
}

export type K1Op = { readonly kind: 'cycle'; readonly retireId: number; readonly value: number }

export const K1_PHASE_TITLES = ['IF', 'ID', 'EX', 'MEM', 'WB'] as const

export function k1Instr(state: K1State, id: number): K1Instr | null {
  return state.instrs.find((instr) => instr.id === id) ?? null
}

/** 当前周期 WB 里的指令号（0 表示空泡）与它要写回的值 */
export function k1ExpectedRetire(state: K1State): { retireId: number; value: number } {
  const id = state.wbStage ?? 0
  if (id === 0) return { retireId: 0, value: 0 }
  const instr = k1Instr(state, id)
  return { retireId: id, value: instr ? k1Result(state, instr) : 0 }
}

function makeState(seed: string): K1State {
  const rng = new Rng(`k1:${seed}`)
  const initRegs = [
    20 + rng.nextInt(60),
    20 + rng.nextInt(60),
    20 + rng.nextInt(60),
    20 + rng.nextInt(60),
    0,
    0,
    0,
    0,
  ]
  const ops: readonly K1AluOp[] = ['add', 'sub', 'xor', 'and']
  const instrs: K1Instr[] = Array.from({ length: K1_INSTR_COUNT }, (_, index) => ({
    id: index + 1,
    op: rng.pick(ops),
    rd: 4 + (index % 4),
    rs: rng.nextInt(4),
    imm: 1 + rng.nextInt(15),
  }))
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    initRegs,
    instrs,
    regs: initRegs,
    ifStage: null,
    idStage: null,
    exStage: null,
    memStage: null,
    wbStage: null,
    nextFetch: 0,
    retired: [],
    cycle: 0,
  }
}

export const k1Pipeline: Machine<K1State, K1Op, void> = {
  id: 'sys.pipeline',

  init(seed: string, _assist: AssistConfig): K1State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    return [{ kind: 'cycle' }]
  },

  expected(state) {
    if (state.finished) return null
    const expected = k1ExpectedRetire(state)
    return { kind: 'cycle', retireId: expected.retireId, value: expected.value }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')
    if (op.kind !== 'cycle') return fail(state, '现在要输出这个周期的退休信息')

    const expected = k1ExpectedRetire(state)
    if (op.retireId !== expected.retireId) {
      return fail(
        state,
        expected.retireId === 0
          ? '这个周期 WB 里是空泡（流水线还在填充或已经排空）：retireId 填 0、写回值填 0000。'
          : '看当前 WB 级里是哪条指令：它在第一个周期退休。数一数从 IF 进入一直到 WB 走了几拍。',
      )
    }
    if (expected.retireId !== 0 && op.value !== expected.value) {
      const instr = expected.retireId === 0 ? null : k1Instr(state, expected.retireId)
      if (!instr) return fail(state, '找不到这条指令')
      return fail(
        state,
        `第 ${instr.id} 条指令：${K1_OP_LABEL[instr.op]} r${instr.rd}, r${instr.rs}, ${instr.imm}。源 r${instr.rs} 的初始值是 ${state.initRegs[instr.rs]}，算完写回值（16 位，十六进制）。`,
      )
    }

    const retiring = expected.retireId
    const regs = [...state.regs]
    if (retiring !== 0) {
      const instr = k1Instr(state, retiring)
      if (instr) regs[instr.rd] = expected.value
    }
    const fetched =
      state.nextFetch < state.instrs.length ? (state.instrs[state.nextFetch] as K1Instr).id : null
    const nextFetch = state.nextFetch + (fetched === null ? 0 : 1)
    const ifStage = fetched
    const idStage = state.ifStage
    const exStage = state.idStage
    const memStage = state.exStage
    const wbStage = state.memStage
    const retired = retiring === 0 ? state.retired : [...state.retired, retiring]
    const finished =
      retired.length === state.instrs.length &&
      ifStage === null &&
      idStage === null &&
      exStage === null &&
      memStage === null &&
      wbStage === null

    return ok({
      ...state,
      regs,
      ifStage,
      idStage,
      exStage,
      memStage,
      wbStage,
      nextFetch,
      retired,
      cycle: state.cycle + 1,
      finished,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeK1(state)
  },

  reference(state) {
    return referenceOf(k1Pipeline, state)
  },
}

export function describeK1(state: K1State): LabView {
  const expected = k1ExpectedRetire(state)
  const totalCycles = state.instrs.length + 5
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value: `第 ${state.cycle + 1} 拍 · WB = ${state.wbStage === null ? '空泡' : `I${state.wbStage}`}`,
    },
    {
      label: '本步输入',
      value: '手写本拍退休的指令号（空泡写 0）和写回值（4 位十六进制，空泡写 0000）',
    },
    {
      label: '输出',
      value: expected.retireId === 0 ? '空泡（不写寄存器）' : `I${expected.retireId} 退休`,
    },
    {
      label: '状态怎么变',
      value: '写回 → 流水线前进一级：WB←MEM←EX←ID←IF←取指下一条',
    },
  ]
  const stageRows: LedgerRow[] = [
    {
      label: '流水级 IF / ID / EX / MEM / WB',
      value: [state.ifStage, state.idStage, state.exStage, state.memStage, state.wbStage]
        .map((id) => (id === null ? '—' : `I${id}`))
        .join(' | '),
      tone: 'observe',
    },
    {
      label: '寄存器',
      value: state.regs
        .map((value, index) => `r${index}=${value.toString(16).padStart(4, '0')}`)
        .join(' '),
    },
    {
      label: '已退休',
      value: state.retired.length === 0 ? '—' : state.retired.map((id) => `I${id}`).join(' '),
    },
    { label: '拍数', value: `${state.cycle} / ${totalCycles}` },
  ]
  return {
    phase: 0,
    phases: [{ title: '五级流水线', detail: 'IF · ID · EX · MEM · WB 逐拍推进' }],
    rule,
    ledger: stageRows,
    progress: { done: state.retired.length, total: state.instrs.length },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const K1_META: LabMeta = {
  id: 'k1',
  code: 'K1',
  title: '五级流水线',
  role: '你是一颗 5 级顺序流水线的控制单元',
  intro:
    '5 条互不依赖的指令流过 IF/ID/EX/MEM/WB。每个周期写出 WB 里退休的指令号与它的写回值（自己按 ALU 规则算），空泡写 0。',
  minutes: 15,
  series: '系统底层',
}
