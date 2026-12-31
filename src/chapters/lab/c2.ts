/**
 * C2 · 双轮调度器
 *
 * 玩家按列轮 4 组 → 对角轮 4 组的顺序，逐字点出每一组 (a,b,c,d) 的 4 个下标；
 * 每次点满 4 个就真的执行 quarterRound，矩阵与扩散热图随之更新。
 * 8 组走完，状态逐字等于 doubleRound(initial)。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  COLUMN_GROUPS,
  DIAGONAL_GROUPS,
  doubleRound,
  hex32,
  initialState,
  quarterRound,
} from '../../domains/chacha'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export const ALL_GROUPS: readonly (readonly [number, number, number, number])[] = [
  ...COLUMN_GROUPS,
  ...DIAGONAL_GROUPS,
]

export interface C2State extends LabState {
  readonly initial: readonly number[]
  readonly words: readonly number[]
  readonly groupIndex: number
  readonly picked: readonly number[]
  readonly heat: readonly number[]
  readonly lastChanged: readonly number[]
  readonly delegatedGroups: number
}

export type C2Op =
  | { readonly kind: 'pickGroup'; readonly indices: readonly number[] }
  | { readonly kind: 'trustRest' }

const PHASES = [
  { title: '列轮 · 4 组', detail: '(0,4,8,12) → (3,7,11,15)' },
  { title: '对角轮 · 4 组', detail: '(0,5,10,15) → (3,4,9,14)' },
] as const

export const c2Scheduler: Machine<C2State, C2Op, void> = {
  id: 'chacha.c2',

  init(seed: string, _assist: AssistConfig): C2State {
    const rng = new Rng(`c2:${seed}`)
    const key = Array.from(rng.bytes(32))
    const nonce = Array.from(rng.bytes(12))
    const counter = 1 + rng.nextInt(999)
    const initial = initialState(key, counter, nonce)
    return {
      initial,
      words: [...initial],
      groupIndex: 0,
      picked: [],
      heat: Array.from({ length: 16 }, () => 0),
      lastChanged: [],
      delegatedGroups: 0,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: C2State): readonly Op[] {
    if (state.finished) return []
    return [{ kind: 'pickGroup' }, { kind: 'trustRest' }]
  },

  expected(state: C2State): C2Op | null {
    if (state.finished) return null
    const group = ALL_GROUPS[state.groupIndex]
    return group ? { kind: 'pickGroup', indices: [...group] } : null
  },

  step(state: C2State, op: C2Op): StepResult<C2State, void> {
    if (state.finished) return illegal(state, '双轮 8 组已经全部执行')

    if (op.kind === 'trustRest') {
      const rest = ALL_GROUPS.slice(state.groupIndex)
      const words = [...state.words]
      for (const [a, b, c, d] of rest) quarterRound(words, a, b, c, d)
      return ok({
        ...state,
        words,
        groupIndex: ALL_GROUPS.length,
        picked: [],
        delegatedGroups: rest.length,
        delegated: rest.length,
        phase: 1,
        finished: true,
      })
    }

    const group = ALL_GROUPS[state.groupIndex] as readonly [number, number, number, number]
    if (!Array.isArray(op.indices) || op.indices.length !== 4) {
      return fail(
        state,
        `一组要写 4 个下标：把本组 4 个字在状态矩阵里的下标按 Quarter Round 的顺序写出来（空格分隔）。`,
        state.groupIndex,
      )
    }
    for (let i = 0; i < 4; i++) {
      const value = op.indices[i]
      if (value === undefined || !Number.isInteger(value) || value < 0 || value > 15) {
        return fail(state, `第 ${i + 1} 个下标越界：下标只能是 0–15。`, state.groupIndex)
      }
      if (value !== group[i]) {
        return fail(
          state,
          `第 ${state.groupIndex + 1} 组（${state.groupIndex < 4 ? '列轮' : '对角轮'}）的第 ${i + 1} 个下标不对：列轮是同一列的 4 个字，对角轮是同一斜线的 4 个字；按顺序写 4 个数。`,
          state.groupIndex,
        )
      }
    }
    const before = [...state.words]
    const words = [...state.words]
    quarterRound(words, group[0], group[1], group[2], group[3])
    const lastChanged = words
      .map((value, index) => (value !== before[index] ? index : -1))
      .filter((index) => index >= 0)
    const heat = [...state.heat]
    for (const index of lastChanged) heat[index] = (heat[index] as number) + 1
    const groupIndex = state.groupIndex + 1
    return ok({
      ...state,
      words,
      groupIndex,
      picked: [],
      heat,
      lastChanged,
      phase: groupIndex < 4 ? 0 : 1,
      finished: groupIndex >= ALL_GROUPS.length,
    })
  },

  status(state: C2State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: C2State): ViewModel {
    const group = ALL_GROUPS[state.groupIndex]
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule: group
        ? [
            {
              label: '当前组',
              value: `${state.groupIndex + 1} / 8 · ${state.groupIndex < 4 ? '列轮' : '对角轮'}`,
            },
            { label: '本步输入', value: '写出本组 4 个下标（按 QR 顺序，0–15，空格分隔）' },
            { label: '规则', value: '列轮取同一列的 4 个字；对角轮取同一斜线的 4 个字' },
            { label: '提交后', value: '立刻对该组执行 quarterRound，更新矩阵与扩散热图' },
          ]
        : [
            { label: '当前指令', value: '双轮已执行完毕' },
            { label: '终局校验', value: '逐字等于 doubleRound(initial)' },
          ],
      ledger: [
        { label: '已执行组', value: `${state.groupIndex} / 8`, tone: 'hand' },
        {
          label: '机器代做',
          value: `${state.delegatedGroups} 组`,
          tone: state.delegatedGroups ? 'auto' : 'observe',
        },
        {
          label: '上一组改动',
          value: state.lastChanged.length ? state.lastChanged.map((i) => `c${i}`).join(' ') : '—',
        },
        { label: '示例字', value: `c0 = 0x${hex32(state.words[0] as number)}` },
      ],
      progress: { done: state.groupIndex, total: ALL_GROUPS.length },
      completed: state.finished,
      delegated: state.delegatedGroups,
    }
    return view
  },

  reference(state: C2State): readonly C2Op[] {
    return referenceOf(c2Scheduler, state)
  },
}

export function c2ExpectedWords(state: C2State): readonly number[] {
  const words = [...state.initial]
  doubleRound(words)
  return words
}
