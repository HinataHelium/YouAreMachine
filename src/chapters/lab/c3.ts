/**
 * C3 · feedforward 加法器 / 可逆性实验员
 *
 * 玩家逐字把 20 轮后的状态加回初始状态，写出 16 个密钥流字（支持显式授权代做）；
 * 然后执行两次真实倒推实验：无 feedforward 能回到 initial，有 feedforward 的 block 回不去。
 * 结论由机器跑出来，不靠选择题。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { add32, chachaRounds, hex32, inverseChachaRounds } from '../../domains/chacha'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export interface C3State extends LabState {
  readonly key: readonly number[]
  readonly nonce: readonly number[]
  readonly counter: number
  readonly initial: readonly number[]
  readonly afterRounds: readonly number[]
  readonly target: readonly number[]
  readonly block: readonly (number | null)[]
  readonly done: readonly boolean[]
  readonly cursor: number
  readonly inverseOfRounds: readonly number[] | null
  readonly naiveInverse: readonly number[] | null
}

export type C3Op =
  | { readonly kind: 'addBack'; readonly value: number }
  | { readonly kind: 'trustRest' }
  | { readonly kind: 'invertRounds' }
  | { readonly kind: 'invertBlock' }

const PHASES = [
  { title: '加回原状 01–08', detail: '逐字计算 afterRounds + initial（模 2³²）' },
  { title: '加回原状 09–16', detail: '完成 16 个密钥流字' },
  { title: '倒推 20 轮', detail: '对 afterRounds 执行逆双轮 × 10' },
  { title: '倒推 block', detail: '对带 feedforward 的输出做同样倒推' },
] as const

export const c3Feedforward: Machine<C3State, C3Op, void> = {
  id: 'chacha.c3',

  init(seed: string, _assist: AssistConfig): C3State {
    const rng = new Rng(`c3:${seed}`)
    const key = Array.from(rng.bytes(32))
    const nonce = Array.from(rng.bytes(12))
    const counter = 1 + rng.nextInt(999)
    const layers = chachaRounds(key, counter, nonce)
    return {
      key,
      nonce,
      counter,
      initial: layers.initial,
      afterRounds: layers.afterRounds,
      target: layers.block,
      block: Array.from({ length: 16 }, () => null),
      done: Array.from({ length: 16 }, () => false),
      cursor: 0,
      inverseOfRounds: null,
      naiveInverse: null,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: C3State): readonly Op[] {
    if (state.finished) return []
    if (state.cursor < 16) return [{ kind: 'addBack' }, { kind: 'trustRest' }]
    if (state.inverseOfRounds === null) return [{ kind: 'invertRounds' }]
    return [{ kind: 'invertBlock' }]
  },

  expected(state: C3State): C3Op | null {
    if (state.finished) return null
    if (state.cursor < 16) return { kind: 'addBack', value: state.target[state.cursor] as number }
    if (state.inverseOfRounds === null) return { kind: 'invertRounds' }
    return { kind: 'invertBlock' }
  },

  step(state: C3State, op: C3Op): StepResult<C3State, void> {
    if (state.finished) return illegal(state, '加法与两次倒推实验都已完成')

    if (op.kind === 'addBack') {
      if (state.cursor >= 16) return illegal(state, '16 个字已经加完')
      const slot = state.cursor
      const expected = add32(state.afterRounds[slot] as number, state.initial[slot] as number)
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
        return illegal(state, '要填 0x00000000–0xffffffff 的 32 位和')
      }
      if (op.value !== expected) {
        return fail(
          state,
          `0x${hex32(state.afterRounds[slot] as number)} + 0x${hex32(state.initial[slot] as number)} = 0x${hex32(expected)}（进位后取低 32 位）`,
          slot,
        )
      }
      const block = [...state.block]
      const done = [...state.done]
      block[slot] = expected
      done[slot] = true
      const cursor = slot + 1
      return ok({
        ...state,
        block,
        done,
        cursor,
        phase: cursor <= 8 ? 0 : 1,
      })
    }

    if (op.kind === 'trustRest') {
      if (state.cursor >= 16) return illegal(state, '16 个字已经加完')
      const rest = state.target.slice(state.cursor)
      const block = [...state.block]
      const done = [...state.done]
      rest.forEach((value, offset) => {
        const slot = state.cursor + offset
        block[slot] = value
        done[slot] = true
      })
      const delegatedCount = rest.length
      return ok({
        ...state,
        block,
        done,
        cursor: 16,
        delegated: state.delegated + delegatedCount,
        phase: 1,
      })
    }

    if (state.cursor < 16) return illegal(state, '先把 16 个字的加回做完（或授权代做剩余）')

    if (op.kind === 'invertRounds') {
      if (state.inverseOfRounds !== null) return illegal(state, '这一步已经跑过')
      return ok({
        ...state,
        inverseOfRounds: inverseChachaRounds(state.afterRounds),
        phase: 2,
        delegated: state.delegated + 1,
      })
    }

    if (state.inverseOfRounds === null) return illegal(state, '先跑无 feedforward 的倒推')
    if (state.naiveInverse !== null) return illegal(state, '两次实验都已完成')
    return ok({
      ...state,
      naiveInverse: inverseChachaRounds(state.block.map((value) => value as number)),
      phase: 3,
      finished: true,
      delegated: state.delegated + 1,
    })
  },

  status(state: C3State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: C3State): ViewModel {
    const slot = Math.min(state.cursor, 15)
    const inverseMatches =
      state.inverseOfRounds === null
        ? null
        : state.inverseOfRounds.every((value, index) => value === state.initial[index])
    const naiveMatches =
      state.naiveInverse === null
        ? null
        : state.naiveInverse.every((value, index) => value === state.initial[index])
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule:
        state.cursor < 16
          ? [
              { label: '当前指令', value: `c${slot} ← afterRounds[${slot}] + initial[${slot}]` },
              { label: '左操作数', value: `0x${hex32(state.afterRounds[slot] as number)}` },
              { label: '右操作数', value: `0x${hex32(state.initial[slot] as number)}` },
              { label: '运算', value: '32 位加法，进位截断' },
            ]
          : state.inverseOfRounds === null
            ? [
                { label: '当前指令', value: '对 afterRounds 执行 inverseDoubleRound × 10' },
                { label: '输入', value: '20 轮之后、加回之前的状态' },
                { label: '预期', value: 'ARX 全部可逆，应回到 initial' },
              ]
            : [
                { label: '当前指令', value: '对 block 执行 inverseDoubleRound × 10' },
                { label: '输入', value: '加回 initial 之后的密钥流' },
                { label: '对比', value: '带 feedforward 的输入无法倒推回 initial' },
              ],
      ledger: [
        { label: '加回进度', value: `${state.cursor} / 16`, tone: 'hand' },
        {
          label: '机器代做',
          value: `${state.delegated} 字`,
          tone: state.delegated ? 'auto' : 'observe',
        },
        {
          label: '无 feedforward 倒推',
          value:
            inverseMatches === null ? '未运行' : inverseMatches ? '等于 initial' : '不等于 initial',
          tone: inverseMatches === null ? 'observe' : 'hand',
        },
        {
          label: '带 feedforward 倒推',
          value:
            naiveMatches === null ? '未运行' : naiveMatches ? '等于 initial' : '不等于 initial',
          tone: naiveMatches === null ? 'observe' : 'hand',
        },
      ],
      progress: {
        done: state.cursor + (state.inverseOfRounds ? 1 : 0) + (state.naiveInverse ? 1 : 0),
        total: 18,
      },
      completed: state.finished,
      delegated: state.delegated,
    }
    return view
  },

  reference(state: C3State): readonly C3Op[] {
    return referenceOf(c3Feedforward, state)
  },
}
