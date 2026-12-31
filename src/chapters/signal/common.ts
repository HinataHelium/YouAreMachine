/**
 * 信号世界关卡共用的骨架。
 *
 * 九个关卡的机器状态不一样，但对外要回答的是同一组问题：
 *   - 现在在哪一段？这一段做到多少了？
 *   - 规则卡：当前状态 + 本步输入 → 输出 + 状态怎么变
 *   - 这一关丢了什么信息？能不能从输出重建输入？
 *
 * 把这些抽出来，UI 的 SignalShell 才能对所有关卡一视同仁。
 */

import type { Machine, Op, StepResult } from '../../core/machine'

export interface SignalMeta {
  readonly id: string
  readonly code: string
  readonly title: string
  /** 玩家在这一关扮演什么机器 */
  readonly role: string
  readonly intro: string
  readonly minutes: number
  /** 外壳左上角的板块名，默认"信号世界"；语音处理子板块写"信号世界 · 语音处理" */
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

export interface LossEntry {
  /** 连续 / 离散 / 幅度 / 频率 / 相位 / 周期 …… */
  readonly domain: string
  readonly detail: string
  readonly tone: 'kept' | 'lost' | 'partial'
}

export type Reversible = 'yes' | 'no' | 'partial'

/**
 * 一次逆运算实验的测量结果。
 *
 * 可逆性在这里不是一道选择题：机器把输出送回输入、跑一遍逆运算，
 * 再和原始输入逐项比对。残差写在这里，结论由残差算出来。
 */
export interface ReverseProbe {
  /** 送进逆变换的是哪份数据 */
  readonly sent: string
  /** 逆变换做了什么、拿回了什么 */
  readonly back: string
  /** 与原始输入逐项比对的残差 */
  readonly residual: string
  /** 残差换出来的判决 */
  readonly verdict: Reversible
}

/**
 * 残差判据：相对残差 ≤ exactLimit 算精确可逆（浮点噪声以内）；
 * ≤ partialLimit 算部分可逆；再大就是不可逆。
 */
export function classifyResidual(
  relative: number,
  partialLimit: number,
  exactLimit = 1e-9,
): Reversible {
  if (!Number.isFinite(relative)) return 'no'
  if (relative <= exactLimit) return 'yes'
  return relative <= partialLimit ? 'partial' : 'no'
}

/** 逆运算实验落进信息账本的那一行 */
export function probeLoss(probe: ReverseProbe): LossEntry {
  const tone: LossEntry['tone'] =
    probe.verdict === 'yes' ? 'kept' : probe.verdict === 'partial' ? 'partial' : 'lost'
  return {
    domain: '逆回放',
    detail: `${probe.sent} → ${probe.back}：${probe.residual}`,
    tone,
  }
}

/** 判决的中文说法，UI 与复盘共用 */
export const VERDICT_LABEL: Record<Reversible, string> = {
  yes: '精确可逆',
  no: '不可逆',
  partial: '部分可逆',
}

/** 所有关卡状态都带这三个字段，SignalShell 只依赖它们 */
export interface SignalState {
  readonly phase: number
  readonly mistakes: number
  readonly finished: boolean
  /**
   * 显式授权机器代做的步数。
   *
   * FFT、逆回放残差、最小二乘拟合这类几百次运算没法用草稿纸逐项算的步骤，
   * 不假装成玩家亲手做的：点「授权机器代做」就记在这里，复盘时单独列出来。
   */
  readonly delegated?: number
}

export interface SignalView extends Record<string, unknown> {
  readonly phase: number
  readonly phases: readonly PhaseInfo[]
  readonly rule: readonly RuleRow[]
  readonly losses: readonly LossEntry[]
  readonly progress: { readonly done: number; readonly total: number }
  readonly completed: boolean
  /** 是否已经走到"该跑逆回放"的那一步 */
  readonly revReady: boolean
  /** 逆运算实验；还没跑时是 null */
  readonly revProbe: ReverseProbe | null
  /** 这道逆回放说明：要做什么、为什么这样做 */
  readonly revExplain: string
}

/** 失败一步：记一次错误，状态其余部分不动 */
export function fail<S extends SignalState>(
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

/** 成功一步 */
export function ok<S>(state: S): StepResult<S, void> {
  return { ok: true, state, events: [] }
}

/**
 * 从当前状态一路按 expected 走到终局，收集操作序列。
 * 九个关卡的 reference 都用它，省得各写一遍。
 */
export function referenceOf<S, O extends Op>(
  machine: Machine<S, O, void>,
  state: S,
  limit = 512,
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

/** 度数、弧度互转与格式化，规则卡里到处要用 */
export function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI
}

export function wrapDegrees(degrees: number): number {
  const wrapped = degrees % 360
  return wrapped < 0 ? wrapped + 360 : wrapped
}

export function formatDegrees(radians: number): string {
  return `${wrapDegrees(toDegrees(radians)).toFixed(0)}°`
}

/** 保留 digits 位小数，去掉 −0 */
export function num(value: number, digits = 2): string {
  const rounded = Number(value.toFixed(digits))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

/** 残差显示：太小就用科学计数，免得一串 0 看不出那是浮点噪声 */
export function residualText(value: number): string {
  if (value === 0) return '0'
  if (Math.abs(value) < 1e-3) return value.toExponential(1)
  return num(value, 3)
}

/** 复数数组 → 表里的字符串 */
export function complexRows(
  values: readonly { readonly re: number; readonly im: number }[],
): string[] {
  return values.map((value) => {
    const re = num(value.re, 2)
    const im = num(value.im, 2)
    if (Number(re) === 0 && Number(im) === 0) return '0'
    if (Number(re) === 0) return `${im}j`
    if (Number(im) === 0) return re
    return `${re} ${Number(im) < 0 ? '−' : '+'} ${Math.abs(Number(im))}j`
  })
}
