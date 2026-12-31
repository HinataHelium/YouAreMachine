import { describe, expect, it } from 'vitest'
import { c2ExpectedWords, c2Scheduler } from '../src/chapters/lab/c2'
import { c3Feedforward } from '../src/chapters/lab/c3'
import { c4Audit, c4ExpectedHeat } from '../src/chapters/lab/c4'
import { p2ExpectedPcgLane, p2Pcg } from '../src/chapters/lab/p2'
import { p3ExpectedRecovered, p3ExpectedTempered, p3Mt } from '../src/chapters/lab/p3'
import { p4Csprng, p4ExpectedFirstStream, p4Word } from '../src/chapters/lab/p4'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import { SBOX } from '../src/domains/aes/sbox'
import { chachaRounds, inverseChachaRounds, sboxCacheLine } from '../src/domains/chacha'
import { lcgNext, pcgOutput, temper } from '../src/domains/prng'

const SEEDS = ['machine', 'seed-b', 'seed-c']

describe('C2 · 双轮调度器', () => {
  it('8 组逐字点选并执行，终局逐字等于 doubleRound(initial)', () => {
    for (const seed of SEEDS) {
      const state = c2Scheduler.init(seed, ASSIST_GUIDED)
      const run = runToEnd(c2Scheduler, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(8)
      const final = run.states.at(-1)
      expect(final?.words).toEqual(c2ExpectedWords(state))
      expect(final?.delegatedGroups).toBe(0)
    }
  })

  it('一组下标写够 4 个才提交，写错第一个字就被拒绝', () => {
    const state = c2Scheduler.init('machine', ASSIST_GUIDED)
    const short = c2Scheduler.step(state, { kind: 'pickGroup', indices: [0, 4] })
    expect(short.ok).toBe(false)
    const wrong = c2Scheduler.step(state, { kind: 'pickGroup', indices: [5, 0, 0, 0] })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.state.mistakes).toBe(1)
  })

  it('授权代做后同样等于 doubleRound', () => {
    const state = c2Scheduler.init('machine', ASSIST_GUIDED)
    const result = c2Scheduler.step(state, { kind: 'trustRest' })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.state.words).toEqual(c2ExpectedWords(state))
      expect(result.state.delegatedGroups).toBe(8)
    }
  })
})

