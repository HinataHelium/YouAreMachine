/**
 * P4 · CSPRNG / DRBG 调度器
 *
 * 玩家按顺序驱动一次 ChaCha20 DRBG：nonce 重用 → fork → ratchet。
 * ChaCha20 块由机器代做并记账（delegated），玩家亲手把两条密文 C1、C2 的前 16 字节
 * 逐字异或出来，验证 C1 ⊕ C2 = P1 ⊕ P2。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { chachaBlock, hex32, keystreamBytes } from '../../domains/chacha'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

/** 玩家要手算的 C1⊕C2 字数（每字 4 字节，共 16 字节） */
export const P4_XOR_WORDS = 4

export interface P4OutputRow {
  readonly label: string
  readonly nonce: readonly number[]
  readonly counter: number
  readonly keystream: readonly number[]
  readonly cipher: readonly number[]
}

export interface P4State extends LabState {
  readonly key: readonly number[]
  readonly nonce: readonly number[]
  readonly counter: number
  readonly messages: readonly (readonly number[])[]
  readonly outputs: readonly P4OutputRow[]
  readonly leakXor: readonly number[] | null
  /** 玩家手填的 C1⊕C2 前 4 个字（大端） */
  readonly xorWords: readonly number[]
  readonly forked: boolean
  readonly forkOutputs: readonly (readonly number[])[] | null
  readonly ratchetKey: readonly number[] | null
  readonly ratchetOutput: readonly number[] | null
}

export type P4Op =
  | { readonly kind: 'generate'; readonly message: number }
  | { readonly kind: 'xorLeak'; readonly value: number }
  | { readonly kind: 'fork' }
  | { readonly kind: 'generateFork' }
  | { readonly kind: 'ratchet' }
  | { readonly kind: 'generateAfterRatchet' }

