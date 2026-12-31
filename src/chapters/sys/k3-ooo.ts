/**
 * K3 · 乱序执行 —— 你是一颗乱序发射、按序提交的 CPU。
 *
 * 四段流水线上的计算：
 *   0. 依赖检查：I2..I5 第一个源寄存器由前面哪条指令产生（无人写过写 0）
 *   1. 乱序完成：按序发射（第 i 条在第 i 拍），操作数就绪才可开始执行；
 *      写回周期 = 开始周期 + 延迟（mul 延迟由种子决定，其余 1）
 *   2. 按序提交：每拍最多提交一条，commit_i = max(完成周期, 上一条提交 + 1)
 *   3. 分支预测失败冲刷：预测不跳转、实际跳转 —— 冲刷分支之后已进入 ROB 的条目，
 *      并算出正确的跳转目标（分支下一条 PC + 有符号偏移）
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export type K3OpType = 'mul' | 'add' | 'sub' | 'xor'

export interface K3Instr {
  readonly id: number
  readonly op: K3OpType
  readonly rd: number
  readonly rs1: number
  readonly rs2: number
  readonly latency: number
  /** 按序发射：第 i 条在第 i 拍发射 */
  readonly issue: number
}

export interface K3State extends LabState {
  readonly mulLatency: number
  readonly instrs: readonly K3Instr[]
  readonly branchNextPc: number
  readonly branchOffset: number
  readonly speculativeIds: readonly number[]
  readonly deps: readonly number[] | null
  readonly completion: readonly number[] | null
  readonly commit: readonly number[] | null
  readonly squash: readonly number[] | null
  readonly target: number | null
}

export type K3Op =
  | { readonly kind: 'deps'; readonly values: readonly number[] }
  | { readonly kind: 'complete'; readonly values: readonly number[] }
  | { readonly kind: 'commit'; readonly values: readonly number[] }
  | { readonly kind: 'flush'; readonly squashed: readonly number[]; readonly target: number }

export const K3_PHASE_TITLES = ['依赖检查', '乱序完成', '按序提交', '冲刷'] as const

function producerIndex(instrs: readonly K3Instr[], index: number, reg: number): number {
  for (let j = index - 1; j >= 0; j--) {
    if ((instrs[j] as K3Instr).rd === reg) return j
  }
  return -1
}

/** I2..I5 的第一个源寄存器各自由哪条指令产生（1 起编号，无则 0） */
export function k3Deps(state: K3State): number[] {
  const values: number[] = []
  for (let i = 1; i < state.instrs.length; i++) {
    const instr = state.instrs[i] as K3Instr
    const producer = producerIndex(state.instrs, i, instr.rs1)
    values.push(producer < 0 ? 0 : (state.instrs[producer] as K3Instr).id)
  }
  return values
}

/** 每条指令的完成周期 */
export function k3Completion(state: K3State): number[] {
  const done: number[] = []
  for (let i = 0; i < state.instrs.length; i++) {
    const instr = state.instrs[i] as K3Instr
    let start = instr.issue
    for (const reg of [instr.rs1, instr.rs2]) {
      const producer = producerIndex(state.instrs, i, reg)
      if (producer >= 0) start = Math.max(start, (done[producer] as number) + 1)
    }
    done.push(start + instr.latency)
  }
  return done
}

/** 按序提交周期：每拍最多 1 条 */
export function k3Commit(state: K3State): number[] {
  const done = k3Completion(state)
  const commit: number[] = []
  for (let i = 0; i < done.length; i++) {
    const previous = i === 0 ? 0 : (commit[i - 1] as number)
    commit.push(Math.max(done[i] as number, previous + 1))
  }
  return commit
}

/** 分支目标 = 分支下一条 PC + 有符号偏移（32 位回绕） */
export function k3Target(state: K3State): number {
  return (state.branchNextPc + state.branchOffset) >>> 0
}

export function k3Squashed(state: K3State): number[] {
  return [...state.speculativeIds]
}