describe('C3 · feedforward 加法器', () => {
  it('16 次加法 + 两次倒推，block 等于 chachaRounds.block', () => {
    for (const seed of SEEDS) {
      const state = c3Feedforward.init(seed, ASSIST_GUIDED)
      const run = runToEnd(c3Feedforward, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(18)
      const final = run.states.at(-1)
      expect(final?.block).toEqual(state.target)
      expect(final?.inverseOfRounds).toEqual(state.initial)
      expect(final?.naiveInverse).not.toEqual(state.initial)
      // 两次 20 轮倒推是机器规模运算，各记 1 次代做
      expect(final?.delegated).toBe(2)
      expect(inverseChachaRounds(state.afterRounds)).toEqual(
        chachaRounds(state.key, state.counter, state.nonce).initial,
      )
    }
  })

  it('加法算错被拒绝', () => {
    const state = c3Feedforward.init('machine', ASSIST_GUIDED)
    const result = c3Feedforward.step(state, { kind: 'addBack', value: 0 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.state.cursor).toBe(0)
  })

  it('授权代做剩余字后，仍能完成两次倒推实验', () => {
    const state = c3Feedforward.init('machine', ASSIST_GUIDED)
    const delegated = c3Feedforward.step(state, { kind: 'trustRest' })
    expect(delegated.ok).toBe(true)
    if (!delegated.ok) return
    expect(delegated.state.block).toEqual(state.target)
    expect(delegated.state.delegated).toBe(16)
    const run = runToEnd(c3Feedforward, delegated.state)
    expect(run.ok).toBe(true)
    expect(run.ops).toHaveLength(2)
  })
})

describe('C4 · 缓存时序审计员', () => {
  it('16 次查表 + ARX 对照，热图逐行等于 index >> 6 的统计', () => {
    for (const seed of SEEDS) {
      const state = c4Audit.init(seed, ASSIST_GUIDED)
      const run = runToEnd(c4Audit, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(17)
      const final = run.states.at(-1)
      expect(final?.heat).toEqual(c4ExpectedHeat(state))
      expect(final?.arxHeat).toEqual([0, 0, 0, 0])
      expect(final?.trace).toHaveLength(16)
      // ARX 路径的 16 次运算由机器代做，记 1 次
      expect(final?.delegated).toBe(1)
      for (const row of final?.trace ?? []) {
        expect(row.line).toBe(sboxCacheLine(row.index))
      }
    }
  })

  it('缓存行算错被拒绝', () => {
    const state = c4Audit.init('machine', ASSIST_GUIDED)
    const expected = sboxCacheLine(state.indices[0] as number)
    const result = c4Audit.step(state, {
      kind: 'lookup',
      line: (expected + 1) % 4,
      value: SBOX[state.indices[0] as number] as number,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.state.cursor).toBe(0)
  })
  it('S-box 读出的字节填错被拒绝，且报错不给正确字节', () => {
    const state = c4Audit.init('machine', ASSIST_GUIDED)
    const op = c4Audit.expected(state)
    if (op?.kind !== 'lookup') throw new Error('expected lookup')
    const index = state.indices[0] as number
    const wrongValue = ((SBOX[index] as number) + 1) & 0xff
    const wrong = c4Audit.step(state, { kind: 'lookup', line: op.line, value: wrongValue })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.cursor).toBe(0)
      expect(wrong.misstep.message).not.toContain((SBOX[index] as number).toString(16))
    }
  })
})

describe('P2 · PCG 输出置换单元', () => {
  it('8 个时钟 × 3 级，置换输出逐项等于 pcgOutput', () => {
    for (const seed of SEEDS) {
      const state = p2Pcg.init(seed, ASSIST_GUIDED)
      const run = runToEnd(p2Pcg, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(24)
      const final = run.states.at(-1)
      expect(final?.pcgLane).toEqual(p2ExpectedPcgLane(state))
      expect(final?.rawLane).toHaveLength(8)
      for (const value of final?.rawLane ?? []) {
        expect(final?.pcgLane).toContain(pcgOutput(value))
      }
      let expectedState = state.initial
      for (let i = 0; i < 8; i++) expectedState = lcgNext(expectedState)
      expect(final?.state).toBe(expectedState)
    }
  })

  it('不能跳级执行', () => {
    const state = p2Pcg.init('prng', ASSIST_GUIDED)
    expect(p2Pcg.step(state, { kind: 'rotate', value: 0 }).ok).toBe(false)
  })

  it('每一级都要填自己算出的值，填错被拒绝', () => {
    const state = p2Pcg.init('prng', ASSIST_GUIDED)
    const op = p2Pcg.expected(state)
    expect(op?.kind).toBe('advance')
    if (op?.kind !== 'advance') return
    const wrong = p2Pcg.step(state, { kind: 'advance', value: (op.value + 1) >>> 0 })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.cycle).toBe(0)
      expect(wrong.state.stage).toBe('advance')
      expect(wrong.state.state).toBe(state.state)
      expect(wrong.misstep.message).not.toContain(op.value.toString(16).padStart(8, '0'))
    }
  })
})

describe('P3 · tempering + 状态恢复', () => {
  it('4 步 temper + 8 字逆推 + 信任剩余 616 字', () => {
    for (const seed of SEEDS) {
      const state = p3Mt.init(seed, ASSIST_GUIDED)
      const run = runToEnd(p3Mt, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(13)
      const final = run.states.at(-1)
      expect(final?.tempered).toBe(p3ExpectedTempered(state))
      expect(final?.tempered).toBe(temper(state.word))
      expect(final?.recovered).toEqual(p3ExpectedRecovered(state))
      expect(final?.trusted).toBe(616)
      expect(final?.delegated).toBe(616)
    }
  })

  it('逆 tempering 填错被拒绝', () => {
    let state = p3Mt.init('prng', ASSIST_GUIDED)
    for (let i = 0; i < 4; i++) {
      const op = p3Mt.expected(state)
      expect(op?.kind).toBe('temperStep')
      if (op?.kind !== 'temperStep') break
      const result = p3Mt.step(state, op)
      expect(result.ok).toBe(true)
      if (!result.ok) break
      state = result.state
    }
    const wrong = p3Mt.step(state, { kind: 'untemper', value: 0 })
    expect(wrong.ok).toBe(false)
  })
})

describe('P4 · CSPRNG DRBG 调度器', () => {
  it('nonce 重用 → 手算 C1⊕C2 四字 → fork → ratchet，全部输出与参考实现一致', () => {
    for (const seed of SEEDS) {
      const state = p4Csprng.init(seed, ASSIST_GUIDED)
      const run = runToEnd(p4Csprng, state)
      expect(run.ok).toBe(true)
      expect(run.ops).toHaveLength(10)
      const final = run.states.at(-1)
      expect(final?.outputs[0]?.keystream).toEqual(p4ExpectedFirstStream(state))
      expect(final?.outputs[1]?.keystream).toEqual(p4ExpectedFirstStream(state))
      expect(final?.leakXor).toEqual(
        state.messages[0].map((byte, index) => byte ^ (state.messages[1][index] as number)),
      )
      // 玩家手填的四个字就是 C1⊕C2 的前 16 字节（大端）
      expect(final?.xorWords).toEqual(
        [0, 1, 2, 3].map((index) => p4Word(final?.leakXor ?? [], index)),
      )
      expect(final?.forkOutputs?.[0]).toEqual(final?.forkOutputs?.[1])
      expect(final?.ratchetKey).not.toEqual(state.key)
      expect(final?.ratchetOutput).toHaveLength(64)
      // 六次 ChaCha 块计算都记在机器代做上
      expect(final?.delegated).toBe(6)
    }
  })

  it('跳过顺序被拒绝', () => {
    const state = p4Csprng.init('prng', ASSIST_GUIDED)
    expect(p4Csprng.step(state, { kind: 'fork' }).ok).toBe(false)
  })

  it('C1⊕C2 算错被拒绝，且不会泄露正确值', () => {
    let state = p4Csprng.init('prng', ASSIST_GUIDED)
    const first = p4Csprng.expected(state)
    expect(first?.kind).toBe('generate')
    if (first?.kind !== 'generate') return
    const one = p4Csprng.step(state, first)
    if (!one.ok) throw new Error(one.misstep.message)
    state = one.state
    const second = p4Csprng.expected(state)
    if (second?.kind !== 'generate') throw new Error('expected second generate')
    const two = p4Csprng.step(state, second)
    if (!two.ok) throw new Error(two.misstep.message)
    state = two.state

    const op = p4Csprng.expected(state)
    expect(op?.kind).toBe('xorLeak')
    if (op?.kind !== 'xorLeak') return
    const wrong = p4Csprng.step(state, { kind: 'xorLeak', value: (op.value + 1) >>> 0 })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) {
      expect(wrong.state.xorWords).toEqual([])
      expect(wrong.misstep.message).not.toContain(op.value.toString(16).padStart(8, '0'))
    }
    // 在四个字算完之前不能直接 fork
    expect(p4Csprng.step(state, { kind: 'fork' }).ok).toBe(false)
  })
})

describe('十关共同的性质', () => {
  it('同 seed 同状态，不同 seed 不同数据', () => {
    for (const machine of [c2Scheduler, c3Feedforward, c4Audit, p2Pcg, p3Mt, p4Csprng]) {
      expect(machine.init('same', ASSIST_GUIDED)).toEqual(machine.init('same', ASSIST_GUIDED))
    }
    expect(c2Scheduler.init('a', ASSIST_GUIDED).initial).not.toEqual(
      c2Scheduler.init('b', ASSIST_GUIDED).initial,
    )
    expect(c4Audit.init('a', ASSIST_GUIDED).indices).not.toEqual(
      c4Audit.init('b', ASSIST_GUIDED).indices,
    )
  })
})
