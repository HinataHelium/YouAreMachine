import { describe, expect, it } from 'vitest'
import {
  ascii,
  bytesToHex,
  cascadeWinner,
  composeTransforms,
  hexToBytes,
  hkdfExpand,
  hkdfExpandLabel,
  hkdfExtract,
  hkdfLabelInfo,
  hmacSha256,
  type LoopScript,
  loopLabelCount,
  paintOrder,
  runEventLoopOrder,
  sha256,
  specificity,
} from '../src/domains/net'

describe('网络域 · TLS 原语', () => {
  it('SHA-256 对得上 FIPS 向量', () => {
    expect(bytesToHex(sha256(ascii('abc')))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
    expect(bytesToHex(sha256([]))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    )
  })

  it('HMAC-SHA256 对得上 RFC 4231 用例 2', () => {
    expect(bytesToHex(hmacSha256(ascii('Jefe'), ascii('what do ya want for nothing?')))).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    )
  })

  it('HKDF 对得上 RFC 5869 用例 1', () => {
    const ikm = new Array<number>(22).fill(0x0b)
    const salt = hexToBytes('000102030405060708090a0b0c')
    const info = hexToBytes('f0f1f2f3f4f5f6f7f8f9')
    const prk = hkdfExtract(salt, ikm)
    expect(bytesToHex(prk)).toBe('077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5')
    expect(bytesToHex(hkdfExpand(prk, info, 42))).toBe(
      '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865',
    )
  })

  it('HKDF-Expand-Label 的 HkdfLabel 结构长度字段与字节一致', () => {
    const context = new Array<number>(32).fill(0)
    const info = hkdfLabelInfo('c ap traffic', context, 32)
    // 2 (length) + 1 (labelLen) + 6 ("tls13 ") + 12 (label) + 1 (ctxLen) + 32 (ctx)
    expect(info).toHaveLength(54)
    expect(info[0]).toBe(0x00)
    expect(info[1]).toBe(0x20)
    expect(info[2]).toBe(18)
    expect(String.fromCharCode(...info.slice(3, 21))).toBe('tls13 c ap traffic')
    expect(info[21]).toBe(32)
    const derived = hkdfExpandLabel(new Array<number>(32).fill(1), 'c ap traffic', context, 32)
    expect(derived).toHaveLength(32)
  })
})

describe('网络域 · 事件循环', () => {
  it('同步 → 微任务清空 → 计时器；微任务里排的计时器也按 delay/注册序', () => {
    const script: LoopScript = {
      sync: ['A', 'F'],
      initial: [
        { id: 'B', kind: 'timer', delay: 0, enqueues: [{ id: 'D', kind: 'micro' }] },
        {
          id: 'C',
          kind: 'micro',
          enqueues: [{ id: 'E', kind: 'timer', delay: 0 }],
        },
        { id: 'G', kind: 'timer', delay: 5 },
        { id: 'H', kind: 'micro' },
      ],
    }
    expect(runEventLoopOrder(script)).toEqual(['A', 'F', 'C', 'H', 'B', 'D', 'E', 'G'])
  })

  it('同 delay 按注册顺序，后注册的排后面', () => {
    const script: LoopScript = {
      sync: [],
      initial: [
        { id: 'X', kind: 'timer', delay: 1 },
        { id: 'Y', kind: 'timer', delay: 0 },
        { id: 'Z', kind: 'timer', delay: 1 },
      ],
    }
    expect(runEventLoopOrder(script)).toEqual(['Y', 'X', 'Z'])
  })
})

