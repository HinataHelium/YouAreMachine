/**
 * N2 · TLS 1.3 握手 —— 你是一台 TLS 客户端。
 *
 * 玩家亲手做四件事：
 *   1. 组 ClientHello 记录头：0x16 | 0x0303 | 2 字节大端 length（= 握手头 4 + 体长）
 *   2. 把打乱的三张证书按 issuer → subject 串成链（根 → 中间 → 叶）
 *   3. 算叶子证书的剩余有效天数，并在 SAN 列表里找出与 host 相同的那一项
 *   4. 算 HKDF-Expand-Label 的 HkdfLabel 长度字段；派生与 HMAC 校验显式授权机器代做
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  ascii,
  bytesToHex,
  hkdfExpandLabel,
  hkdfLabelInfo,
  hmacSha256,
  sha256,
} from '../../domains/net'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export interface CertInfo {
  readonly subject: string
  readonly issuer: string
  readonly notBefore: number
  readonly notAfter: number
  /** 只对叶子证书有意义；其它证书为空数组 */
  readonly sans: readonly string[]
}

export interface N2State extends LabState {
  readonly host: string
  readonly handshakeDay: number
  readonly bodyLen: number
  /** 显示顺序（已打乱）的三张证书 */
  readonly certs: readonly CertInfo[]
  readonly handshakeSecret: readonly number[]
  readonly transcriptHash: readonly number[]
  readonly receivedFinished: readonly number[]
  readonly recordHeader: string | null
  readonly chainOrder: readonly number[] | null
  readonly daysLeft: number | null
  readonly sanIndex: number | null
  readonly hkdfLength: number | null
  readonly trafficSecret: readonly number[] | null
  readonly finishedOk: boolean | null
}

export type N2Op =
  | { readonly kind: 'clientHello'; readonly header: string }
  | { readonly kind: 'chainOrder'; readonly values: readonly number[] }
  | { readonly kind: 'checks'; readonly daysLeft: number; readonly sanIndex: number }
  | { readonly kind: 'hkdfLength'; readonly value: number }
  | { readonly kind: 'verifyFinished' }

export const N2_LABEL = 'c ap traffic'

/** ClientHello 记录头：type 0x16、legacy version 0x0303、2 字节大端 length */
export function n2Hello(state: N2State): { payloadLength: number; header: string } {
  const payloadLength = state.bodyLen + 4
  const hi = (payloadLength >>> 8) & 0xff
  const lo = payloadLength & 0xff
  return { payloadLength, header: `160303${bytesToHex([hi, lo])}` }
}

/** 显示列表里的根 → 中间 → 叶下标 */
export function n2ChainOrder(state: N2State): number[] {
  const root = state.certs.findIndex((cert) => cert.subject === cert.issuer)
  if (root < 0) return []
  const rootCert = state.certs[root] as CertInfo
  const inter = state.certs.findIndex(
    (cert, index) => index !== root && cert.issuer === rootCert.subject,
  )
  if (inter < 0) return []
  const interCert = state.certs[inter] as CertInfo
  const leaf = state.certs.findIndex(
    (cert, index) => index !== root && index !== inter && cert.issuer === interCert.subject,
  )
  if (leaf < 0) return []
  return [root, inter, leaf]
}

export function n2Leaf(state: N2State): CertInfo | null {
  const order = n2ChainOrder(state)
  const leafIndex = order[2]
  return leafIndex === undefined ? null : (state.certs[leafIndex] as CertInfo)
}

/** 叶子证书在 handshakeDay 的剩余有效天数 */
export function n2DaysLeft(state: N2State): number {
  const leaf = n2Leaf(state)
  return leaf === null ? 0 : leaf.notAfter - state.handshakeDay
}

/** 叶子 SAN 列表里与 host 完全相同的下标（没有则 -1） */
export function n2SanIndex(state: N2State): number {
  const leaf = n2Leaf(state)
  return leaf === null ? -1 : leaf.sans.indexOf(state.host)
}

/** HkdfLabel 的字节长度：2 + 1 + 6 + label 长 + 1 + context 长 = 10 + |label| + |context| */
export function n2HkdfLabelLength(state: N2State, label = N2_LABEL): number {
  return hkdfLabelInfo(label, state.transcriptHash, 32).length
}

export function n2TrafficSecret(state: N2State): number[] {
  return hkdfExpandLabel(state.handshakeSecret, N2_LABEL, state.transcriptHash, 32)
}

export const N2_PHASE_TITLES = [
  'ClientHello',
  '证书链',
  '证书检查',
  'HKDF 标签',
  'Finished',
] as const

