/**
 * 通用「步骤题」机器。
 *
 * PRNG 家族和信号世界共用同一套骨架：一串「填值 / 选择」的步骤。
 * 抽到 core 之后，新板块只要写一个 build(rng) 就能出一关。
 *
 * 每题可以带一段 plot 数据，让 UI 顺手画出波形 —— 题目自带它的图，不要另塞状态。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from './machine'

export type StepInputKind = 'hex32' | 'int'

export interface StepQuestion {
  readonly kind: 'value' | 'option'
  readonly prompt: string
  readonly answer: number
  readonly options?: readonly string[]
  readonly explain: string
  /** 数值题的输入形式，默认 hex32 */
  readonly input?: StepInputKind
  /** 题干要顺带画出来的波形 */
  readonly plot?: readonly number[]
  readonly plotLabel?: string
}

export interface StepState {
  readonly steps: readonly StepQuestion[]
  readonly index: number
  readonly mistakes: number
  readonly finished: boolean
}

export type StepOp =
  | { readonly kind: 'value'; readonly value: number }
  | { readonly kind: 'option'; readonly index: number }

export function formatAnswer(step: StepQuestion): string {
  if (step.kind === 'option') return step.options?.[step.answer] ?? ''
  return step.input === 'int'
    ? String(step.answer)
    : `0x${(step.answer >>> 0).toString(16).padStart(8, '0')}`
}

export function makeStepMachine(
  id: string,
  build: (seed: string) => StepQuestion[],
): Machine<StepState, StepOp, void> {
  return {
    id,
    init(seed: string, _assist: AssistConfig): StepState {
      return { steps: build(seed), index: 0, mistakes: 0, finished: false }
    },
    legal(state: StepState): readonly Op[] {
      const step = state.steps[state.index]
      if (!step) return []
      return step.kind === 'value' ? [{ kind: 'value' }] : [{ kind: 'option' }]
    },
    expected(state: StepState): StepOp | null {
      const step = state.steps[state.index]
      if (!step) return null
      return step.kind === 'value'
        ? { kind: 'value', value: step.answer }
        : { kind: 'option', index: step.answer }
    },
    step(state: StepState, op: StepOp): StepResult<StepState, void> {
      const step = state.steps[state.index]
      if (!step) {
        return { ok: false, state, misstep: { kind: 'illegal', message: '这一关做完了' } }
      }
      const same =
        step.kind === 'value'
          ? op.kind === 'value' && op.value === step.answer
          : op.kind === 'option' && op.index === step.answer
      if (!same) {
        return {
          ok: false,
          state: { ...state, mistakes: state.mistakes + 1 },
          misstep: {
            kind: 'wrong-value',
            message: `不是这个。正确答案：${formatAnswer(step)}`,
            divergenceAt: state.index,
          },
        }
      }
      const index = state.index + 1
      return {
        ok: true,
        state: { ...state, index, finished: index >= state.steps.length },
        events: [],
      }
    },
    status(state: StepState) {
      return state.finished ? 'solved' : 'running'
    },
    view(state: StepState): ViewModel {
      return { index: state.index, total: state.steps.length, mistakes: state.mistakes }
    },
    reference(state: StepState): readonly StepOp[] {
      return state.steps
        .slice(state.index)
        .map((step) =>
          step.kind === 'value'
            ? { kind: 'value', value: step.answer }
            : { kind: 'option', index: step.answer },
        )
    },
  }
}
