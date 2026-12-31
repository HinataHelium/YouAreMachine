/**
 * N1 · 四次挥手 —— 你是一台要关连接的主机。
 *
 * TCP 是全双工的，两个方向要各自关：FIN → ACK → FIN(+数据) → ACK。
 * FIN 本身也消耗一个序号，所以服务端 FIN 带 3 字节数据时，客户端的确认号是
 *   s_seq + 3 + 1
 * 最后客户端进 TIME_WAIT，计时器是 2×MSL。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { flagNames, seqAdd, TCP_FLAG } from '../../domains/net'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'
import type { TcpSegment } from './n0-handshake'

export interface N1State extends LabState {
  readonly clientSeq: number
  readonly serverSeq: number
  readonly payloadBytes: number
  readonly msl: number
  readonly segments: readonly TcpSegment[]
  readonly timer: number | null
}

export type N1Op =
  | {
      readonly kind: 'segment'
      readonly flags: number
      readonly seq: number
      readonly ack: number | null
    }
  | { readonly kind: 'timer'; readonly value: number }

export const N1_FIN_ACK = TCP_FLAG.FIN | TCP_FLAG.ACK
export const N1_ACK = TCP_FLAG.ACK
export const N1_PHASE_TITLES = ['FIN', 'ACK', 'FIN+数据', 'ACK', '2MSL'] as const

/** 四次挥手每个阶段的报文 */
export function n1ExpectedSegment(state: N1State, phase = state.phase): TcpSegment {
  if (phase === 0) {
    return { flags: N1_FIN_ACK, seq: state.clientSeq, ack: state.serverSeq }
  }
  if (phase === 1) {
    return { flags: N1_ACK, seq: state.serverSeq, ack: seqAdd(state.clientSeq, 1) }
  }
  if (phase === 2) {
    return { flags: N1_FIN_ACK, seq: state.serverSeq, ack: seqAdd(state.clientSeq, 1) }
  }
  return {
    flags: N1_ACK,
    seq: seqAdd(state.clientSeq, 1),
    ack: seqAdd(state.serverSeq, state.payloadBytes + 1),
  }
}

export function n1ExpectedTimer(state: N1State): number {
  return 2 * state.msl
}

function makeState(seed: string): N1State {
  const rng = new Rng(`n1:${seed}`)
  const clientHigh = rng.nextU32() & 0xffff
  const serverHigh = rng.nextU32() & 0xffff
  const clientSeq = ((clientHigh << 16) | 0xffff) >>> 0
  const serverSeq = ((serverHigh << 16) | 0xfffd) >>> 0
  const payloadBytes = rng.pick([0, 4, 7] as const)
  const msl = rng.pick([30, 60, 120] as const)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    clientSeq,
    serverSeq,
    payloadBytes,
    msl,
    segments: [],
    timer: null,
  }
}

