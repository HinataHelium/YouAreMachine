/**
 * K0 · 陷入内核 —— 你是一颗要响应 int 0x80 的 CPU。
 *
 * 四段硬件动作，全部手算：
 *   0. 查 IDT：门描述符 8 字节，门地址 = idtBase + vector×8；
 *      从描述符里拆出 selector（高 2 位是 RPL）与 handler（低 16 位 + 高 16 位拼接成 32 位）
 *   1. 特权级切换压栈：CPU 把 SS、ESP、EFLAGS、CS、EIP 依次压进内核栈（5 个 4 字节 = 20）
 *   2. 系统调用返回：按 syscall 表算 EAX 的返回值
 *   3. IRET 弹栈：按相反顺序恢复，写回用户态 EIP / ESP，以及弹完后的内核栈指针
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export const K0_VECTOR = 0x80
export const K0_GATE_BYTES = 8
export const K0_FRAME_DWORDS = 5

export interface IdtGate {
  readonly selector: number
  readonly handler: number
}

export interface K0State extends LabState {
  readonly idtBase: number
  readonly gateRaw: string
  readonly userCs: number
  readonly userSs: number
  readonly userEsp: number
  readonly userEip: number
  readonly eflags: number
  readonly kernelEspTop: number
  readonly syscallNo: number
  readonly syscallArg: number
  readonly pid: number
  readonly oldBrk: number
  readonly gateAddr: number | null
  readonly gate: IdtGate | null
  readonly frame: {
    readonly newEsp: number
    readonly pushed: readonly number[]
  } | null
  readonly syscallReturn: number | null
  readonly iret: {
    readonly eip: number
    readonly esp: number
    readonly kernelEsp: number
  } | null
}

export type K0Op =
  | {
      readonly kind: 'idt'
      readonly gateAddr: number
      readonly selector: number
      readonly handler: number
    }
  | {
      readonly kind: 'frame'
      readonly newEsp: number
      readonly slots: readonly number[]
    }
  | { readonly kind: 'syscall'; readonly value: number }
  | {
      readonly kind: 'iret'
      readonly eip: number
      readonly esp: number
      readonly kernelEsp: number
    }

export const K0_PHASE_TITLES = ['查 IDT', '压栈切栈', 'syscall 返回', 'IRET'] as const

export function k0GateAddr(state: K0State): number {
  return (state.idtBase + K0_VECTOR * K0_GATE_BYTES) >>> 0
}

/** 从 8 字节门描述符拆 selector 与 handler */
export function k0DecodeGate(raw: string): IdtGate {
  const bytes = (raw.match(/../g) ?? []).map((part) => Number.parseInt(part, 16))
  const low = (bytes[0] ?? 0) | ((bytes[1] ?? 0) << 8)
  const selector = (bytes[2] ?? 0) | ((bytes[3] ?? 0) << 8)
  const high = (bytes[6] ?? 0) | ((bytes[7] ?? 0) << 8)
  return { selector, handler: ((high << 16) | low) >>> 0 }
}

export function k0Frame(state: K0State): { newEsp: number; pushed: readonly number[] } {
  return {
    newEsp: (state.kernelEspTop - K0_FRAME_DWORDS * 4) >>> 0,
    pushed: [state.userSs, state.userEsp, state.eflags, state.userCs, state.userEip],
  }
}

/** syscall 表：0x01 write → count；0x02 getpid → pid；0x03 close → 0；0x04 brk → 旧 brk */
export function k0SyscallReturn(state: K0State): number {
  if (state.syscallNo === 0x01) return state.syscallArg
  if (state.syscallNo === 0x02) return state.pid
  if (state.syscallNo === 0x03) return 0
  return state.oldBrk
}

export const K0_SYSCALL_TEXT =
  '0x01 write → 写入字节数；0x02 getpid → 当前 pid；0x03 close → 0；0x04 brk → 旧 brk'

function makeState(seed: string): K0State {
  const rng = new Rng(`k0:${seed}`)
  const idtBase = 0x8000
  const selector = rng.pick([0x0008, 0x0010, 0x0018] as const)
  const handler = 0x00090000 + (rng.nextInt(0xfff0) & 0xfff0) + 0x0a
  const low = handler & 0xffff
  const high = (handler >>> 16) & 0xffff
  const raw = [
    low & 0xff,
    (low >>> 8) & 0xff,
    selector & 0xff,
    (selector >>> 8) & 0xff,
    0x00,
    0x8e,
    high & 0xff,
    (high >>> 8) & 0xff,
  ]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    idtBase,
    gateRaw: raw,
    userCs: 0x001b,
    userSs: 0x0023,
    userEsp: 0x7000 + rng.nextInt(0x0f00),
    userEip: 0x1000 + rng.nextInt(0x0e00),
    eflags: 0x0202,
    kernelEspTop: 0x9000,
    syscallNo: rng.pick([0x01, 0x02, 0x03, 0x04] as const),
    syscallArg: 8 + rng.nextInt(120),
    pid: 0x0400 + rng.nextInt(0x03ff),
    oldBrk: 0x00500000 + rng.nextInt(0x0ff0) * 0x1000,
    gateAddr: null,
    gate: null,
    frame: null,
    syscallReturn: null,
    iret: null,
  }
}

