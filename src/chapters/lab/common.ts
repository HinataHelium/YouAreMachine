/**
 * 机器关卡（C / P 章）共用的骨架。
 *
 * 和信号世界一样，每一关是一台有状态、可撤销、终局能和参考实现逐字对上的机器。
 * 不同的是这里没有「可逆性盖章」或概念选择题：玩家只做这台机器本来要做的事。
 * 侧栏的账本只记录状态与机器代做的量，不向玩家提问。
 */

import type { Machine, Op, StepResult } from '../../core/machine'

export interface LabMeta {
  readonly id: string
  readonly code: string
  readonly title: string
  /** 玩家扮演的执行单元 */
  readonly role: string
  readonly intro: string
  readonly minutes: number
  /** 外壳左上角的板块名，默认"机器执行"；网络世界写"网络世界" */
  readonly series?: string
}

export interface PhaseInfo {
  readonly title: string
  readonly detail: string
}

export interface RuleRow {
  readonly label: string
  readonly value: string
}

export interface LedgerRow {
  readonly label: string
  readonly value: string
  /** 亲手做的 / 机器代做的 / 观察值 */
  readonly tone?: 'hand' | 'auto' | 'observe'
}

export interface LabState {
  readonly phase: number
  readonly mistakes: number
  readonly finished: boolean
  /** 由玩家显式授权交给机器代做的步数 */
  readonly delegated: number
}

export interface LabView extends Record<string, unknown> {
  readonly phase: number
  readonly phases: readonly PhaseInfo[]
  readonly rule: readonly RuleRow[]
  readonly ledger: readonly LedgerRow[]
  readonly progress: { readonly done: number; readonly total: number }
  readonly completed: boolean
  readonly delegated: number
}

export function fail<S extends LabState>(
  state: S,
  message: string,
  divergenceAt?: number,
): StepResult<S, void> {
  return {
    ok: false,
    state: { ...state, mistakes: state.mistakes + 1 },
    misstep: { kind: 'wrong-value', message, divergenceAt },
  }
}

export function illegal<S extends LabState>(state: S, message: string): StepResult<S, void> {
  return { ok: false, state, misstep: { kind: 'illegal', message } }
}

export function ok<S>(state: S): StepResult<S, void> {
  return { ok: true, state, events: [] }
}

/** 从当前状态一路按 expected 走到终局，收集参考轨迹 */
export function referenceOf<S, O extends Op>(
  machine: Machine<S, O, void>,
  state: S,
  limit = 1024,
): readonly O[] {
  const ops: O[] = []
  let current = state
  for (let i = 0; i < limit; i++) {
    if (machine.status(current) !== 'running') break
    const op = machine.expected(current)
    if (op === null) break
    const result = machine.step(current, op)
    if (!result.ok) break
    ops.push(op)
    current = result.state
  }
  return ops
}