function makeState(seed: string): N2State {
  const rng = new Rng(`n2:${seed}`)
  const host = rng.pick(['api.example.test', 'cdn.example.test', 'mail.example.test'] as const)
  const day0 = 18000 + rng.nextInt(1000)
  const handshakeDay = day0 + 500 + rng.nextInt(100)
  const leafNotAfter = handshakeDay + 30 + rng.nextInt(300)
  const bodyLen = rng.pick([148, 164, 180] as const)

  const sans = rng.shuffle([host, 'status.example.test', 'internal.example.test'])
  const canonical: CertInfo[] = [
    {
      subject: 'CN=Root CA',
      issuer: 'CN=Root CA',
      notBefore: day0,
      notAfter: day0 + 3650,
      sans: [],
    },
    {
      subject: 'CN=Example CA',
      issuer: 'CN=Root CA',
      notBefore: day0 + 100,
      notAfter: day0 + 2500,
      sans: [],
    },
    {
      subject: `CN=${host}`,
      issuer: 'CN=Example CA',
      notBefore: day0 + 400,
      notAfter: leafNotAfter,
      sans,
    },
  ]
  const certs = rng.shuffle(canonical)

  const handshakeSecret = Array.from(rng.bytes(32))
  const transcriptHash = sha256(ascii(`N2|${host}|${bodyLen}|${handshakeDay}`))
  const trafficSecret = hkdfExpandLabel(handshakeSecret, N2_LABEL, transcriptHash, 32)
  const finishedKey = hkdfExpandLabel(trafficSecret, 'finished', [], 32)
  const receivedFinished = hmacSha256(finishedKey, transcriptHash)

  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    host,
    handshakeDay,
    bodyLen,
    certs,
    handshakeSecret,
    transcriptHash,
    receivedFinished,
    recordHeader: null,
    chainOrder: null,
    daysLeft: null,
    sanIndex: null,
    hkdfLength: null,
    trafficSecret: null,
    finishedOk: null,
  }
}

