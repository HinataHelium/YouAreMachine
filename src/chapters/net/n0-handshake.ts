/**
 * N0 · 三次握手 —— 你是一台 TCP 端点。
 *
 * 种子给出双方的初始序号 ISN。玩家要亲手写出三个报文的 flags / seq / ack：
 *   SYN → SYN|ACK → ACK
 * 每个 SYN 消耗一个序号，所以确认号是 ISN + 1（32 位回绕）。
 * 握手完成后还要算出：客户端发完 3 字节数据后，服务端期望的下一个序号。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { flagNames, seqAdd, TCP_FLAG } from '../../domains/net'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface TcpSegment {
  readonly flags: number
  readonly seq: number
  readonly ack: number | null
}

export interface N0State extends LabState {
  readonly clientIsn: number
  readonly serverIsn: number
  readonly payloadBytes: number
  readonly segments: readonly TcpSegment[]
  readonly dataAck: number | null
}

export type N0Op =
  | {
      readonly kind: 'segment'
      readonly flags: number
      readonly seq: number
      readonly ack: number | null
    }
  | { readonly kind: 'dataAck'; readonly value: number }

export const N0_SYN = TCP_FLAG.SYN
export const N0_SYN_ACK = TCP_FLAG.SYN | TCP_FLAG.ACK
export const N0_ACK = TCP_FLAG.ACK

/** 三个阶段各自应该发出的报文 */
export function n0ExpectedSegment(state: N0State, phase = state.phase): TcpSegment {
  if (phase === 0) return { flags: N0_SYN, seq: state.clientIsn, ack: null }
  if (phase === 1) {
    return { flags: N0_SYN_ACK, seq: state.serverIsn, ack: seqAdd(state.clientIsn, 1) }
  }
  return {
    flags: N0_ACK,
    seq: seqAdd(state.clientIsn, 1),
    ack: seqAdd(state.serverIsn, 1),
  }
}

/** 握手后客户端发送 payloadBytes 字节，服务端期望的下一个序号 */
export function n0ExpectedDataAck(state: N0State): number {
  return seqAdd(state.clientIsn, 1 + state.payloadBytes)
}

export const N0_PHASE_TITLES = ['SYN', 'SYN-ACK', 'ACK', '数据确认'] as const

function makeState(seed: string): N0State {
  const rng = new Rng(`n0:${seed}`)
  const clientHigh = rng.nextU32() & 0xffff
  const serverHigh = rng.nextU32() & 0xffff
  // 低 16 位故意落在 0xFFFE / 0xFFFF：加 1 时要跨半字进位
  const clientIsn = ((clientHigh << 16) | 0xffff) >>> 0
  const serverIsn = ((serverHigh << 16) | 0xfffe) >>> 0
  const payloadBytes = 2 + rng.nextInt(6)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    clientIsn,
    serverIsn,
    payloadBytes,
    segments: [],
    dataAck: null,
  }
}

