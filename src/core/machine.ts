/**
 * 统一机器协议。
 *
 * 四个板块（密码学 / 网络 / 系统 / 语法）共用这一套接口。
 * 新增一章 = 实现一个 Machine + 一个 view 映射 + 若干渲染组件，不碰框架。
 *
 * 铁律：实现必须纯函数、无 DOM、无时钟、无 Math.random。
 * 同 seed 必须得到同状态，否则撤销、回放、分歧定位全部失效。
 */

/** 一次微操作：玩家作为机器执行的一个原子动作 */
export interface Op {
  readonly kind: string
}

/** 辅助等级配置，见 docs/architecture.md §5 */
export interface AssistConfig {
  /** L1 引导 / L2 练习 / L3 标准 / L4 考试 */
  readonly level: 1 | 2 | 3 | 4
  /** 是否允许"信任剩余"，把剩下的交给机器代做 */
  readonly allowTrust: boolean
  readonly showLookupHints: boolean
  readonly timed: boolean
}

export const ASSIST_GUIDED: AssistConfig = {
  level: 1,
  allowTrust: false,
  showLookupHints: true,
  timed: false,
}

export const ASSIST_STANDARD: AssistConfig = {
  level: 3,
  allowTrust: true,
  showLookupHints: false,
  timed: true,
}

export type MisstepKind = 'illegal' | 'wrong-value' | 'wrong-target'

/** 失败原因。比"错了"更有信息量的是 divisionAt —— 你从哪一步开始错 */
export interface Misstep {
  readonly kind: MisstepKind
  readonly message: string
  /** 与参考轨迹第一次分歧的 op 序号 */
  readonly divergenceAt?: number
}

export type StepResult<S, E> =
  | {
      readonly ok: true
      readonly state: S
      readonly events: readonly E[]
      /** 这一步是机器代做的（"信任剩余"），复盘时要单独标出 */
      readonly auto?: boolean
    }
  | { readonly ok: false; readonly state: S; readonly misstep: Misstep }

export type MachineStatus = 'running' | 'solved' | 'failed'

export type ViewModel = Record<string, unknown>

export interface Machine<S, O extends Op, E> {
  /** 章节 + 关卡标识，如 "aes.round" */
  readonly id: string

  /** 确定性初始化：同 seed + 同配置 ⇒ 同状态 */
  init(seed: string, assist: AssistConfig): S

  /**
   * 此刻可作用的目标集合。
   *
   * 对"无取值"的操作（如确认某一行位移），这里就是完整答案空间；
   * 对"要填值"的操作（如填一个字节），这里只列出**可作用的目标**，
   * 具体取值由 step 校验 —— 不可能把 256 种取值全枚举出来当"合法操作"。
   */
  legal(state: S): readonly Op[]

  /** 完美执行下的规范下一步；通关后返回 null */
  expected(state: S): O | null

  step(state: S, op: O): StepResult<S, E>

  status(state: S): MachineStatus

  /** 纯数据视图模型，渲染层只读它 */
  view(state: S): ViewModel

  /** 从当前状态到通关的规范操作序列（分歧定位 / 复盘 / 考试生成用） */
  reference(state: S): readonly O[]
}

export interface RunResult<S, O extends Op, E> {
  readonly ok: boolean
  readonly states: readonly S[]
  readonly ops: readonly O[]
  readonly events: readonly E[]
  readonly misstep?: Misstep
}

/**
 * 自动跑到终局。用于"信任剩余"、自动演示和测试。
 * 这也是分歧定位的基础：把玩家轨迹和 reference 轨迹逐步比对。
 */
export function runToEnd<S, O extends Op, E>(
  machine: Machine<S, O, E>,
  initial: S,
  limit = 100_000,
): RunResult<S, O, E> {
  const states: S[] = [initial]
  const ops: O[] = []
  const events: E[] = []
  let state = initial

  for (let i = 0; i < limit; i++) {
    if (machine.status(state) !== 'running') break
    const next = machine.expected(state)
    if (next === null) break
    const result = machine.step(state, next)
    if (!result.ok) {
      return { ok: false, states, ops, events, misstep: result.misstep }
    }
    state = result.state
    ops.push(next)
    events.push(...result.events)
    states.push(state)
  }

  return { ok: machine.status(state) === 'solved', states, ops, events }
}

/** 逐步比对两条轨迹，返回第一次分歧的下标；完全一致返回 -1 */
export function firstDivergence<O extends Op>(
  actual: readonly O[],
  expected: readonly O[],
): number {
  const n = Math.min(actual.length, expected.length)
  for (let i = 0; i < n; i++) {
    const a = actual[i]
    const b = expected[i]
    if (a === undefined || b === undefined) return i
    if (!sameOp(a, b)) return i
  }
  return actual.length === expected.length ? -1 : n
}

function sameOp(a: Op, b: Op): boolean {
  // Op 只约束了 kind，具体关卡会带上自己的参数，这里按实际存在的键逐个比较
  const left = a as unknown as Record<string, unknown>
  const right = b as unknown as Record<string, unknown>
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    if (left[key] !== right[key]) return false
  }
  return true
}