export const n2Tls: Machine<N2State, N2Op, void> = {
  id: 'net.tls',

  init(seed: string, _assist: AssistConfig): N2State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'clientHello' }]
    if (state.phase === 1) return [{ kind: 'chainOrder' }]
    if (state.phase === 2) return [{ kind: 'checks' }]
    if (state.phase === 3) return [{ kind: 'hkdfLength' }]
    return [{ kind: 'verifyFinished' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) return { kind: 'clientHello', header: n2Hello(state).header }
    if (state.phase === 1) return { kind: 'chainOrder', values: n2ChainOrder(state) }
    if (state.phase === 2) {
      return { kind: 'checks', daysLeft: n2DaysLeft(state), sanIndex: n2SanIndex(state) }
    }
    if (state.phase === 3) return { kind: 'hkdfLength', value: n2HkdfLabelLength(state) }
    return { kind: 'verifyFinished' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'clientHello') return fail(state, '现在组 ClientHello 记录头')
      const expected = n2Hello(state)
      const actual = op.header.replace(/[^0-9a-fA-F]/g, '').toLowerCase()
      if (actual !== expected.header) {
        return fail(
          state,
          `记录头 5 字节：type = 0x16（handshake），legacy_record_version = 0x0303，再跟 2 字节大端的 length。length = 握手消息头 4 字节 + ClientHello 体 ${state.bodyLen} 字节。`,
        )
      }
      return ok({ ...state, recordHeader: expected.header, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'chainOrder') return fail(state, '现在把证书链排好')
      const expected = n2ChainOrder(state)
      const okOrder =
        op.values.length === 3 && op.values.every((value, index) => value === expected[index])
      if (!okOrder) {
        return fail(
          state,
          `用 issuer → subject 串：根证书的 issuer 等于自己的 subject；叶子证书的 subject 是 CN=${state.host}。填显示列表里的下标（3 个数：根 → 中间 → 叶）。`,
        )
      }
      return ok({ ...state, chainOrder: [...expected], phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'checks') return fail(state, '现在做证书检查')
      const expectedDays = n2DaysLeft(state)
      if (op.daysLeft !== expectedDays) {
        return fail(
          state,
          `剩余有效天数 = 叶子 notAfter − 握手当天（${state.handshakeDay}）。两个都是天序号，直接相减。`,
        )
      }
      const expectedSan = n2SanIndex(state)
      if (op.sanIndex !== expectedSan) {
        return fail(
          state,
          `在叶子证书的 SAN 列表里找与 host「${state.host}」完全相同的项，写它的下标（从 0 开始）；没有就写 -1。`,
        )
      }
      return ok({ ...state, daysLeft: op.daysLeft, sanIndex: op.sanIndex, phase: 3 })
    }

    if (state.phase === 3) {
      if (op.kind !== 'hkdfLength') return fail(state, '现在算 HkdfLabel 的 length 字段')
      if (op.value !== n2HkdfLabelLength(state)) {
        return fail(
          state,
          'HkdfLabel = uint16 length(2) || uint8 labelLen(1) || "tls13 "(6) + label || uint8 ctxLen(1) || context。这里 label 是 "c ap traffic"（12 字节）、context 是 SHA-256 的 32 字节；把总字节数算出来，填十六进制。',
        )
      }
      const secret = n2TrafficSecret(state)
      return ok({
        ...state,
        hkdfLength: op.value,
        trafficSecret: secret,
        phase: 4,
        delegated: state.delegated + 1,
      })
    }

    if (op.kind !== 'verifyFinished') return fail(state, '最后一步是让机器验证 Finished')
    const finishedKey = hkdfExpandLabel(state.trafficSecret ?? [], 'finished', [], 32)
    const mac = hmacSha256(finishedKey, state.transcriptHash)
    const matches =
      mac.length === state.receivedFinished.length &&
      mac.every((byte, index) => byte === state.receivedFinished[index])
    return ok({
      ...state,
      finishedOk: matches,
      finished: true,
      delegated: state.delegated + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeN2(state)
  },

  reference(state) {
    return referenceOf(n2Tls, state)
  },
}

export function describeN2(state: N2State): LabView {
  const phases = [
    { title: 'ClientHello', detail: '记录头 5 字节：类型 + 版本 + 长度' },
    { title: '证书链', detail: '按 issuer → subject 排根/中间/叶' },
    { title: '证书检查', detail: '剩余有效天数 + SAN 匹配' },
    { title: 'HKDF 标签', detail: '算 HkdfLabel 长度，机器派生密钥' },
    { title: 'Finished', detail: '机器算 HMAC 并比对' },
  ]
  const hello = n2Hello(state)
  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `TLS 1.3 客户端，目标 host = ${state.host}，ClientHello 体 ${state.bodyLen} 字节`,
      },
      { label: '本步输入', value: '手写记录头 10 位十六进制：16 0303 + length' },
      { label: '输出', value: '5 字节记录头' },
      { label: '状态怎么变', value: 'length = 握手头 4 字节 + 体长，2 字节大端' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: 'ServerHello 之后收到 3 张证书（顺序被打乱）' },
      { label: '本步输入', value: '手写 3 个下标：根 → 中间 → 叶' },
      { label: '输出', value: '证书链顺序' },
      { label: '状态怎么变', value: '父证书 subject = 子证书 issuer' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `握手当天 = 第 ${state.handshakeDay} 天；host = ${state.host}` },
      { label: '本步输入', value: '手写叶子剩余有效天数 + 匹配 host 的 SAN 下标' },
      { label: '输出', value: '两个整数' },
      { label: '状态怎么变', value: '天数 = notAfter − handshakeDay；SAN 没有匹配写 -1' },
    )
  } else if (state.phase === 3) {
    rule.push(
      {
        label: '当前状态',
        value: `label = "c ap traffic"，context = ${state.transcriptHash.length} 字节 transcript hash`,
      },
      { label: '本步输入', value: '手写 HkdfLabel 的 16 位 length 字段' },
      { label: '输出', value: '一个 16 位整数' },
      {
        label: '状态怎么变',
        value: '机器按 HKDF-Expand-Label 派生 32 字节 client app traffic secret（记 1 次代做）',
      },
    )
  } else {
    rule.push(
      { label: '当前状态', value: 'traffic secret 已派生' },
      { label: '本步输入', value: '授权机器计算 Finished 的 HMAC-SHA256 并比对' },
      { label: '输出', value: '校验结果' },
      { label: '状态怎么变', value: 'HKDF/HMAC 是机器规模运算，记 1 次代做' },
    )
  }

  const ledger: LedgerRow[] = [
    {
      label: 'ClientHello length',
      value: `${hello.payloadLength} 字节 = 0x${hello.payloadLength.toString(16).padStart(4, '0')}`,
      tone: 'observe',
    },
    { label: '目标 host', value: state.host, tone: 'observe' },
    ...(state.chainOrder === null
      ? []
      : [{ label: '证书链', value: state.chainOrder.join(' → '), tone: 'hand' as const }]),
    ...(state.daysLeft === null
      ? []
      : [
          { label: '叶子剩余天数', value: `${state.daysLeft} 天`, tone: 'hand' as const },
          { label: 'SAN 匹配下标', value: `${state.sanIndex}`, tone: 'hand' as const },
        ]),
    ...(state.hkdfLength === null
      ? []
      : [
          {
            label: 'HkdfLabel 长度',
            value: `${state.hkdfLength} 字节 = 0x${state.hkdfLength.toString(16).padStart(4, '0')}`,
            tone: 'hand' as const,
          },
        ]),
    ...(state.trafficSecret === null
      ? []
      : [
          {
            label: 'c ap traffic',
            value: `${bytesToHex(state.trafficSecret).slice(0, 16)}…（机器代做）`,
            tone: 'auto' as const,
          },
        ]),
    ...(state.finishedOk === null
      ? []
      : [
          {
            label: 'Finished HMAC',
            value: state.finishedOk ? '一致（机器代做）' : '不一致（机器代做）',
            tone: 'auto' as const,
          },
        ]),
  ]
  const done = Math.min(5, state.phase + (state.finished ? 1 : 0))
  return {
    phase: Math.min(state.phase, 4),
    phases,
    rule,
    ledger,
    progress: { done: state.finished ? 5 : done, total: 5 },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const N2_META: LabMeta = {
  id: 'n2',
  code: 'N2',
  title: 'TLS 1.3',
  role: '你是一台 TLS 客户端',
  intro:
    '组 ClientHello 记录头、把打乱的三张证书按 issuer→subject 排成链、算叶子剩余天数与 SAN 匹配、算 HkdfLabel 长度字段；HKDF 派生与 HMAC 校验显式授权机器代做并记账。',
  minutes: 20,
  series: '网络世界',
}