function makeState(seed: string): K3State {
  const rng = new Rng(`k3:${seed}`)
  const mulLatency = rng.pick([2, 3, 4] as const)
  const dependsOnMul = rng.nextInt(2) === 0
  const ops: readonly Exclude<K3OpType, 'mul'>[] = ['add', 'sub', 'xor']
  const instrs: K3Instr[] = [
    { id: 1, op: 'mul', rd: 4, rs1: 1, rs2: 2, latency: mulLatency, issue: 1 },
    { id: 2, op: rng.pick(ops), rd: 5, rs1: dependsOnMul ? 4 : 3, rs2: 1, latency: 1, issue: 2 },
    { id: 3, op: rng.pick(ops), rd: 6, rs1: 4, rs2: 5, latency: 1, issue: 3 },
    { id: 4, op: rng.pick(ops), rd: 7, rs1: 6, rs2: 2, latency: 1, issue: 4 },
    { id: 5, op: rng.pick(ops), rd: 3, rs1: 7, rs2: 1, latency: 1, issue: 5 },
  ]
  const younger = 2 + rng.nextInt(2)
  const speculativeIds = Array.from({ length: younger }, (_, index) => 3 + index)
  const branchOffset = rng.pick([-0x18, -0x20, -0x10, -0x24] as const)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    mulLatency,
    instrs,
    branchNextPc: 0x1008,
    branchOffset,
    speculativeIds,
    deps: null,
    completion: null,
    commit: null,
    squash: null,
    target: null,
  }
}

