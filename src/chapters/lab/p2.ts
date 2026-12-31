/**
 * P2 · PCG 输出置换单元
 *
 * 每个时钟分三步执行：LCG 推进状态 → x ^= x >>> 18 → rotl(x, 27)。
 * 8 个时钟把「原始 LCG 低位」和「PCG 输出低位」并排摊开，全是机器操作。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { hex32, lcgNext, pcgOutput, pcgShift, rotl32 } from '../../domains/prng'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export const P2_CYCLES = 8

export interface P2State extends LabState {
  readonly initial: number
  readonly state: number
  readonly cycle: number
  readonly stage: 'advance' | 'shift' | 'rotate'
  readonly rawLane: readonly number[]
  readonly shiftedLane: readonly number[]
  readonly pcgLane: readonly number[]
}

export type P2Op =
  | { readonly kind: 'advance'; readonly value: number }
  | { readonly kind: 'shift'; readonly value: number }
  | { readonly kind: 'rotate'; readonly value: number }

const PHASES = [
  { title: '时钟 01–04', detail: '状态推进 → 右移异或 → 循环左移 27' },
  { title: '时钟 05–08', detail: '对照原始 LCG 与 PCG 输出的低 8 位' },
] as const

export const p2Pcg: Machine<P2State, P2Op, void> = {
  id: 'prng.p2',

  init(seed: string, _assist: AssistConfig): P2State {
    const rng = new Rng(`p2:${seed}`)
    const initial = rng.nextU32()
    return {
      initial,
      state: initial,
      cycle: 0,
      stage: 'advance',
      rawLane: [],
      shiftedLane: [],
      pcgLane: [],
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: P2State): readonly Op[] {
    if (state.finished) return []
    return [{ kind: state.stage }]
  },

  expected(state: P2State): P2Op | null {
    if (state.finished) return null
    if (state.stage === 'advance') return { kind: 'advance', value: lcgNext(state.state) }
    if (state.stage === 'shift') return { kind: 'shift', value: pcgShift(state.state) }
    const shifted = state.shiftedLane[state.shiftedLane.length - 1] as number
    return { kind: 'rotate', value: rotl32(shifted, 27) }
  },

  step(state: P2State, op: P2Op): StepResult<P2State, void> {
    if (state.finished) return illegal(state, '8 个时钟已经全部完成')
    if (op.kind !== state.stage) {
      return illegal(
        state,
        state.stage === 'advance'
          ? '先推进 LCG 状态'
          : state.stage === 'shift'
            ? '先做 x ^= x >>> 18'
            : '最后做循环左移 27',
      )
    }
    if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
      return illegal(state, '要填 0x00000000–0xffffffff 的 32 位值')
    }

    if (op.kind === 'advance') {
      const next = lcgNext(state.state)
      if (op.value !== next) {
        return fail(
          state,
          `state ← (1664525 · 0x${hex32(state.state)} + 1013904223) mod 2³² 的结果不是 0x${hex32(op.value)}。`,
          state.cycle * 3,
        )
      }
      return ok({
        ...state,
        state: next,
        rawLane: [...state.rawLane, next],
        stage: 'shift',
      })
    }

    if (op.kind === 'shift') {
      const shifted = pcgShift(state.state)
      if (op.value !== shifted) {
        return fail(
          state,
          `x ← x ⊕ (x >>> 18)：把 0x${hex32(state.state)} 右移 18 位是 0x${hex32(state.state >>> 18)}，异或后不是 0x${hex32(op.value)}。`,
          state.cycle * 3 + 1,
        )
      }
      return ok({
        ...state,
        shiftedLane: [...state.shiftedLane, shifted],
        stage: 'rotate',
      })
    }

    const shifted = state.shiftedLane[state.shiftedLane.length - 1] as number
    const output = rotl32(shifted, 27)
    if (op.value !== output) {
      return fail(
        state,
        `x ← rotl(x, 27)：把 0x${hex32(shifted)} 循环左移 27 位（也就是右移 5 位再接回低位）不是 0x${hex32(op.value)}。`,
        state.cycle * 3 + 2,
      )
    }
    const cycle = state.cycle + 1
    return ok({
      ...state,
      pcgLane: [...state.pcgLane, output],
      cycle,
      stage: 'advance',
      phase: cycle <= 4 ? 0 : 1,
      finished: cycle >= P2_CYCLES,
    })
  },

  status(state: P2State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: P2State): ViewModel {
    const instruction =
      state.stage === 'advance'
        ? 'state ← (1664525 · state + 1013904223) mod 2³²'
        : state.stage === 'shift'
          ? `x ← x ⊕ (x >>> 18)　(0x${hex32(state.state)})`
          : `x ← rotl(x, 27)　(0x${hex32(state.shiftedLane[state.shiftedLane.length - 1] ?? 0)})`
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule: [
        { label: '当前指令', value: instruction },
        { label: '时钟', value: `${state.cycle + 1} / ${P2_CYCLES}` },
        {
          label: '流水线级',
          value:
            state.stage === 'advance'
              ? '状态推进'
              : state.stage === 'shift'
                ? '输出置换 1/2'
                : '输出置换 2/2',
        },
        { label: '本步输入', value: '这一级之后的 32 位值（自己算，8 位十六进制）' },
      ],
      ledger: [
        { label: '已完成时钟', value: `${state.cycle} / ${P2_CYCLES}`, tone: 'hand' },
        { label: '内部状态', value: `0x${hex32(state.state)}` },
        {
          label: 'raw 低位',
          value:
            state.rawLane.map((v) => (v & 0xff).toString(16).padStart(2, '0')).join(' ') || '—',
        },
        {
          label: 'pcg 低位',
          value:
            state.pcgLane.map((v) => (v & 0xff).toString(16).padStart(2, '0')).join(' ') || '—',
        },
      ],
      progress: {
        done: state.cycle * 3 + (state.stage === 'advance' ? 0 : state.stage === 'shift' ? 1 : 2),
        total: P2_CYCLES * 3,
      },
      completed: state.finished,
      delegated: 0,
    }
    return view
  },

  reference(state: P2State): readonly P2Op[] {
    return referenceOf(p2Pcg, state)
  },
}

export function p2ExpectedPcgLane(state: P2State): readonly number[] {
  const out: number[] = []
  let x = state.initial
  for (let i = 0; i < P2_CYCLES; i++) {
    x = lcgNext(x)
    out.push(pcgOutput(x))
  }
  return out
}