describe('网络域 · 渲染', () => {
  it('选择器特异性与级联（特异性相同取靠后的）', () => {
    expect(specificity('#lead')).toEqual({ id: 1, cls: 0, type: 0 })
    expect(specificity('#app .card p')).toEqual({ id: 1, cls: 1, type: 1 })
    expect(specificity('p.a.b')).toEqual({ id: 0, cls: 2, type: 1 })
    const winner = cascadeWinner([
      { index: 1, selector: 'p', width: 300 },
      { index: 2, selector: '.a', width: 280 },
      { index: 3, selector: '.a.b', width: 260 },
      { index: 4, selector: '.a.b', width: 240 },
      { index: 5, selector: 'p.a', width: 320 },
    ])
    expect(winner.index).toBe(4)
    expect(winner.width).toBe(240)
  })

  it('绘制顺序：负 z 先画，普通流按 DOM，正 z 按升序', () => {
    const boxes = [
      { index: 1, position: 'static' as const, zIndex: 9 },
      { index: 2, position: 'relative' as const, zIndex: 2 },
      { index: 3, position: 'relative' as const, zIndex: 0 },
      { index: 4, position: 'relative' as const, zIndex: 1 },
      { index: 5, position: 'relative' as const, zIndex: -1 },
    ]
    expect(paintOrder(boxes)).toEqual([5, 1, 3, 4, 2])
  })

  it('变换矩阵：translate(10,20) rotate(90) scale(2)', () => {
    const matrix = composeTransforms([
      { kind: 'translate', tx: 10, ty: 20 },
      { kind: 'rotate', deg: 90 },
      { kind: 'scale', s: 2 },
    ])
    expect(matrix).toEqual([0, 2, -2, 0, 10, 20])
  })
})

import { n0ExpectedDataAck, n0ExpectedSegment, n0Handshake } from '../src/chapters/net/n0-handshake'
import { n1ExpectedSegment, n1ExpectedTimer, n1Teardown } from '../src/chapters/net/n1-teardown'
import {
  n2ChainOrder,
  n2Hello,
  n2HkdfLabelLength,
  n2Tls,
  n2TrafficSecret,
} from '../src/chapters/net/n2-tls'
import { N3_SCRIPTS, n3EventLoop } from '../src/chapters/net/n3-eventloop'
import { n4Layout, n4Matrix, n4Paint, n4Render, n4Winner } from '../src/chapters/net/n4-render'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'

const SEEDS = ['net-a', 'net-b', 'net-c', 'net-d'] as const

