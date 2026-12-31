/**
 * P3 · tempering + 状态恢复工作台
 *
 * 玩家先逐条执行 4 步 tempering，再对 8 个输出逐字执行逆 tempering，
 * 把 N=8 玩具 MT 的状态字全部恢复出来；最后显式授权机器代做真实 MT 剩余的 616 字。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { hex32, Mt19937Small, temper, temperSteps, untemper } from '../../domains/prng'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export const TOY_MT_N = 8
export const REAL_MT_N = 624

export interface P3State extends LabState {
  readonly word: number
  readonly temperStep: number
  readonly tempered: number | null
  readonly observed: readonly number[]
  readonly recovered: readonly (number | null)[]
  readonly recoverCursor: number
  readonly trusted: number
}

export type P3Op =
  | { readonly kind: 'temperStep'; readonly value: number }
  | { readonly kind: 'untemper'; readonly value: number }
  | { readonly kind: 'trustRest' }

const PHASES = [
  { title: 'tempering 4 步', detail: '逐条执行右移异或、掩码左移异或' },
  { title: '状态恢复 8 字', detail: '对 N=8 玩具 MT 的输出逐字逆 tempering' },
  { title: '信任剩余 616 字', detail: '真实 MT 是 624 字，剩余交给机器并记账' },
] as const

export const p3Mt: Machine<P3State, P3Op, void> = {
  id: 'prng.p3',

  init(seed: string, _assist: AssistConfig): P3State {
    const rng = new Rng(`p3:${seed}`)
    const word = rng.nextU32()
    const mt = new Mt19937Small(rng.nextU32(), TOY_MT_N)
    const observed = Array.from({ length: TOY_MT_N }, () => mt.nextU32())
    return {
      word,
      temperStep: 0,
      tempered: null,
      observed,
      recovered: Array.from({ length: TOY_MT_N }, () => null),
      recoverCursor: 0,
      trusted: 0,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: P3State): readonly Op[] {
    if (state.finished) return []
    if (state.temperStep < 4) return [{ kind: 'temperStep' }]
    if (state.recoverCursor < TOY_MT_N) return [{ kind: 'untemper' }]
    return [{ kind: 'trustRest' }]
  },

  expected(state: P3State): P3Op | null {
    if (state.finished) return null
    if (state.temperStep < 4) {
      const step = temperSteps(state.word)[state.temperStep]
      return step ? { kind: 'temperStep', value: step.after } : null
    }
    if (state.recoverCursor < TOY_MT_N) {
      return { kind: 'untemper', value: untemper(state.observed[state.recoverCursor] as number) }
    }
    return { kind: 'trustRest' }
  },

  step(state: P3State, op: P3Op): StepResult<P3State, void> {
    if (state.finished) return illegal(state, 'tempering 与状态恢复都已完成')

    if (op.kind === 'temperStep') {
      if (state.temperStep >= 4) return illegal(state, '4 步 tempering 已走完')
      const step = temperSteps(state.word)[state.temperStep] as {
        label: string
        before: number
        after: number
      }
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
        return illegal(state, '要填 0x00000000–0xffffffff 的 32 位结果')
      }
      if (op.value !== step.after) {
        return fail(
          state,
          `${step.label}：0x${hex32(step.before)} → 0x${hex32(step.after)}`,
          state.temperStep,
        )
      }
      const temperStep = state.temperStep + 1
      return ok({
        ...state,
        temperStep,
        tempered: temperStep === 4 ? step.after : null,
        phase: temperStep === 4 ? 1 : 0,
      })
    }

    if (op.kind === 'untemper') {
      if (state.temperStep < 4) return illegal(state, '先走完 4 步 tempering')
      if (state.recoverCursor >= TOY_MT_N) return illegal(state, '8 个状态字已经恢复完')
      const output = state.observed[state.recoverCursor] as number
      const expected = untemper(output)
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
        return illegal(state, '要填 0x00000000–0xffffffff 的 32 位状态字')
      }
      if (op.value !== expected) {
        return fail(
          state,
          `输出 0x${hex32(output)} 逆 tempering 后的状态字是 0x${hex32(expected)}（从低位往高位逐位反推）`,
          state.recoverCursor,
        )
      }
      const recovered = [...state.recovered]
      recovered[state.recoverCursor] = expected
      const recoverCursor = state.recoverCursor + 1
      return ok({
        ...state,
        recovered,
        recoverCursor,
        phase: recoverCursor === TOY_MT_N ? 2 : 1,
      })
    }

    if (state.temperStep < 4 || state.recoverCursor < TOY_MT_N) {
      return illegal(state, '先完成 tempering 与 8 个状态字的恢复')
    }
    const rest = REAL_MT_N - TOY_MT_N
    return ok({
      ...state,
      trusted: rest,
      delegated: rest,
      phase: 2,
      finished: true,
    })
  },

  status(state: P3State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: P3State): ViewModel {
    const step = state.temperStep < 4 ? temperSteps(state.word)[state.temperStep] : undefined
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule: step
        ? [
            { label: '当前指令', value: `${state.temperStep + 1} / 4 · ${step.label}` },
            { label: '输入', value: `0x${hex32(step.before)}` },
            { label: '位运算', value: '逐位异或 + 掩码截断' },
            { label: '提示', value: '左移那两步的高位会丢掉，逆推时要从低位往高位逐位解' },
          ]
        : state.recoverCursor < TOY_MT_N
          ? [
              {
                label: '当前指令',
                value: `untemper(0x${hex32(state.observed[state.recoverCursor] as number)})`,
              },
              { label: '输出序号', value: `${state.recoverCursor + 1} / ${TOY_MT_N}` },
              { label: '逆运算', value: '撤销最后一步 → 掩码左移两步 → 右移 11 位' },
            ]
          : [
              { label: '当前指令', value: `授权机器补齐真实 MT 的 ${REAL_MT_N - TOY_MT_N} 个字` },
              {
                label: '记录',
                value: `已亲手恢复 ${TOY_MT_N} 字，代做 ${REAL_MT_N - TOY_MT_N} 字`,
              },
            ],
      ledger: [
        { label: 'temper 进度', value: `${state.temperStep} / 4`, tone: 'hand' },
        { label: '恢复状态字', value: `${state.recoverCursor} / ${TOY_MT_N}`, tone: 'hand' },
        { label: '真实 MT 规模', value: `${REAL_MT_N} 字` },
        {
          label: '机器代做',
          value: `${state.trusted} 字`,
          tone: state.trusted ? 'auto' : 'observe',
        },
      ],
      progress: {
        done: state.temperStep + state.recoverCursor + (state.finished ? 1 : 0),
        total: 4 + TOY_MT_N + 1,
      },
      completed: state.finished,
      delegated: state.delegated,
    }
    return view
  },

  reference(state: P3State): readonly P3Op[] {
    return referenceOf(p3Mt, state)
  },
}

export function p3ExpectedRecovered(state: P3State): readonly number[] {
  return state.observed.map(untemper)
}

export function p3ExpectedTempered(state: P3State): number {
  return temper(state.word)
}