export const n1Teardown: Machine<N1State, N1Op, void> = {
  id: 'net.teardown',

  init(seed: string, _assist: AssistConfig): N1State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 4) return [{ kind: 'timer' }]
    return [{ kind: 'segment' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 4) return { kind: 'timer', value: n1ExpectedTimer(state) }
    return { kind: 'segment', ...n1ExpectedSegment(state) }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase < 4) {
      if (op.kind !== 'segment') return fail(state, '现在要写一个挥手报文段')
      const expected = n1ExpectedSegment(state)
      if (op.flags !== expected.flags) {
        return fail(
          state,
          state.phase === 1 || state.phase === 3
            ? '中间这两次只是确认：只置 ACK 位（0x10）。'
            : '主动关闭方与服务端的 FIN 段都要同时带 ACK：FIN(0x01) | ACK(0x10)。',
        )
      }
      if (op.seq !== expected.seq) {
        return fail(
          state,
          state.phase === 0
            ? '主动关闭方的 FIN 用自己当前的 seq。'
            : state.phase === 2
              ? '服务端在这里发 FIN 和数据，seq 仍是它自己当前的序号；数据会占序号，但 seq 起点不变。'
              : state.phase === 1
                ? '服务端的 ACK 用服务端当前序号。'
                : '客户端发过 FIN 后，自己的下一个序号是 ISN + 1。',
        )
      }
      if (op.ack !== expected.ack) {
        return fail(
          state,
          state.phase === 0
            ? '第一次挥手的 ack 是对端当前序号。'
            : state.phase === 1 || state.phase === 2
              ? '客户端的 FIN 消耗 1 个序号：ack = 客户端当前序号 + 1（32 位回绕）。'
              : `服务端这一段带了 ${state.payloadBytes} 字节数据，再加上 FIN 自己占 1 个序号：ack = 服务端序号 + ${state.payloadBytes} + 1。`,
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

    if (op.kind !== 'timer') return fail(state, '现在算 TIME_WAIT 的计时器')
    if (op.value !== n1ExpectedTimer(state)) {
      return fail(state, `TIME_WAIT 等 2 倍 MSL；这一题 MSL = ${state.msl} 秒。`)
    }
    return ok({ ...state, timer: op.value, finished: true })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeN1(state)
  },

  reference(state) {
    return referenceOf(n1Teardown, state)
  },
}

export function describeN1(state: N1State): LabView {
  const phases = [
    { title: 'FIN', detail: '主动关闭方发 FIN（带 ACK）' },
    { title: 'ACK', detail: '服务端确认，进入半关闭' },
    { title: 'FIN+数据', detail: '服务端发完剩余数据，再发 FIN' },
    { title: 'ACK', detail: '客户端确认，进入 TIME_WAIT' },
    { title: '2MSL', detail: 'TIME_WAIT 计时器 = 2×MSL' },
  ]
  const next = state.phase < 4 ? n1ExpectedSegment(state) : null
  const rule: RuleRow[] = [
    {
      label: '当前状态',
      value: state.finished
        ? '四次挥手完成，TIMER 关闭，双方 CLOSED'
        : `正在写第 ${state.phase + 1} 段：${N1_PHASE_TITLES[state.phase]}`,
    },
    {
      label: '本步输入',
      value:
        state.phase === 4
          ? `手写 TIME_WAIT 计时器秒数（MSL = ${state.msl} 秒）`
          : `手写 flags / seq / ack（服务端这段带 ${state.payloadBytes} 字节数据）`,
    },
    {
      label: '输出',
      value: state.phase === 4 ? '计时器秒数' : `一个 ${flagNames(next?.flags ?? 0)} 报文段`,
    },
    {
      label: '状态怎么变',
      value:
        'FIN 也消耗一个序号；半关闭期间服务端还能继续发数据；主动关闭方最后进 TIME_WAIT 等 2MSL',
    },
  ]
  const ledger: LedgerRow[] = [
    {
      label: '客户端当前序号',
      value: `0x${state.clientSeq.toString(16).padStart(8, '0')}`,
      tone: 'observe',
    },
    {
      label: '服务端当前序号',
      value: `0x${state.serverSeq.toString(16).padStart(8, '0')}`,
      tone: 'observe',
    },
    { label: '服务端待发数据', value: `${state.payloadBytes} 字节`, tone: 'observe' },
    ...state.segments.map((segment, index) => ({
      label: `报文 ${index + 1}`,
      value: `${flagNames(segment.flags)} · seq=0x${segment.seq.toString(16).padStart(8, '0')}${
        segment.ack === null ? '' : ` · ack=0x${segment.ack.toString(16).padStart(8, '0')}`
      }`,
      tone: 'hand' as const,
    })),
    ...(state.timer === null
      ? []
      : [{ label: 'TIME_WAIT', value: `${state.timer} 秒`, tone: 'hand' as const }]),
  ]
  const done = state.segments.length + (state.timer === null ? 0 : 1)
  return {
    phase: Math.min(state.phase, 4),
    phases,
    rule,
    ledger,
    progress: { done, total: 5 },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const N1_META: LabMeta = {
  id: 'n1',
  code: 'N1',
  title: '四次挥手',
  role: '你是一台要关闭全双工连接的主机',
  intro:
    '两个方向要分别关闭：FIN → ACK → FIN(+数据) → ACK。FIN 也占一个序号，服务端的 FIN 还捎带数据。最后算 TIME_WAIT 的 2MSL 计时器。',
  minutes: 12,
  series: '网络世界',
}
