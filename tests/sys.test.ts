import { describe, expect, it } from 'vitest'
import {
  K0_VECTOR,
  k0DecodeGate,
  k0Frame,
  k0SyscallReturn,
  k0Trap,
} from '../src/chapters/sys/k0-trap'
import {
  K1_INSTR_COUNT,
  type K1State,
  k1Alu,
  k1ExpectedRetire,
  k1Pipeline,
  k1Result,
} from '../src/chapters/sys/k1-pipeline'
import { k2Alu, k2Expected, k2Forward, k2Hazard, k2MemoryAt } from '../src/chapters/sys/k2-hazard'
import { k3Commit, k3Completion, k3Deps, k3Ooo, k3Target } from '../src/chapters/sys/k3-ooo'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'

const SEEDS = ['sys-a', 'sys-b', 'sys-c', 'sys-d'] as const

describe('K0 · 陷入内核', () => {
  it('自动通关：查 IDT、压栈帧、syscall 返回、IRET', () => {
    for (const seed of SEEDS) {
      const start = k0Trap.init(seed, ASSIST_GUIDED)
      const run = runToEnd(k0Trap, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(4)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      const gate = k0DecodeGate(start.gateRaw)
      expect(end?.gate).toEqual(gate)
      expect(end?.gateAddr).toBe(start.idtBase + K0_VECTOR * 8)
      expect(end?.gateAddr).toBe(0x8400)
      // 门描述符 8 字节里 selector 与 handler 与种子一致
      expect(start.gateRaw).toHaveLength(16)
      expect(Number.parseInt(start.gateRaw.slice(4, 8), 16)).toBe(
        ((gate.selector & 0xff) << 8) | (gate.selector >>> 8),
      )
      const frame = k0Frame(start)
      expect(end?.frame).toEqual(frame)
      expect(frame.newEsp).toBe(start.kernelEspTop - 20)
      expect(frame.pushed).toEqual([
        start.userSs,
        start.userEsp,
        start.eflags,
        start.userCs,
        start.userEip,
      ])
      expect(end?.syscallReturn).toBe(k0SyscallReturn(start))
      expect(end?.iret).toEqual({
        eip: start.userEip,
        esp: start.userEsp,
        kernelEsp: start.kernelEspTop,
      })
    }
  })

  it('门地址 / selector / handler / 栈帧顺序 / syscall 值 / IRET 写错都会被拒', () => {
    const state = k0Trap.init('sys-a', ASSIST_GUIDED)
    const gate = k0DecodeGate(state.gateRaw)
    expect(
      k0Trap.step(state, {
        kind: 'idt',
        gateAddr: 0x8408,
        selector: gate.selector,
        handler: gate.handler,
      }).ok,
    ).toBe(false)
    expect(
      k0Trap.step(state, {
        kind: 'idt',
        gateAddr: 0x8400,
        selector: gate.selector ^ 1,
        handler: gate.handler,
      }).ok,
    ).toBe(false)
    expect(
      k0Trap.step(state, { kind: 'idt', gateAddr: 0x8400, selector: gate.selector, handler: 0 }).ok,
    ).toBe(false)
    const idt = k0Trap.step(state, {
      kind: 'idt',
      gateAddr: 0x8400,
      selector: gate.selector,
      handler: gate.handler,
    })
    if (!idt.ok) throw new Error('idt')
    const frame = k0Frame(state)
    // 顺序写反（把 EIP 放第一个）应被拒
    expect(
      k0Trap.step(idt.state, {
        kind: 'frame',
        newEsp: frame.newEsp,
        slots: [...frame.pushed].reverse(),
      }).ok,
    ).toBe(false)
    const framed = k0Trap.step(idt.state, {
      kind: 'frame',
      newEsp: frame.newEsp,
      slots: frame.pushed,
    })
    if (!framed.ok) throw new Error('frame')
    expect(k0Trap.step(framed.state, { kind: 'syscall', value: 0xdead }).ok).toBe(false)
    const called = k0Trap.step(framed.state, {
      kind: 'syscall',
      value: k0SyscallReturn(state),
    })
    if (!called.ok) throw new Error('syscall')
    expect(
      k0Trap.step(called.state, {
        kind: 'iret',
        eip: state.userEip,
        esp: 0,
        kernelEsp: state.kernelEspTop,
      }).ok,
    ).toBe(false)
  })
})

describe('K1 · 五级流水线', () => {
  it('自动通关：逐拍退休，终局寄存器等于顺序执行', () => {
    for (const seed of SEEDS) {
      const start = k1Pipeline.init(seed, ASSIST_GUIDED)
      const run = runToEnd(k1Pipeline, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(K1_INSTR_COUNT + 5)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.retired).toEqual([1, 2, 3, 4, 5])
      // 前 5 拍是填充，退休号都是 0
      const retireIds = run.ops.map((op) => (op.kind === 'cycle' ? op.retireId : -1))
      expect(retireIds).toEqual([0, 0, 0, 0, 0, 1, 2, 3, 4, 5])
      // 终局寄存器 = 按程序顺序执行
      const regs = [...start.initRegs]
      for (const instr of start.instrs) {
        const value = k1Alu(instr.op, start.initRegs[instr.rs] as number, instr.imm)
        expect(k1Result(start, instr)).toBe(value)
        regs[instr.rd] = value
      }
      expect(end?.regs).toEqual(regs)
    }
  })

  it('退休号 / 写回值写错都会被拒', () => {
    const state = k1Pipeline.init('sys-a', ASSIST_GUIDED)
    const expected = k1ExpectedRetire(state)
    expect(k1Pipeline.step(state, { kind: 'cycle', retireId: 1, value: 0 }).ok).toBe(false)
    const first = k1Pipeline.step(state, {
      kind: 'cycle',
      retireId: expected.retireId,
      value: expected.value,
    })
    if (!first.ok) throw new Error('cycle')
    // 推进到第一条指令到达 WB
    let current: K1State = first.state
    while (k1ExpectedRetire(current).retireId === 0) {
      const step = k1Pipeline.step(current, { kind: 'cycle', retireId: 0, value: 0 })
      if (!step.ok) throw new Error('bubble')
      current = step.state
    }
    const retire = k1ExpectedRetire(current)
    expect(retire.retireId).toBe(1)
    const wrongValue = k1Pipeline.step(current, {
      kind: 'cycle',
      retireId: retire.retireId,
      value: retire.value + 1,
    })
    expect(wrongValue.ok).toBe(false)
  })
})

describe('K2 · 冒险与转发', () => {
  it('自动通关：load-use 恰好 stall 一次，终局寄存器等于顺序执行', () => {
    for (const seed of SEEDS) {
      const start = k2Hazard.init(seed, ASSIST_GUIDED)
      const run = runToEnd(k2Hazard, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(run.ops).toHaveLength(9)
      const stalls = run.ops.filter((op) => op.kind === 'cycle' && op.stall === 1)
      expect(stalls).toHaveLength(1)
      // 顺序执行
      const regs = [...start.initRegs]
      const loaded = k2MemoryAt(start, start.initRegs[0] as number)
      regs[4] = loaded
      regs[5] = k2Alu(
        start.instrs[1]?.op === 'add' || start.instrs[1]?.op === 'sub' ? start.instrs[1].op : 'xor',
        loaded,
        start.initRegs[1] as number,
      )
      for (let i = 2; i < start.instrs.length; i++) {
        const instr = start.instrs[i]
        if (!instr || instr.op === 'lw') continue
        regs[instr.rd] = k2Alu(instr.op, regs[instr.rs1] as number, regs[instr.rs2] as number)
      }
      expect(end?.regs).toEqual(regs)
      expect(end?.regs[4]).toBe(loaded)
    }
  })

  it('转发值写错、该 stall 不 stall 都会被拒', () => {
    const state = k2Hazard.init('sys-a', ASSIST_GUIDED)
    // 第 1 拍：空泡
    let current = state
    for (let i = 0; i < 2; i++) {
      const expected = k2Expected(current)
      const step = k2Hazard.step(current, { kind: 'cycle', ...expected })
      if (!step.ok) throw new Error('fill')
      current = step.state
    }
    // 此时 EX 是 lw
    const expected = k2Expected(current)
    expect(expected.exId).toBe(1)
    expect(expected.a).toBe(state.initRegs[0])
    const wrongA = k2Hazard.step(current, { kind: 'cycle', ...expected, a: expected.a + 1 })
    expect(wrongA.ok).toBe(false)
    const wrongStall = k2Hazard.step(current, { kind: 'cycle', ...expected, stall: 0 })
    expect(wrongStall.ok).toBe(false)
    const next = k2Hazard.step(current, { kind: 'cycle', ...expected })
    expect(next.ok).toBe(true)
    if (next.ok) expect(next.state.idex).toBeNull()
    // 转发函数在 EX/MEM 优先于寄存器堆
    expect(k2Forward(current, 4)).toBe(state.regs[4])
  })
})

describe('K3 · 乱序执行', () => {
  it('自动通关：依赖、完成、提交、冲刷目标都与纯函数一致', () => {
    for (const seed of SEEDS) {
      const start = k3Ooo.init(seed, ASSIST_GUIDED)
      const run = runToEnd(k3Ooo, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(4)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.deps).toEqual(k3Deps(start))
      expect(end?.completion).toEqual(k3Completion(start))
      expect(end?.commit).toEqual(k3Commit(start))
      expect(end?.squash).toEqual(start.speculativeIds)
      expect(end?.target).toBe(k3Target(start))
      expect(end?.target).toBe((0x1008 + start.branchOffset) >>> 0)
      // 提交按序且每拍最多 1 条；提交不会早于完成
      const commit = k3Commit(start)
      const completion = k3Completion(start)
      for (let i = 0; i < commit.length; i++) {
        expect(commit[i] as number).toBeGreaterThanOrEqual(completion[i] as number)
        if (i > 0) expect(commit[i] as number).toBeGreaterThan(commit[i - 1] as number)
      }
    }
  })

  it('依赖 / 完成 / 提交 / 冲刷写错都会被拒', () => {
    let state = k3Ooo.init('sys-a', ASSIST_GUIDED)
    const deps = k3Deps(state)
    expect(k3Ooo.step(state, { kind: 'deps', values: deps.map(() => 0) }).ok).toBe(false)
    const d = k3Ooo.step(state, { kind: 'deps', values: deps })
    if (!d.ok) throw new Error('deps')
    state = d.state
    const completion = k3Completion(state)
    expect(k3Ooo.step(state, { kind: 'complete', values: completion.map((v) => v + 1) }).ok).toBe(
      false,
    )
    const c = k3Ooo.step(state, { kind: 'complete', values: completion })
    if (!c.ok) throw new Error('complete')
    state = c.state
    const commit = k3Commit(state)
    expect(k3Ooo.step(state, { kind: 'commit', values: commit.map((_, i) => i + 1) }).ok).toBe(
      false,
    )
    const m = k3Ooo.step(state, { kind: 'commit', values: commit })
    if (!m.ok) throw new Error('commit')
    state = m.state
    expect(k3Ooo.step(state, { kind: 'flush', squashed: [3], target: k3Target(state) }).ok).toBe(
      false,
    )
    expect(
      k3Ooo.step(state, { kind: 'flush', squashed: state.speculativeIds, target: 0x1008 }).ok,
    ).toBe(false)
  })

  it('mul 延迟越大，完成与提交越晚', () => {
    const seeds = Array.from({ length: 12 }, (_, index) => `k3-${index}`)
    const latencies = new Set<number>()
    for (const seed of seeds) {
      const state = k3Ooo.init(seed, ASSIST_GUIDED)
      latencies.add(state.mulLatency)
      const completion = k3Completion(state)
      expect(completion).toHaveLength(5)
      expect(completion[0]).toBe(1 + state.mulLatency)
      expect(completion.every((value) => value > 0)).toBe(true)
    }
    expect(latencies.size).toBeGreaterThan(1)
  })
})
