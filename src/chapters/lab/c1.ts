/**
 * C1 · Quarter Round 执行单元
 *
 * 起点是真列 (0,4,8,12) = c0, c4, c8, c12，不是 c0–c3 的四个常量。
 * 12 个微操作逐个写入寄存器与 4×4 状态矩阵；其余三列由玩家显式授权代做。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  COLUMN_GROUPS,
  columnRound,
  hex32,
  initialState,
  type QuarterStep,
  quarterRound,
  quarterSteps,
} from '../../domains/chacha'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export interface C1State extends LabState {
  readonly initial: readonly number[]
  readonly words: readonly number[]
  readonly group: readonly [number, number, number, number]
  readonly step: number
  readonly regs: readonly [number, number, number, number]
  readonly delegatedGroups: number
}

export type C1Op =
  | { readonly kind: 'apply'; readonly value: number }
  | { readonly kind: 'delegateRest' }

const PHASES = [
  { title: '微操作 01–04', detail: 'a+=b → d^=a → d<<<=16 → c+=d' },
  { title: '微操作 05–08', detail: 'b^=c → b<<<=12 → a+=b → d^=a' },
  { title: '微操作 09–12', detail: 'd<<<=8 → c+=d → b^=c → b<<<=7' },
  { title: '其余三列 · 机器代做', detail: '列轮 4 组全部完成' },
] as const

const TARGETS = ['a', 'b', 'c', 'd'] as const
const REG_INDEX: Record<(typeof TARGETS)[number], number> = { a: 0, b: 1, c: 2, d: 3 }

/** 整列 12 个微操作只由起始四个字决定，不能从半途的 regs 重算 */
function stepsOf(state: C1State): readonly QuarterStep[] {
  return quarterSteps(
    state.initial[state.group[0]] as number,
    state.initial[state.group[1]] as number,
    state.initial[state.group[2]] as number,
    state.initial[state.group[3]] as number,
  ).steps
}

function describeStep(step: QuarterStep, regs: readonly [number, number, number, number]): string {
  if (step.kind === 'add') {
    const other = step.target === 'a' ? 'b' : 'd'
    return `${step.target} ← ${step.target} + ${other}  (0x${hex32(step.before)} + 0x${hex32(regs[REG_INDEX[other]] as number)})`
  }
  if (step.kind === 'xor') {
    const other = step.target === 'd' ? 'a' : 'c'
    return `${step.target} ← ${step.target} ⊕ ${other}  (0x${hex32(step.before)} ⊕ 0x${hex32(regs[REG_INDEX[other]] as number)})`
  }
  return `${step.target} ← rotl(${step.target}, ${step.amount})  (0x${hex32(step.before)})`
}

export const c1Quarter: Machine<C1State, C1Op, void> = {
  id: 'chacha.c1',

  init(seed: string, _assist: AssistConfig): C1State {
    const rng = new Rng(`c1:${seed}`)
    const key = Array.from(rng.bytes(32))
    const nonce = Array.from(rng.bytes(12))
    const counter = 1 + rng.nextInt(999)
    const initial = initialState(key, counter, nonce)
    const group = COLUMN_GROUPS[0] as readonly [number, number, number, number]
    return {
      initial,
      words: [...initial],
      group,
      step: 0,
      regs: [
        initial[group[0]] as number,
        initial[group[1]] as number,
        initial[group[2]] as number,
        initial[group[3]] as number,
      ],
      delegatedGroups: 0,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: C1State): readonly Op[] {
    if (state.finished) return []
    return state.step < 12 ? [{ kind: 'apply' }] : [{ kind: 'delegateRest' }]
  },

  expected(state: C1State): C1Op | null {
    if (state.finished) return null
    if (state.step >= 12) return { kind: 'delegateRest' }
    const step = stepsOf(state)[state.step]
    return step ? { kind: 'apply', value: step.after } : null
  },

  step(state: C1State, op: C1Op): StepResult<C1State, void> {
    if (state.finished) return illegal(state, '列轮已经完成')

    if (op.kind === 'delegateRest') {
      if (state.step < 12) return illegal(state, '先把第 0 列的 12 个微操作走完')
      const words = [...state.words]
      for (let i = 1; i < COLUMN_GROUPS.length; i++) {
        const [a, b, c, d] = COLUMN_GROUPS[i] as readonly [number, number, number, number]
        quarterRound(words, a, b, c, d)
      }
      return ok({
        ...state,
        words,
        delegatedGroups: 3,
        delegated: 3,
        phase: 3,
        finished: true,
      })
    }

    if (state.step >= 12) return illegal(state, '这一列的 12 步已经走完')
    const current = stepsOf(state)[state.step] as QuarterStep
    if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
      return illegal(state, '要填 0x00000000–0xffffffff 的 32 位结果')
    }
    if (op.value !== current.after) {
      const what =
        current.kind === 'add'
          ? `进位后回绕取低 32 位：0x${hex32(current.after)}`
          : current.kind === 'xor'
            ? `逐位异或：0x${hex32(current.after)}`
            : `移出的位要绕回另一端：0x${hex32(current.after)}`
      return fail(state, `${what}`, state.step)
    }

    const regs = [...state.regs] as [number, number, number, number]
    const targetIndex = TARGETS.indexOf(current.target)
    regs[targetIndex] = op.value >>> 0
    const words = [...state.words]
    words[state.group[targetIndex] as number] = op.value >>> 0
    const nextStep = state.step + 1
    return ok({
      ...state,
      regs,
      words,
      step: nextStep,
      phase: Math.min(3, Math.floor(nextStep / 4)),
    })
  },

  status(state: C1State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: C1State): ViewModel {
    const current = state.step < 12 ? stepsOf(state)[state.step] : undefined
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule: current
        ? [
            { label: '当前微操作', value: `${state.step + 1} / 12` },
            { label: '指令', value: describeStep(current, state.regs) },
            { label: '作用列', value: state.group.map((i) => `c${i}`).join(' · ') },
            {
              label: '运算',
              value:
                current.kind === 'add'
                  ? '32 位加法（真的进位）'
                  : current.kind === 'xor'
                    ? '逐位异或'
                    : '32 位循环左移',
            },
          ]
        : [
            { label: '当前指令', value: '其余三列交给机器执行' },
            { label: '操作', value: '对列 1 / 2 / 3 依次执行 quarterRound' },
          ],
      ledger: [
        { label: '作用列', value: `(${state.group.join(', ')})` },
        { label: '微操作', value: `${state.step} / 12`, tone: 'hand' },
        {
          label: '机器代做',
          value: `${state.delegatedGroups} / 3 列`,
          tone: state.delegatedGroups ? 'auto' : 'observe',
        },
        { label: '终局校验', value: state.finished ? '逐字等于 columnRound(initial)' : '列轮未完' },
      ],
      progress: { done: state.step + state.delegatedGroups * 12, total: 48 },
      completed: state.finished,
      delegated: state.delegatedGroups,
    }
    return view
  },

  reference(state: C1State): readonly C1Op[] {
    return referenceOf(c1Quarter, state)
  },
}

export function c1ExpectedColumn(state: C1State): readonly number[] {
  const words = [...state.initial]
  columnRound(words)
  return words
}