export const k0Trap: Machine<K0State, K0Op, void> = {
  id: 'sys.trap',

  init(seed: string, _assist: AssistConfig): K0State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'idt' }]
    if (state.phase === 1) return [{ kind: 'frame' }]
    if (state.phase === 2) return [{ kind: 'syscall' }]
    return [{ kind: 'iret' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      const gate = k0DecodeGate(state.gateRaw)
      return {
        kind: 'idt',
        gateAddr: k0GateAddr(state),
        selector: gate.selector,
        handler: gate.handler,
      }
    }
    if (state.phase === 1) {
      const frame = k0Frame(state)
      return { kind: 'frame', newEsp: frame.newEsp, slots: frame.pushed }
    }
    if (state.phase === 2) return { kind: 'syscall', value: k0SyscallReturn(state) }
    return {
      kind: 'iret',
      eip: state.userEip,
      esp: state.userEsp,
      kernelEsp: state.kernelEspTop,
    }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'idt') return fail(state, '现在查 IDT')
      const gate = k0DecodeGate(state.gateRaw)
      if (op.gateAddr !== k0GateAddr(state)) {
        return fail(
          state,
          `门描述符每个 ${K0_GATE_BYTES} 字节；门地址 = IDT 基址 0x${state.idtBase.toString(16)} + 向量号 × ${K0_GATE_BYTES}。向量号是十六进制 0x${K0_VECTOR.toString(16)}。`,
        )
      }
      if (op.selector !== gate.selector) {
        return fail(state, 'selector 是描述符第 2、3 字节按小端拼成的 16 位值（低字节在前）。')
      }
      if (op.handler !== gate.handler) {
        return fail(
          state,
          'handler 由描述符里的 offset_low（第 0、1 字节小端）与 offset_high（第 6、7 字节小端）拼成：handler = high<<16 | low。',
        )
      }
      return ok({ ...state, gateAddr: op.gateAddr, gate, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'frame') return fail(state, '现在模拟压栈切栈')
      const expected = k0Frame(state)
      if (op.newEsp !== expected.newEsp) {
        return fail(
          state,
          `特权级切换要压 5 个 4 字节值（SS、ESP、EFLAGS、CS、EIP），栈向下长：newEsp = 内核栈顶 0x${state.kernelEspTop.toString(16)} − ${K0_FRAME_DWORDS * 4}。`,
        )
      }
      if (op.slots.length !== K0_FRAME_DWORDS) {
        return fail(state, `要写 ${K0_FRAME_DWORDS} 个压栈值：SS、ESP、EFLAGS、CS、EIP。`)
      }
      const names = ['SS', 'ESP', 'EFLAGS', 'CS', 'EIP']
      for (let i = 0; i < K0_FRAME_DWORDS; i++) {
        if (op.slots[i] !== expected.pushed[i]) {
          return fail(
            state,
            `第 ${i + 1} 个压栈值应该是 ${names[i]}（CPU 先压 SS，最后压 EIP，所以顺序是 SS → ESP → EFLAGS → CS → EIP）。`,
          )
        }
      }
      return ok({
        ...state,
        frame: { newEsp: expected.newEsp, pushed: [...expected.pushed] },
        phase: 2,
      })
    }

    if (state.phase === 2) {
      if (op.kind !== 'syscall') return fail(state, '现在算 syscall 返回的 EAX')
      const expected = k0SyscallReturn(state)
      if (op.value !== expected) {
        return fail(
          state,
          `按 syscall 表查 EAX 返回值：${K0_SYSCALL_TEXT}。这一次 eax = 0x${state.syscallNo.toString(16).padStart(2, '0')}。`,
        )
      }
      return ok({ ...state, syscallReturn: expected, phase: 3 })
    }

    if (op.kind !== 'iret') return fail(state, '现在写 IRET 的结果')
    if (op.eip !== state.userEip || op.esp !== state.userEsp) {
      return fail(
        state,
        'IRET 按压栈的相反顺序弹出：先 EIP，再 CS、EFLAGS，再 ESP、SS。所以回到用户态的 EIP、ESP 就是当时压进去的那两个值。',
      )
    }
    if (op.kernelEsp !== state.kernelEspTop) {
      return fail(
        state,
        `IRET 弹完 ${K0_FRAME_DWORDS} 个 4 字节值后，内核栈指针回到压栈前的位置 0x${state.kernelEspTop.toString(16)}。`,
      )
    }
    return ok({
      ...state,
      iret: { eip: op.eip, esp: op.esp, kernelEsp: op.kernelEsp },
      finished: true,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeK0(state)
  },

  reference(state) {
    return referenceOf(k0Trap, state)
  },
}