function sameList(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

export const k3Ooo: Machine<K3State, K3Op, void> = {
  id: 'sys.ooo',

  init(seed: string, _assist: AssistConfig): K3State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'deps' }]
    if (state.phase === 1) return [{ kind: 'complete' }]
    if (state.phase === 2) return [{ kind: 'commit' }]
    return [{ kind: 'flush' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) return { kind: 'deps', values: k3Deps(state) }
    if (state.phase === 1) return { kind: 'complete', values: k3Completion(state) }
    if (state.phase === 2) return { kind: 'commit', values: k3Commit(state) }
    return { kind: 'flush', squashed: k3Squashed(state), target: k3Target(state) }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'deps') return fail(state, '现在做依赖检查')
      const expected = k3Deps(state)
      if (op.values.length !== expected.length) {
        return fail(
          state,
          `要写 ${expected.length} 个数：I2..I5 各自的第一个源寄存器由哪条指令产生。`,
        )
      }
      for (let i = 0; i < expected.length; i++) {
        if (op.values[i] !== expected[i]) {
          const instr = state.instrs[i + 1] as K3Instr
          return fail(
            state,
            `I${instr.id} 的第一个源寄存器是 r${instr.rs1}：往前找最近一条 rd = r${instr.rs1} 的指令，写它的编号；没有（初始寄存器）写 0。`,
          )
        }
      }
      return ok({ ...state, deps: [...expected], phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'complete') return fail(state, '现在算每条指令的完成周期')
      const expected = k3Completion(state)
      if (op.values.length !== expected.length) {
        return fail(state, `要写 ${expected.length} 个完成周期，按 I1..I5 顺序。`)
      }
      for (let i = 0; i < expected.length; i++) {
        if (op.values[i] !== expected[i]) {
          const instr = state.instrs[i] as K3Instr
          return fail(
            state,
            `I${instr.id}：发射周期 ${instr.issue}，延迟 ${instr.latency}。开始执行 = max(发射周期, 每个源 producer 的完成周期 + 1)；完成 = 开始 + 延迟。`,
          )
        }
      }
      return ok({ ...state, completion: [...expected], phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'commit') return fail(state, '现在算按序提交周期')
      const expected = k3Commit(state)
      if (op.values.length !== expected.length) {
        return fail(state, `要写 ${expected.length} 个提交周期，按 I1..I5 顺序。`)
      }
      for (let i = 0; i < expected.length; i++) {
        if (op.values[i] !== expected[i]) {
          return fail(
            state,
            `I${i + 1}：完成周期是 ${expected[i] === undefined ? '' : (k3Completion(state)[i] as number)} 吗？按序提交每拍最多提交 1 条：commit_i = max(完成周期, 上一条提交周期 + 1)。`,
          )
        }
      }
      return ok({ ...state, commit: [...expected], phase: 3 })
    }

    if (op.kind !== 'flush') return fail(state, '现在处理分支预测失败冲刷')
    const squashed = k3Squashed(state)
    if (!sameList(op.squashed, squashed)) {
      return fail(
        state,
        `分支是 I2（ROB 里第 2 项）。预测不跳转，实际跳转了：所有比它年轻的 ROB 条目都要冲刷（${state.speculativeIds.length} 条）。写出被冲刷的条目编号。`,
      )
    }
    if (op.target !== k3Target(state)) {
      return fail(
        state,
        `分支指令在 0x1004，下一条 PC = 0x${state.branchNextPc.toString(16)}；目标 = 下一条 PC + 有符号偏移（${state.branchOffset} = 0x${(state.branchOffset >>> 0).toString(16)} 回绕）。`,
      )
    }
    return ok({
      ...state,
      squash: [...squashed],
      target: op.target,
      finished: true,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeK3(state)
  },

  reference(state) {
    return referenceOf(k3Ooo, state)
  },
}

export function describeK3(state: K3State): LabView {
  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      { label: '当前状态', value: '5 条指令已按序发射，操作数靠寄存器重命名 + 保留站等待' },
      { label: '本步输入', value: '手写 I2..I5 第一个源寄存器各自的 producer 编号（无则 0）' },
      { label: '输出', value: '4 个编号' },
      { label: '状态怎么变', value: '往前找最近一条 rd = 该源寄存器的指令' },
    )
  } else if (state.phase === 1) {
    rule.push(
      {
        label: '当前状态',
        value: `按序发射：第 i 条在第 i 拍；mul 延迟 ${state.mulLatency}，其余 1`,
      },
      { label: '本步输入', value: '手写 I1..I5 的完成周期' },
      { label: '输出', value: '5 个周期' },
      { label: '状态怎么变', value: '开始 = max(发射, 源 producer 完成 + 1)；完成 = 开始 + 延迟' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `完成周期：${state.completion?.join(', ')}` },
      { label: '本步输入', value: '手写 I1..I5 的提交周期' },
      { label: '输出', value: '5 个周期' },
      {
        label: '状态怎么变',
        value: '每拍最多提交 1 条，按程序顺序：commit_i = max(完成, 上一条提交 + 1)',
      },
    )
  } else {
    rule.push(
      {
        label: '当前状态',
        value: `I2 是分支：位于 0x1004，预测不跳转，实际跳转，偏移 ${state.branchOffset}`,
      },
      { label: '本步输入', value: '手写要冲刷的 ROB 条目编号列表 + 正确的目标 PC' },
      { label: '输出', value: '一组编号 + 一个 32 位地址' },
      { label: '状态怎么变', value: '分支之后的年轻条目全部作废；目标 = 下一条 PC + 有符号偏移' },
    )
  }

  const ledger: LedgerRow[] = [
    { label: 'mul 延迟', value: `${state.mulLatency} 拍`, tone: 'observe' },
    ...(state.deps === null
      ? []
      : [{ label: 'I2..I5 首源 producer', value: state.deps.join(', '), tone: 'hand' as const }]),
    ...(state.completion === null
      ? []
      : [{ label: '完成周期', value: state.completion.join(', '), tone: 'hand' as const }]),
    ...(state.commit === null
      ? []
      : [{ label: '提交周期', value: state.commit.join(', '), tone: 'hand' as const }]),
    ...(state.squash === null
      ? []
      : [
          { label: '冲刷的 ROB 条目', value: state.squash.join(', '), tone: 'hand' as const },
          {
            label: '目标 PC',
            value: `0x${(state.target ?? 0).toString(16).padStart(4, '0')}`,
            tone: 'hand' as const,
          },
        ]),
  ]
  return {
    phase: Math.min(state.phase, 3),
    phases: [
      { title: '依赖检查', detail: '源寄存器由谁产生' },
      { title: '乱序完成', detail: '就绪即执行，长延迟晚写回' },
      { title: '按序提交', detail: 'ROB 头部依次退休' },
      { title: '分支冲刷', detail: '冲刷年轻条目并算目标' },
    ],
    rule,
    ledger,
    progress: { done: state.finished ? 4 : state.phase, total: 4 },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const K3_META: LabMeta = {
  id: 'k3',
  code: 'K3',
  title: '乱序执行',
  role: '你是一颗乱序发射、按序提交的 CPU',
  intro:
    '按序发射、操作数就绪即执行、按程序顺序提交、分支预测失败冲刷年轻条目。四段计算：依赖检查、完成周期、提交周期、冲刷与目标 PC。',
  minutes: 20,
  series: '系统底层',
}