export const n0Handshake: Machine<N0State, N0Op, void> = {
  id: 'net.handshake',

  init(seed: string, _assist: AssistConfig): N0State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 3) return [{ kind: 'dataAck' }]
    return [{ kind: 'segment' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 3) return { kind: 'dataAck', value: n0ExpectedDataAck(state) }
    return { kind: 'segment', ...n0ExpectedSegment(state) }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase < 3) {
      if (op.kind !== 'segment') return fail(state, '现在要写一个 TCP 报文段')
      const expected = n0ExpectedSegment(state)
      if (op.flags !== expected.flags) {
        return fail(
          state,
          state.phase === 0
            ? 'SYN 段只置 SYN 位（0x02），不要带 ACK。'
            : state.phase === 1
              ? 'SYN-ACK 段要同时置 SYN(0x02) 和 ACK(0x10)，按位或在同一个 flags 里。'
              : '第三次握手只置 ACK 位（0x10）。',
        )
      }
      if (op.seq !== expected.seq) {
        return fail(
          state,
          state.phase === 0
            ? 'SYN 段的 seq 就是客户端初始序号 ISN。'
            : state.phase === 1
              ? 'SYN-ACK 的 seq 是服务端自己的初始序号 ISN。'
              : '客户端的 SYN 已经占掉一个序号：第三次握手的 seq = 客户端 ISN + 1（32 位回绕）。',
        )
      }
      if (op.ack !== expected.ack) {
        return fail(
          state,
          state.phase === 0
            ? 'SYN 段还没收到对端任何东西，ack 字段为空（填 0 并留空）。'
            : state.phase === 1
              ? 'ack = 客户端 ISN + 1：对端的 SYN 本身消耗一个序号。'
              : 'ack = 服务端 ISN + 1。',
        )
      }
      return ok({
        ...state,
        segments: [
          ...state.segments,
          { flags: expected.flags, seq: expected.seq, ack: expected.ack },
        ],
        phase: state.phase + 1,
      })
    }

    if (op.kind !== 'dataAck') return fail(state, '现在算数据确认号')
    if (op.value !== n0ExpectedDataAck(state)) {
      return fail(
        state,
        `握手时客户端已经用掉 1 个序号（SYN），再发 ${state.payloadBytes} 字节数据；服务端下一次期望的 seq = 客户端 ISN + 1 + ${state.payloadBytes}。`,
      )
    }
    return ok({ ...state, dataAck: op.value, finished: true })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeN0(state)
  },

  reference(state) {
    return referenceOf(n0Handshake, state)
  },
}

export function describeN0(state: N0State): LabView {
  const phases = [
    { title: 'SYN', detail: '客户端发起：flags + ISN' },
    { title: 'SYN-ACK', detail: '服务端确认并给出自己的 ISN' },
    { title: 'ACK', detail: '客户端确认服务端的 SYN' },
    { title: '数据确认', detail: '发数据后下一个期望序号' },
  ]
  const next = state.phase < 3 ? n0ExpectedSegment(state) : null
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value: state.finished
        ? '三次握手完成，数据已确认'
        : `正在写第 ${state.phase + 1} 段：${N0_PHASE_TITLES[state.phase]}`,
    },
    {
      label: '本步输入',
      value:
        state.phase === 3
          ? `手写服务端期望的下一个序号（数据 ${state.payloadBytes} 字节）`
          : '手写 flags（十六进制）、seq（8 位十六进制）、ack（8 位十六进制；SYN 段留空）',
    },
    {
      label: '输出',
      value: state.phase === 3 ? '32 位确认号' : `一个 ${flagNames(next?.flags ?? 0)} 报文段`,
    },
    {
      label: '状态怎么变',
      value: 'SYN 与 FIN 各消耗一个序号；确认号 = 对端 ISN + 已消耗的序号数（32 位回绕）',
    },
  ]
  const ledger: LedgerRow[] = [
    {
      label: '客户端 ISN',
      value: `0x${state.clientIsn.toString(16).padStart(8, '0')}`,
      tone: 'observe',
    },
    {
      label: '服务端 ISN',
      value: `0x${state.serverIsn.toString(16).padStart(8, '0')}`,
      tone: 'observe',
    },
    ...state.segments.map((segment, index) => ({
      label: `报文 ${index + 1}`,
      value: `${flagNames(segment.flags)} · seq=0x${segment.seq.toString(16).padStart(8, '0')}${
        segment.ack === null ? '' : ` · ack=0x${segment.ack.toString(16).padStart(8, '0')}`
      }`,
      tone: 'hand' as const,
    })),
    ...(state.dataAck === null
      ? []
      : [
          {
            label: '数据确认号',
            value: `0x${state.dataAck.toString(16).padStart(8, '0')}`,
            tone: 'hand' as const,
          },
        ]),
  ]
  const done = state.segments.length + (state.dataAck === null ? 0 : 1)
  return {
    phase: Math.min(state.phase, 3),
    phases,
    rule,
    ledger,
    progress: { done, total: 4 },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const N0_META: LabMeta = {
  id: 'n0',
  code: 'N0',
  title: '三次握手',
  role: '你是一台 TCP 端点',
  intro:
    '种子给出双方的初始序号。亲手写出 SYN、SYN-ACK、ACK 三个报文的 flags / seq / ack，再算发完数据后服务端期望的下一个序号。',
  minutes: 10,
  series: '网络世界',
}
