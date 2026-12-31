import { describe, expect, it } from 'vitest'
import { A9_SCHEDULE, type A9State, a9Exam, expectedLayer } from '../src/chapters/a9-exam'
import { toHex } from '../src/core/hex'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { encryptBlock } from '../src/domains/aes'

const SEED = 'blind'

function init(): A9State {
  return a9Exam.init(SEED, ASSIST_GUIDED)
}

describe('A9 · 无提示全加密机', () => {
  it('seed 决定明文与密钥，40 层行程表', () => {
    expect(a9Exam.init(SEED, ASSIST_GUIDED)).toEqual(init())
    expect(A9_SCHEDULE).toHaveLength(40)
    expect(A9_SCHEDULE[0]).toEqual({ round: 0, layer: 'ark' })
    expect(A9_SCHEDULE.slice(-3)).toEqual([
      { round: 10, layer: 'sub' },
      { round: 10, layer: 'shift' },
      { round: 10, layer: 'ark' },
    ])
  })

  it('全程无提示：legal 不含任何选项或问答，只有写入层与授权代做', () => {
    expect(a9Exam.legal(init())).toEqual([{ kind: 'layer' }, { kind: 'delegateRest' }])
  })

  it('自动通关，40 层逐字节与参考实现 encryptBlock 完全一致', () => {
    const run = runToEnd(a9Exam, init())
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(40)
    const final = run.states.at(-1)
    if (!final) throw new Error('没有终态')
    expect(toHex(final.state)).toBe(
      toHex(encryptBlock(Uint8Array.from(final.plaintext), Uint8Array.from(final.key))),
    )
    expect(final.delegated).toBe(0)
    expect(final.mistakes).toBe(0)
  })

  it('多个 seed 终局都对得上参考实现', () => {
    for (const seed of ['x', 'y', 'z']) {
      const run = runToEnd(a9Exam, a9Exam.init(seed, ASSIST_GUIDED))
      const final = run.states.at(-1)
      if (!final) throw new Error('没有终态')
      expect(toHex(final.state)).toBe(
        toHex(encryptBlock(Uint8Array.from(final.plaintext), Uint8Array.from(final.key))),
      )
    }
  })

  it('逐字节写错被拒绝，进度不前进', () => {
    const state = init()
    const values = expectedLayer(state)
    const wrong = values.map((byte, i) => (i === 3 ? (byte + 1) & 0xff : byte))
    const result = a9Exam.step(state, { kind: 'layer', values: wrong })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.misstep.kind).toBe('wrong-value')
      expect(result.state.index).toBe(0)
      expect(result.state.mistakes).toBe(1)
    }
  })

  it('授权代做剩余层数被记账，终局仍等于参考实现', () => {
    const state = init()
    const result = a9Exam.step(state, { kind: 'delegateRest' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.auto).toBe(true)
    expect(result.state.delegated).toBe(40)
    expect(result.state.finished).toBe(true)
    expect(toHex(result.state.state)).toBe(
      toHex(encryptBlock(Uint8Array.from(state.plaintext), Uint8Array.from(state.key))),
    )
    expect(a9Exam.step(result.state, { kind: 'layer', values: new Array(16).fill(0) }).ok).toBe(
      false,
    )
  })

  it('中途授权代做也记账准确', () => {
    let state = init()
    for (let i = 0; i < 5; i++) {
      const result = a9Exam.step(state, { kind: 'layer', values: [...expectedLayer(state)] })
      if (!result.ok) throw new Error(result.misstep.message)
      state = result.state
    }
    const result = a9Exam.step(state, { kind: 'delegateRest' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.delegated).toBe(35)
    expect(toHex(result.state.state)).toBe(
      toHex(encryptBlock(Uint8Array.from(state.plaintext), Uint8Array.from(state.key))),
    )
  })
})
