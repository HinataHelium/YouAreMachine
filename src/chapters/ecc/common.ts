/**
 * 椭圆曲线板块共用骨架：沿用手填数字序列的机器模式（与 AI 板块同构）。
 */

import type { AssistConfig, Machine, Op, StepResult } from '../../core/machine'
import type { LabMeta, LabState, LedgerRow, PhaseInfo, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export function approx(value: number, expected: number, tol: number): boolean {
  return Math.abs(value - expected) <= tol
}

export type NumOp = { readonly kind: 'num'; readonly value: number }

export interface NumLevelState extends LabState {
  readonly nums: readonly number[]
}

export interface NumMachineSpec<S extends NumLevelState> {
  readonly machineId: string
  readonly keys: readonly string[]
  readonly hints: readonly string[]
  readonly tolerances: readonly number[]
  readonly init: (seed: string, assist: AssistConfig) => S
  readonly expectedNums: (state: S) => readonly number[]
  readonly phases: readonly PhaseInfo[]
  readonly rules: readonly RuleRow[]
  readonly ledger: (state: S) => readonly LedgerRow[]
  readonly meta: LabMeta
}

export function makeNumMachine<S extends NumLevelState>(
  spec: NumMachineSpec<S>,
): Machine<S, NumOp, void> {
  const finished = (state: S) => state.nums.length >= spec.keys.length

  const machine: Machine<S, NumOp, void> = {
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

    step(state, op): StepResult<S, void> {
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

export type EccOp = Op