/** 把字节序列从 offset 开始按大端拼成一个 32 位字 */
export function p4Word(bytes: readonly number[], index: number): number {
  const at = index * 4
  return (
    (((bytes[at] ?? 0) << 24) |
      ((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0)) >>>
    0
  )
}

/** 第 index 个字的正确值：C1⊕C2 的第 index 个 32 位字（大端） */
export function p4ExpectedXorWord(state: P4State, index: number): number {
  return p4Word(state.leakXor ?? [], index)
}

const PHASES = [
  { title: 'nonce 重用', detail: '同一 key / nonce 加密两条消息，异或两条密文' },
  { title: 'fork 状态复制', detail: '复制 DRBG 状态，两条分支输出相同' },
  { title: 'ratchet 前向派生', detail: '用当前输出更新密钥，旧状态不再可达' },
] as const

function xorBytes(a: readonly number[], b: readonly number[]): number[] {
  return a.map((byte, index) => byte ^ (b[index] as number))
}

function streamOf(
  key: readonly number[],
  counter: number,
  nonce: readonly number[],
): readonly number[] {
  return keystreamBytes(chachaBlock(key, counter, nonce))
}

export const p4Csprng: Machine<P4State, P4Op, void> = {
  id: 'prng.p4',

  init(seed: string, _assist: AssistConfig): P4State {
    const rng = new Rng(`p4:${seed}`)
    return {
      key: Array.from(rng.bytes(32)),
      nonce: Array.from(rng.bytes(12)),
      counter: 1 + rng.nextInt(99),
      messages: [Array.from(rng.bytes(64)), Array.from(rng.bytes(64))],
      outputs: [],
      leakXor: null,
      xorWords: [],
      forked: false,
      forkOutputs: null,
      ratchetKey: null,
      ratchetOutput: null,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: P4State): readonly Op[] {
    const next = p4Csprng.expected(state)
    return next === null ? [] : [next]
  },

  expected(state: P4State): P4Op | null {
    if (state.finished) return null
    if (state.outputs.length < 2) return { kind: 'generate', message: state.outputs.length }
    if (state.xorWords.length < P4_XOR_WORDS) {
      return { kind: 'xorLeak', value: p4ExpectedXorWord(state, state.xorWords.length) }
    }
    if (!state.forked) return { kind: 'fork' }
    if (state.forkOutputs === null) return { kind: 'generateFork' }
    if (state.ratchetKey === null) return { kind: 'ratchet' }
    return { kind: 'generateAfterRatchet' }
  },

  step(state: P4State, op: P4Op): StepResult<P4State, void> {
    if (state.finished) return illegal(state, 'DRBG 的三次实验都已经跑完')

    if (op.kind === 'generate') {
      if (state.outputs.length >= 2) return illegal(state, '先用同一 nonce 生成两条消息')
      if (op.message !== state.outputs.length) return illegal(state, '按消息顺序生成')
      const keystream = streamOf(state.key, state.counter, state.nonce)
      const plain = state.messages[op.message] as readonly number[]
      const cipher = xorBytes(plain, keystream)
      const outputs = [
        ...state.outputs,
        {
          label: `msg${op.message}`,
          nonce: [...state.nonce],
          counter: state.counter,
          keystream,
          cipher,
        },
      ]
      const leakXor =
        outputs.length === 2 ? xorBytes(outputs[0]?.cipher ?? [], outputs[1]?.cipher ?? []) : null
      return ok({ ...state, outputs, leakXor, delegated: state.delegated + 1 })
    }

    if (op.kind === 'xorLeak') {
      if (state.outputs.length < 2) return illegal(state, '先生成 msg0、msg1 两条密文')
      if (state.xorWords.length >= P4_XOR_WORDS) return illegal(state, 'C1⊕C2 的 4 个字都算完了')
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
        return illegal(state, '要填 0x00000000–0xffffffff 的 32 位字')
      }
      const at = state.xorWords.length
      const expected = p4ExpectedXorWord(state, at)
      if (op.value !== expected) {
        const c1 = state.outputs[0]?.cipher ?? []
        const c2 = state.outputs[1]?.cipher ?? []
        const bytes = [0, 1, 2, 3]
          .map((offset) => (c1[at * 4 + offset] ?? 0).toString(16).padStart(2, '0'))
          .join('')
        const other = [0, 1, 2, 3]
          .map((offset) => (c2[at * 4 + offset] ?? 0).toString(16).padStart(2, '0'))
          .join('')
        return fail(
          state,
          `C1⊕C2 第 ${at + 1} 个字：把 C1 的 ${bytes} 和 C2 的 ${other} 四个字节逐位异或（不是整字相减）。`,
          state.outputs.length + at,
        )
      }
      return ok({ ...state, xorWords: [...state.xorWords, expected] })
    }

    if (op.kind === 'fork') {
      if (state.outputs.length < 2) return illegal(state, '先完成 nonce 重用的两条消息')
      if (state.leakXor === null) return illegal(state, '还没算出两条密文的异或')
      if (state.xorWords.length < P4_XOR_WORDS) {
        return illegal(state, '先亲手把 C1⊕C2 的前 4 个字算出来')
      }
      return ok({ ...state, forked: true, phase: 1 })
    }

    if (op.kind === 'generateFork') {
      if (state.leakXor === null) return illegal(state, '先完成 nonce 重用实验')
      const branchA = state.outputs[0]?.keystream ?? []
      const branchB = streamOf(state.key, state.counter, state.nonce)
      const outputs = [
        ...state.outputs,
        {
          label: 'fork-A',
          nonce: [...state.nonce],
          counter: state.counter,
          keystream: branchA,
          cipher: [],
        },
        {
          label: 'fork-B',
          nonce: [...state.nonce],
          counter: state.counter,
          keystream: branchB,
          cipher: [],
        },
      ]
      return ok({
        ...state,
        forkOutputs: [branchA, branchB],
        outputs,
        phase: 1,
        delegated: state.delegated + 2,
      })
    }

    if (op.kind === 'ratchet') {
      if (state.forkOutputs === null) return illegal(state, '先跑完 fork 对照')
      const material = streamOf(state.key, state.counter + 1, state.nonce)
      const ratchetKey = material.slice(0, 32)
      return ok({
        ...state,
        ratchetKey,
        counter: state.counter + 1,
        phase: 2,
        delegated: state.delegated + 1,
      })
    }

    if (state.ratchetKey === null) return illegal(state, '先执行 ratchet 派生新密钥')
    const ratchetOutput = streamOf(state.ratchetKey, state.counter, state.nonce)
    const outputs = [
      ...state.outputs,
      {
        label: 'ratchet',
        nonce: [...state.nonce],
        counter: state.counter,
        keystream: ratchetOutput,
        cipher: [],
      },
    ]
    return ok({
      ...state,
      ratchetOutput,
      outputs,
      phase: 2,
      finished: true,
      delegated: state.delegated + 1,
    })
  },

  status(state: P4State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: P4State): ViewModel {
    const plainXor =
      state.leakXor === null ? null : xorBytes(state.messages[0] ?? [], state.messages[1] ?? [])
    const forkOutputs = state.forkOutputs
    const forkSame =
      forkOutputs === null
        ? null
        : forkOutputs[0]?.every((value, index) => value === forkOutputs[1]?.[index])
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule:
        state.outputs.length < 2
          ? [
              { label: '当前指令', value: `generate(msg${state.outputs.length})` },
              { label: '密钥流', value: 'chachaBlock(key, counter, nonce) → 64 字节（机器代做）' },
              { label: '密文', value: 'cipher = plain ⊕ keystream' },
              { label: 'nonce 状态', value: '两条消息复用同一个 nonce' },
            ]
          : state.xorWords.length < P4_XOR_WORDS
            ? [
                {
                  label: '当前指令',
                  value: `手算 C1 ⊕ C2 第 ${state.xorWords.length + 1} / ${P4_XOR_WORDS} 个字`,
                },
                {
                  label: '算法',
                  value: '取 C1、C2 同一位置的 4 个字节逐位异或，按大端拼成 32 位字',
                },
                {
                  label: '为什么',
                  value: '两条密文用同一段密钥流，异或后密钥流消掉，只剩 P1 ⊕ P2',
                },
              ]
            : !state.forked
              ? [
                  { label: '当前指令', value: 'fork' },
                  { label: '作用', value: '复制当前 DRBG 状态，得到两条完全相同的分支' },
                ]
              : state.forkOutputs === null
                ? [
                    { label: '当前指令', value: 'generateFork' },
                    { label: '作用', value: '两条分支各自生成一次密钥流，机器代做' },
                  ]
                : state.ratchetKey === null
                  ? [
                      { label: '当前指令', value: 'ratchet' },
                      {
                        label: '作用',
                        value: '用下一块 ChaCha20 输出的前 32 字节替换 key（机器代做）',
                      },
                      { label: 'counter', value: `${state.counter} → ${state.counter + 1}` },
                    ]
                  : [
                      { label: '当前指令', value: 'generateAfterRatchet' },
                      {
                        label: '作用',
                        value: '用新 key 生成密钥流，旧密钥不再在状态里（机器代做）',
                      },
                    ],
      ledger: [
        { label: '已生成块', value: `${state.outputs.length}`, tone: 'hand' },
        {
          label: '当前 key',
          value: state.ratchetKey
            ? `0x${hex32(state.ratchetKey[0] as number)}…（已 ratchet）`
            : `0x${hex32(state.key[0] as number)}…`,
        },
        {
          label: 'C1 ⊕ C2（手算）',
          value: state.xorWords.length
            ? state.xorWords.map((word) => `0x${hex32(word)}`).join(' ')
            : '待手算',
          tone: 'hand',
        },
        {
          label: 'C1 ⊕ C2 = P1 ⊕ P2',
          value:
            plainXor && state.leakXor && state.xorWords.length >= P4_XOR_WORDS
              ? String(plainXor.every((b, i) => b === state.leakXor?.[i]))
              : '待验证',
        },
        {
          label: 'fork 输出相同',
          value: forkSame === null ? '未运行' : String(forkSame),
          tone: forkSame === null ? 'observe' : 'auto',
        },
        {
          label: 'ratchet 输出',
          value: state.ratchetOutput ? `0x${hex32(state.ratchetOutput[0] as number)}…` : '未运行',
          tone: state.ratchetOutput ? 'auto' : 'observe',
        },
      ],
      progress: {
        done:
          state.outputs.length +
          state.xorWords.length +
          (state.forked ? 1 : 0) +
          (state.ratchetKey ? 1 : 0),
        total: 6 + P4_XOR_WORDS + 1 + 1,
      },
      completed: state.finished,
      delegated: state.delegated,
    }
    return view
  },

  reference(state: P4State): readonly P4Op[] {
    return referenceOf(p4Csprng, state)
  },
}

export function p4ExpectedFirstStream(state: P4State): readonly number[] {
  return streamOf(state.key, state.counter, state.nonce)
}