export function describeK0(state: K0State): LabView {
  const phases = [
    { title: '查 IDT', detail: '门地址 + 解 selector / handler' },
    { title: '压栈切栈', detail: 'SS ESP EFLAGS CS EIP 压进内核栈' },
    { title: 'syscall 返回', detail: '按号查表得 EAX' },
    { title: 'IRET', detail: '弹栈回用户态' },
  ]
  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `用户态执行 int 0x${K0_VECTOR.toString(16)}；IDT 基址 0x${state.idtBase.toString(16)}`,
      },
      { label: '本步输入', value: '手写门地址 + 从 8 字节门描述符拆出的 selector 与 handler' },
      { label: '输出', value: '3 个十六进制数' },
      { label: '状态怎么变', value: `门地址 = 基址 + 向量号 × ${K0_GATE_BYTES}` },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: '门是 ring0 中断门：要从用户栈切到内核栈' },
      { label: '本步输入', value: '手写 newEsp 与 5 个压栈值（SS、ESP、EFLAGS、CS、EIP）' },
      { label: '输出', value: '6 个 32 位值' },
      { label: '状态怎么变', value: 'CPU 往内核栈压 5 个 4 字节：newEsp = 栈顶 − 20' },
    )
  } else if (state.phase === 2) {
    rule.push(
      {
        label: '当前状态',
        value: `内核 eax = 0x${state.syscallNo.toString(16).padStart(2, '0')}；表：${K0_SYSCALL_TEXT}`,
      },
      { label: '本步输入', value: '手写系统调用返回后的 EAX' },
      { label: '输出', value: '一个 32 位返回码' },
      { label: '状态怎么变', value: '内核 handler 把返回值写进保存的 EAX' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: '内核 handler 执行完，准备 IRET' },
      { label: '本步输入', value: '手写 IRET 后的 EIP、ESP、内核栈指针' },
      { label: '输出', value: '3 个 32 位值' },
      { label: '状态怎么变', value: '逆序弹出 EIP、CS、EFLAGS、ESP、SS；内核栈指针回到压栈前' },
    )
  }
  const hex = (value: number) => value.toString(16).padStart(8, '0')
  const ledger: LedgerRow[] = [
    { label: '门描述符（8 字节）', value: state.gateRaw, tone: 'observe' },
    ...(state.gateAddr === null
      ? []
      : [
          {
            label: 'IDT 门',
            value: `0x${hex(state.gateAddr)} → selector 0x${state.gate?.selector.toString(16).padStart(4, '0')} · handler 0x${hex(state.gate?.handler ?? 0)}`,
            tone: 'hand' as const,
          },
        ]),
    ...(state.frame === null
      ? []
      : [
          {
            label: '内核栈帧',
            value: `esp 0x${hex(state.frame.newEsp)} · [${state.frame.pushed.map((v) => `0x${hex(v)}`).join(', ')}]`,
            tone: 'hand' as const,
          },
        ]),
    ...(state.syscallReturn === null
      ? []
      : [
          {
            label: 'syscall 返回',
            value: `EAX = 0x${hex(state.syscallReturn)}`,
            tone: 'hand' as const,
          },
        ]),
    ...(state.iret === null
      ? []
      : [
          {
            label: 'IRET',
            value: `EIP 0x${hex(state.iret.eip)} · ESP 0x${hex(state.iret.esp)} · kesp 0x${hex(state.iret.kernelEsp)}`,
            tone: 'hand' as const,
          },
        ]),
  ]
  return {
    phase: Math.min(state.phase, 3),
    phases,
    rule,
    ledger,
    progress: { done: state.finished ? 4 : state.phase, total: 4 },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const K0_META: LabMeta = {
  id: 'k0',
  code: 'K0',
  title: '陷入内核',
  role: '你是一颗要响应 int 0x80 的 CPU',
  intro:
    '查 IDT 门描述符、把 5 个寄存器压进内核栈切栈、按 syscall 表算返回值、IRET 弹栈回用户态。每一步都手算。',
  minutes: 15,
  series: '系统底层',
}