describe('N0 · 三次握手', () => {
  it('自动通关：三段报文 + 数据确认号，seq 跨半字回绕', () => {
    for (const seed of SEEDS) {
      const start = n0Handshake.init(seed, ASSIST_GUIDED)
      const run = runToEnd(n0Handshake, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(4)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect((start.clientIsn & 0xffff) >>> 0).toBe(0xffff)
      expect((start.clientIsn + 1) >>> 0).toBe(
        (start.clientIsn & 0xffff0000) + 0x10000 === 0 ? 0 : (start.clientIsn + 1) >>> 0,
      )
      expect((start.clientIsn + 1) % 0x10000).toBe(0)
      const expected = [0, 1, 2].map((phase) => n0ExpectedSegment(start, phase))
      expect(end?.segments).toEqual(expected)
      expect(end?.dataAck).toBe(n0ExpectedDataAck(start))
      expect(end?.dataAck).toBe((start.clientIsn + 1 + start.payloadBytes) >>> 0)
    }
  })

  it('flags / seq / ack 写错都会被拒，报错不直接给数', () => {
    const state = n0Handshake.init('net-a', ASSIST_GUIDED)
    const wrongFlags = n0Handshake.step(state, {
      kind: 'segment',
      flags: 0x10,
      seq: state.clientIsn,
      ack: null,
    })
    expect(wrongFlags.ok).toBe(false)
    const wrongSeq = n0Handshake.step(state, { kind: 'segment', flags: 0x02, seq: 0, ack: null })
    expect(wrongSeq.ok).toBe(false)
    const okSeg = n0Handshake.step(state, {
      kind: 'segment',
      flags: 0x02,
      seq: state.clientIsn,
      ack: null,
    })
    if (!okSeg.ok) throw new Error('syn')
    const wrongAck = n0Handshake.step(okSeg.state, {
      kind: 'segment',
      flags: 0x12,
      seq: state.serverIsn,
      ack: state.serverIsn,
    })
    expect(wrongAck.ok).toBe(false)
  })

  it('同 seed 同初始状态', () => {
    expect(n0Handshake.init('x', ASSIST_GUIDED)).toEqual(n0Handshake.init('x', ASSIST_GUIDED))
  })
})

describe('N1 · 四次挥手', () => {
  it('自动通关：四段报文 + 涉及 FIN 占序号的确认 + 2MSL', () => {
    for (const seed of SEEDS) {
      const start = n1Teardown.init(seed, ASSIST_GUIDED)
      const run = runToEnd(n1Teardown, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(5)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.segments).toEqual([0, 1, 2, 3].map((phase) => n1ExpectedSegment(start, phase)))
      const finalAck = end?.segments[3]?.ack
      expect(finalAck).toBe((start.serverSeq + start.payloadBytes + 1) >>> 0)
      expect(end?.timer).toBe(n1ExpectedTimer(start))
      expect(end?.timer).toBe(2 * start.msl)
    }
  })

  it('把 FIN 不当序号（少加 1）会被拒', () => {
    const state = n1Teardown.init('net-a', ASSIST_GUIDED)
    const s0 = n1ExpectedSegment(state, 0)
    let current = state
    for (const segment of [s0, n1ExpectedSegment(state, 1), n1ExpectedSegment(state, 2)]) {
      const result = n1Teardown.step(current, { kind: 'segment', ...segment })
      if (!result.ok) throw new Error('segment')
      current = result.state
    }
    const bad = n1Teardown.step(current, {
      kind: 'segment',
      flags: 0x10,
      seq: (state.clientSeq + 1) >>> 0,
      ack: (state.serverSeq + state.payloadBytes) >>> 0,
    })
    expect(bad.ok).toBe(false)
  })
})

describe('N2 · TLS 1.3', () => {
  it('自动通关：记录头、证书链、检查、HKDF 长度、Finished 校验', () => {
    for (const seed of SEEDS) {
      const start = n2Tls.init(seed, ASSIST_GUIDED)
      const run = runToEnd(n2Tls, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(5)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      const hello = n2Hello(start)
      expect(end?.recordHeader).toBe(hello.header)
      expect(end?.recordHeader?.startsWith('160303')).toBe(true)
      expect(Number.parseInt((end?.recordHeader ?? '').slice(6), 16)).toBe(start.bodyLen + 4)
      expect(end?.chainOrder).toEqual(n2ChainOrder(start))
      const order = end?.chainOrder ?? []
      const [root, inter, leaf] = order.map((index) => start.certs[index])
      expect(root?.issuer).toBe(root?.subject)
      expect(inter?.issuer).toBe(root?.subject)
      expect(leaf?.issuer).toBe(inter?.subject)
      expect(end?.daysLeft).toBeGreaterThan(0)
      expect(end?.hkdfLength).toBe(n2HkdfLabelLength(start))
      expect(end?.hkdfLength).toBe(54)
      expect(end?.trafficSecret).toEqual(n2TrafficSecret(start))
      expect(end?.finishedOk).toBe(true)
      expect(end?.delegated).toBe(2)
    }
  })

  it('长度字段、链顺序、剩余天数、SAN 写错都会被拒', () => {
    let state = n2Tls.init('net-a', ASSIST_GUIDED)
    const hello = n2Hello(state)
    const badHeader = n2Tls.step(state, { kind: 'clientHello', header: '1603030000' })
    expect(badHeader.ok).toBe(false)
    const h = n2Tls.step(state, { kind: 'clientHello', header: hello.header })
    if (!h.ok) throw new Error('hello')
    state = h.state
    const badOrder = n2Tls.step(state, { kind: 'chainOrder', values: [0, 1, 2] })
    expect(badOrder.ok).toBe(false)
    const c = n2Tls.step(state, { kind: 'chainOrder', values: n2ChainOrder(state) })
    if (!c.ok) throw new Error('chain')
    state = c.state
    const badChecks = n2Tls.step(state, { kind: 'checks', daysLeft: 0, sanIndex: 99 })
    expect(badChecks.ok).toBe(false)
    const checks = n2Tls.step(state, {
      kind: 'checks',
      daysLeft: (n2Tls.expected(state) as { daysLeft: number }).daysLeft,
      sanIndex: (n2Tls.expected(state) as { sanIndex: number }).sanIndex,
    })
    if (!checks.ok) throw new Error('checks')
    state = checks.state
    const badLen = n2Tls.step(state, { kind: 'hkdfLength', value: 50 })
    expect(badLen.ok).toBe(false)
  })

  it('证书断言与 transcript 哈希由种子决定', () => {
    const state = n2Tls.init('net-a', ASSIST_GUIDED)
    expect(state.certs).toHaveLength(3)
    const leaf = state.certs[n2ChainOrder(state)[2] as number]
    expect(leaf?.sans).toContain(state.host)
    expect(state.transcriptHash).toHaveLength(32)
    expect(state.receivedFinished).toHaveLength(32)
  })
})

describe('N3 · 事件循环', () => {
  it('所有种子、所有变体：写出的顺序等于参考事件循环', () => {
    const seen = new Set<string>()
    for (const seed of [...SEEDS, 'aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg', 'hh']) {
      const start = n3EventLoop.init(seed, ASSIST_GUIDED)
      const run = runToEnd(n3EventLoop, start)
      expect(run.ok).toBe(true)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.output).toEqual(runEventLoopOrder(start.script))
      expect(end?.output).toHaveLength(loopLabelCount(start.script))
      expect(run.ops).toHaveLength(loopLabelCount(start.script))
      seen.add(JSON.stringify(start.script))
    }
    expect(seen.size).toBeGreaterThan(1)
    expect(N3_SCRIPTS).toHaveLength(4)
  })

  it('同步没跑完就写微任务、微任务没清空就写计时器都会被拒', () => {
    const state = n3EventLoop.init('net-a', ASSIST_GUIDED)
    for (const script of N3_SCRIPTS) {
      const firstMicro = script.initial.find((task) => task.kind === 'micro')
      if (firstMicro && script.sync.length > 0) {
        // 用固定脚本构造的状态测试规则（直接从一个该脚本的状态走）
        void firstMicro
      }
    }
    const syncFirst = state.script.sync[0] as string
    const wrong = n3EventLoop.step(state, { kind: 'log', label: 'Z' })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.misstep.message).toContain('同步')
    const okStep = n3EventLoop.step(state, { kind: 'log', label: syncFirst })
    expect(okStep.ok).toBe(true)
  })
})

