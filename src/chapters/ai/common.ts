/**
 * AI 板块共用骨架。
 *
 * 大部分关卡是「按固定顺序手填一串中间值」：每一步给规则提示，
 * 错了不泄露答案；终局由域函数逐项对拍。这个构造器把机器部分收敛成一份规格。
 */

import type { AssistConfig, Machine, Op, StepResult } from '../../core/machine'
import type { LabMeta, LabState, LedgerRow, PhaseInfo, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

/** 浮点手填容差。 */
export function approx(value: number, expected: number, tol: number): boolean {
  return Math.abs(value - expected) <= tol
}

export type NumOp = { readonly kind: 'num'; readonly value: number }
export type AiNumState<S extends LabState> = S & { readonly nums: readonly number[] }

export interface NumMachineSpec<S extends LabState> {
  readonly machineId: string
  /** 依次要填的量，与 state.nums 对齐 */
  readonly keys: readonly string[]
  /** 每个量填错时的提示（只讲规则，不报正确值） */
  readonly hints: readonly string[]
  /** 每个量的容差；整数位填 0 */
  readonly tolerances: readonly number[]
  readonly init: (seed: string, assist: AssistConfig) => AiNumState<S>
  readonly expectedNums: (state: AiNumState<S>) => readonly number[]
  readonly phases: readonly PhaseInfo[]
  readonly rules: readonly RuleRow[]
  readonly ledger: (state: AiNumState<S>) => readonly LedgerRow[]
  readonly meta: LabMeta
}

export interface NumLevelState extends LabState {
  readonly nums: readonly number[]
}

/** 构造一台「按序手填数字」的机器。终局 = nums 与域函数逐项相等。 */
export function makeNumMachine<S extends NumLevelState>(
  spec: NumMachineSpec<S>,
): Machine<AiNumState<S>, NumOp, void> {
  const finished = (state: AiNumState<S>) => state.nums.length >= spec.keys.length

  const machine: Machine<AiNumState<S>, NumOp, void> = {
    id: spec.machineId,

    init(seed, assist) {
      return spec.init(seed, assist)
    },

    legal(state) {
      if (finished(state)) return []
      return [{ kind: 'num', value: 0 }]
    },

    expected(state): NumOp | null {
      if (finished(state)) return null
      const value = spec.expectedNums(state)[state.nums.length] as number
      return { kind: 'num', value }
    },

    step(state, op): StepResult<AiNumState<S>, void> {
      if (finished(state)) return fail(state, '这一关已经做完了')
      if (op.kind !== 'num') return fail(state, '写出当前问的那个数')
      const index = state.nums.length
      const expected = spec.expectedNums(state)[index] as number
      const tol = spec.tolerances[index] as number
      if (!approx(op.value, expected, tol)) {
        return fail(state, spec.hints[index] as string)
      }
      const nums = [...state.nums, op.value]
      return ok({
        ...state,
        nums,
        finished: nums.length >= spec.keys.length,
        phase: Math.min(nums.length, spec.phases.length - 1),
      })
    },

    status(state) {
      return finished(state) ? 'solved' : 'running'
    },

    view(state) {
      const done = finished(state)
      const rows = spec.ledger(state)
      const ledger: LedgerRow[] = [
        ...rows,
        {
          label: '已填中间值',
          value:
            state.nums.length === 0
              ? '—'
              : state.nums
                  .map((v, i) => `${spec.keys[i]}=${v}`)
                  .join(' ')
                  .concat(done ? '' : ' …'),
        },
      ]
      return {
        phase: Math.min(state.nums.length, spec.phases.length - 1),
        phases: spec.phases,
        rule: spec.rules,
        ledger,
        progress: { done: state.nums.length, total: spec.keys.length },
        completed: done,
        delegated: state.delegated,
      }
    },

    reference(state) {
      return referenceOf(machine, state)
    },
  }
  return machine
}

export type AiOp = Op