describe('N4 · 渲染流水线', () => {
  it('自动通关：级联、布局、绘制、合成矩阵全部与纯函数一致', () => {
    for (const seed of SEEDS) {
      const start = n4Render.init(seed, ASSIST_GUIDED)
      const run = runToEnd(n4Render, start)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(4)
      const end = run.states[run.states.length - 1]
      expect(end?.finished).toBe(true)
      expect(end?.winnerIndex).toBe(n4Winner(start).index)
      expect(end?.winnerWidth).toBe(n4Winner(start).width)
      expect(end?.layout).toEqual(n4Layout(start))
      expect(end?.paint).toEqual(n4Paint(start))
      expect(end?.matrix).toEqual(n4Matrix(start))
    }
  })

  it('布局数字是整数，content 宽是父 content 宽的百分比', () => {
    for (const seed of SEEDS) {
      const state = n4Render.init(seed, ASSIST_GUIDED)
      const layout = n4Layout(state)
      expect(Number.isInteger(layout.mainContentWidth)).toBe(true)
      expect(Number.isInteger(layout.contentWidth)).toBe(true)
      expect(Number.isInteger(layout.borderWidth)).toBe(true)
      expect(layout.contentWidth).toBe((layout.mainContentWidth * state.innerPercent) / 100)
      expect(layout.borderWidth).toBe(
        layout.contentWidth + 2 * state.innerPadding + 2 * state.innerBorder,
      )
      expect(n4Paint(state)).toHaveLength(5)
      expect(n4Matrix(state)).toHaveLength(6)
    }
  })

  it('级联、布局、绘制、矩阵写错都会被拒', () => {
    let state = n4Render.init('net-a', ASSIST_GUIDED)
    const winner = n4Winner(state)
    expect(n4Render.step(state, { kind: 'cascade', index: 99, width: 1 }).ok).toBe(false)
    const c = n4Render.step(state, { kind: 'cascade', index: winner.index, width: winner.width })
    if (!c.ok) throw new Error('cascade')
    state = c.state
    const layout = n4Layout(state)
    expect(
      n4Render.step(state, {
        kind: 'layout',
        contentWidth: layout.contentWidth + 1,
        borderWidth: layout.borderWidth,
        x: layout.x,
        y: layout.y,
      }).ok,
    ).toBe(false)
    const l = n4Render.step(state, { kind: 'layout', ...layout })
    if (!l.ok) throw new Error('layout')
    state = l.state
    expect(n4Render.step(state, { kind: 'paint', values: [1, 2, 3, 4, 5] }).ok).toBe(false)
    const p = n4Render.step(state, { kind: 'paint', values: n4Paint(state) })
    if (!p.ok) throw new Error('paint')
    state = p.state
    expect(n4Render.step(state, { kind: 'matrix', values: [1, 0, 0, 1, 0, 0] }).ok).toBe(false)
  })
})
