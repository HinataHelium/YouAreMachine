/**
 * S4 · 滤波器 —— 你是一台差分方程状态机。
 *
 * FIR 先跑：b = [1, 2, 1]，阶跃输入，自己维护输入延迟线。
 * IIR 再加反馈：y[n] = x[n] + 2·y[n−1]，冲激响应 1, 2, 4, 8, 16 —— 极点跑出单位圆。
 * 最后调 b1，让 fs/4 的增益正好是 DC 的一半，体感"系数决定频率选择性"。
 *
 * 和自动机板块的接口：滤波器就是带延迟线状态的状态机；FIR 无反馈，IIR 有反馈。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { firOutput, frequencyResponse, iirOutput } from '../../domains/dsp'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from './common'
import { classifyResidual, fail, num, ok, probeLoss, referenceOf, residualText } from './common'

export type S4TapId = 'x0' | 'x1' | 'x2' | 'y1'

export interface S4State extends SignalState {
  readonly b: readonly number[]
  readonly fb: number
  readonly input: readonly number[]
  readonly n: number
  readonly tapped: readonly S4TapId[]
  readonly firOutputs: readonly number[]
  readonly iirOutputs: readonly number[]
  readonly feedbackSource: 'prev' | 'current' | null
  readonly revProbe: ReverseProbe | null
}

export type S4Op =
  | { readonly kind: 'tap'; readonly id: S4TapId }
  | { readonly kind: 'commit'; readonly value: number }
  | { readonly kind: 'setFeedbackSource'; readonly source: 'prev' | 'current' }
  | { readonly kind: 'setB1'; readonly value: number }
  | { readonly kind: 'reverse' }

export const S4_FIR_TAPS: readonly S4TapId[] = ['x0', 'x1', 'x2']
export const S4_IIR_TAPS: readonly S4TapId[] = ['x0', 'y1']
export const S4_FIR_OUTPUTS = 6
export const S4_IIR_OUTPUTS = 5

/**
 * 逆回放实验，两件事一起量：
 *
 *   1. 递推反解：x̂ = y / b（b[0] = 1，除得动）。FIR 的 6 个输出能原样反解回阶跃
 *      —— 有限长、零初值的这一段，形式上确实可逆。
 *   2. 逐点扫频响：把 ω 从 0 扫到 π，找 |B(ω)| 的最小值。只要某个频率上增益是 0，
 *      那个频率的稳态成分在输出里就不留任何痕迹：加进去多少都测不出来。
 *
 * 判决看最小值：|B| 扫到 0 就是不可逆（那部分信息被乘成了零），否则才轮到残差说话。
 */
export function s4Probe(state: S4State): ReverseProbe {
  const b = state.b
  const y = state.firOutputs
  const level = (y[0] ?? 0) / (b[0] as number)
  const recon: number[] = []
  for (let n = 0; n < y.length; n++) {
    let acc = y[n] ?? 0
    for (let k = 1; k < b.length; k++) {
      acc -= (b[k] as number) * (recon[n - k] ?? 0)
    }
    recon.push(acc / (b[0] as number))
  }
  let maxError = 0
  for (const value of recon) maxError = Math.max(maxError, Math.abs(value - level))

  let minGain = Number.POSITIVE_INFINITY
  let minAt = 0
  const steps = 128
  for (let i = 0; i <= steps; i++) {
    const omega = (Math.PI * i) / steps
    const gain = frequencyResponse(b, [], omega).magnitude
    if (gain < minGain) {
      minGain = gain
      minAt = omega
    }
  }

  const relative = maxError / Math.max(Math.abs(level), 1e-9)
  return {
    sent: `FIR 输出 [${y.map((value) => num(value, 2)).join(', ')}] 与 b = [${b.map((value) => num(value, 2)).join(', ')}]`,
    back: '递推反解 x̂ = y / b，再把 |B(ω)| 从 ω = 0 扫到 π',
    residual: `反解回阶跃的偏差 ${residualText(maxError)}；ω = ${num(minAt, 2)} rad 处 |B| = ${residualText(minGain)}`,
    verdict: minGain <= 1e-9 ? 'no' : classifyResidual(relative, 0.1),
  }
}

function makeState(seed: string): S4State {
  const rng = new Rng(`s4:${seed}`)
  const stepLevel = rng.nextRange(1, 2)
  const input = new Array<number>(S4_FIR_OUTPUTS).fill(stepLevel)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    b: [1, 2, 1],
    fb: 0,
    input,
    n: 0,
    tapped: [],
    firOutputs: [],
    iirOutputs: [],
    feedbackSource: null,
    revProbe: null,
  }
}

export function s4XHistory(state: S4State): number[] {
  const taps = state.phase === 0 ? 3 : 1
  return Array.from({ length: taps }, (_, k) => state.input[state.n - k] ?? 0)
}

export function s4YHistory(state: S4State): number[] {
  return state.iirOutputs.length === 0
    ? [0]
    : [state.iirOutputs[state.iirOutputs.length - 1] as number]
}

/** 当前阶段已经写出的输出 */
export function s4CurrentOutputs(state: S4State): readonly number[] {
  return state.phase === 0 ? state.firOutputs : state.iirOutputs
}

export function s4InIir(state: S4State): boolean {
  return state.phase === 1
}

export function s4RequiredTaps(state: S4State): readonly S4TapId[] {
  return state.phase === 0 ? S4_FIR_TAPS : S4_IIR_TAPS
}

/** 当前 n 下某个抽头的乘积；不存在的抽头返回 null */
export function s4Product(state: S4State, id: S4TapId): number | null {
  if (state.phase === 0) {
    const k = id === 'x0' ? 0 : id === 'x1' ? 1 : id === 'x2' ? 2 : -1
    if (k < 0) return null
    return (state.b[k] as number) * (state.input[state.n - k] ?? 0)
  }
  if (id === 'x0') return (state.b[0] as number) * (state.input[state.n] ?? 0)
  if (id === 'y1') return state.fb * (s4YHistory(state)[0] as number)
  return null
}

export function s4ExpectedOutput(state: S4State): number {
  if (state.phase === 0) {
    return firOutput(state.b, s4XHistory(state))
  }
  return iirOutput([state.b[0] as number], [state.fb], s4XHistory(state), s4YHistory(state))
}

function finishOutput(state: S4State, value: number): S4State {
  const inFir = state.phase === 0
  const outputs = [...(inFir ? state.firOutputs : state.iirOutputs), value]
  const done = outputs.length >= (inFir ? S4_FIR_OUTPUTS : S4_IIR_OUTPUTS)
  const next = {
    ...state,
    firOutputs: inFir ? outputs : state.firOutputs,
    iirOutputs: inFir ? state.iirOutputs : outputs,
    n: state.n + 1,
    tapped: [] as S4TapId[],
  }
  if (!done) return next
  if (inFir) {
    return {
      ...next,
      n: 0,
      phase: 1,
      b: [1],
      fb: 2,
      input: [1, 0, 0, 0, 0, 0],
      feedbackSource: null,
    }
  }
  return {
    ...next,
    n: 0,
    phase: 2,
    b: [1, 0, 1],
    fb: 0,
  }
}

export const s4Filter: Machine<S4State, S4Op, void> = {
  id: 'signal.filter',

  init(seed: string, _assist: AssistConfig): S4State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'tap' }, { kind: 'commit' }]
    if (state.phase === 1) {
      return state.feedbackSource === null
        ? [{ kind: 'setFeedbackSource' }]
        : [{ kind: 'tap' }, { kind: 'commit' }]
    }
    if (state.phase === 2) return [{ kind: 'setB1' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0 || state.phase === 1) {
      if (state.phase === 1 && state.feedbackSource === null) {
        return { kind: 'setFeedbackSource', source: 'prev' }
      }
      const next = s4RequiredTaps(state).find((id) => !state.tapped.includes(id))
      if (next) return { kind: 'tap', id: next }
      return { kind: 'commit', value: s4ExpectedOutput(state) }
    }
    if (state.phase === 2) return { kind: 'setB1', value: 2 }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (op.kind === 'setFeedbackSource') {
      if (state.phase !== 1) return fail(state, '现在不是选反馈来源的时候')
      if (op.source === 'current') {
        return fail(
          state,
          '你把 y[n] 用进了本周期还没算出来的输出。因果系统只能使用上一周期的 y[n−1]；用 y[n] 会让方程变成隐式的，硬件上也来不及。',
        )
      }
      return ok({ ...state, feedbackSource: 'prev' })
    }

    if (op.kind === 'setB1') {
      if (state.phase !== 2) return fail(state, '系数在最后一段才调')
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 4) {
        return fail(state, '这一关只让 b1 取 0–4 的整数')
      }
      const next = { ...state, b: [1, op.value, 1] as const }
      const dc = frequencyResponse(next.b, [], 0).magnitude
      const mid = frequencyResponse(next.b, [], Math.PI / 2).magnitude
      // 不满足目标也照样接受：曲线要先动起来，玩家才能看见系数在改什么。
      return ok(Math.abs(mid * 2 - dc) <= 1e-9 ? { ...next, phase: 3 } : next)
    }

    if (state.phase === 0 || state.phase === 1) {
      if (state.phase === 1 && state.feedbackSource === null) {
        return fail(state, '先决定反馈用 y[n−1] 还是 y[n]；这是因果性问题')
      }
      if (op.kind === 'tap') {
        if (!s4RequiredTaps(state).includes(op.id)) {
          return fail(state, '这个状态不在当前的延迟线里')
        }
        if (state.tapped.includes(op.id)) return fail(state, `抽头 ${op.id} 已经加过了`)
        const product = s4Product(state, op.id)
        if (product === null) return fail(state, '这个抽头没有系数')
        return ok({ ...state, tapped: [...state.tapped, op.id] })
      }
      if (op.kind === 'commit') {
        const missing = s4RequiredTaps(state).filter((id) => !state.tapped.includes(id))
        if (missing.length > 0) {
          return fail(state, `延迟线上还有抽头没乘：${missing.join('、')}`)
        }
        const expected = s4ExpectedOutput(state)
        if (op.value !== expected) {
          const terms = s4RequiredTaps(state)
            .map((id) => {
              const product = s4Product(state, id)
              return `${id} → ${num(product ?? 0, 2)}`
            })
            .join('，')
          return fail(
            state,
            `y[${state.n}] = ${terms}，和 = ${num(expected, 2)}。你写的是 ${op.value}。`,
          )
        }
        const next = finishOutput(state, op.value)
        return ok(next)
      }
      return fail(state, '现在做乘加')
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: s4Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS4(state)
  },

  reference(state) {
    return referenceOf(s4Filter, state)
  },
}

export function describeS4(state: S4State): SignalView {
  const phases = [
    { title: 'FIR', detail: '无反馈：只有输入延迟线' },
    { title: 'IIR', detail: '加反馈：输出也变成状态' },
    { title: '调系数', detail: 'b1 决定 fs/4 的增益' },
    { title: '逆回放', detail: '递推反解 + 扫 |B(ω)|，看有没有零点' },
  ]
  const dc = frequencyResponse(state.b, state.fb === 0 ? [] : [state.fb], 0).magnitude
  const mid = frequencyResponse(state.b, state.fb === 0 ? [] : [state.fb], Math.PI / 2).magnitude
  const sub =
    state.phase === 0
      ? state.firOutputs.length / S4_FIR_OUTPUTS
      : state.phase === 1
        ? state.feedbackSource === null
          ? 0
          : state.iirOutputs.length / S4_IIR_OUTPUTS
        : state.phase === 2
          ? state.b[1] === 2
            ? 1
            : 0.3
          : state.revProbe
            ? 1
            : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      { label: '当前状态', value: `FIR b = [${state.b.join(', ')}]；第 ${state.n} 个输出` },
      { label: '本步输入', value: 'x[n] 从左边进入延迟线，旧值右移' },
      {
        label: '输出',
        value: `y[${state.n}] = ${state.b.map((b, k) => `${b}·x[n−${k}]`).join(' + ')}`,
      },
      { label: '状态怎么变', value: '延迟线前进一格；FIR 没有反馈，状态只有 3 个输入历史' },
    )
  } else if (state.phase === 1) {
    rule.push(
      {
        label: '当前状态',
        value: `IIR y[n] = x[n] + 2·y[n−1]；反馈来源：${state.feedbackSource ?? '未选'}`,
      },
      {
        label: '本步输入',
        value:
          state.feedbackSource === null
            ? '选择反馈用 y[n−1] 还是 y[n]'
            : '维护输入与输出两条延迟线',
      },
      {
        label: '输出',
        value:
          state.feedbackSource === null
            ? '一个因果性决定'
            : `y[${state.n}] = x[${state.n}] + 2·y[${state.n - 1}]`,
      },
      {
        label: '状态怎么变',
        value: '反馈让状态包含输出历史；极点在 z = 2，冲激响应 1,2,4,8,16 发散',
      },
    )
  } else if (state.phase === 2) {
    rule.push(
      {
        label: '当前状态',
        value: `b = [1, ${state.b[1]}, 1]，DC 增益 ${num(dc, 3)}，fs/4 增益 ${num(mid, 3)}`,
      },
      { label: '本步输入', value: '调 b1，让 fs/4 的增益正好是 DC 的一半' },
      { label: '输出', value: '一条幅频响应曲线，以及一个更窄的通带' },
      { label: '状态怎么变', value: '系数直接决定零点和频率选择性' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: 'FIR 与 IIR 都跑过；b = [1, 2, 1] 的零点在 Nyquist' },
      { label: '本步输入', value: '按下逆回放：递推反解，再扫一遍频响' },
      { label: '输出', value: '反解残差与 |B(ω)| 的最小值' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '状态',
      detail:
        state.phase === 1
          ? 'IIR 的状态包含输出历史，冲激响应永不结束；反馈系数决定稳定性'
          : 'FIR 的状态只有输入历史，冲激响应在 3 个样本后归零',
      tone: 'kept' as const,
    },
    {
      domain: '频率',
      detail:
        state.phase >= 2
          ? `b = [1, 2, 1] 在 Nyquist 处增益为 0：那个频率被永久滤掉`
          : '滤波器还没有进入调系数阶段',
      tone: state.phase >= 2 ? ('lost' as const) : ('kept' as const),
    },
    {
      domain: '可逆性',
      detail: '线性滤波是可逆的，除非某个频率的增益为 0；零点一旦出现，信息就回不来',
      tone: 'partial' as const,
    },
  ]
  if (state.revProbe) losses.push(probeLoss(state.revProbe))

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 4 },
    completed: state.finished,
    revReady: state.phase === 3,
    revProbe: state.revProbe,
    revExplain: state.revProbe
      ? `两个数一起看：6 个输出的递推反解能把阶跃原样拿回来（形式上 1/h 除得动），但 |B(ω)| 在 ω = π 处是 ${num(frequencyResponse([1, 2, 1], [], Math.PI).magnitude, 3)} —— 那个频率的稳态成分被乘成 0，输出里不留任何痕迹。第 3 关的反卷积能成，是因为 h 没有零点；这里的零点一出现，可逆性就没了。`
      : '机器会把 6 个 FIR 输出按 x̂ = y / b 递推反解回输入，再把 |B(ω)| 从 0 扫到 π 找最小值。',
  }
}

export const S4_META: SignalMeta = {
  id: 's4',
  code: 'S4',
  title: '滤波器',
  role: '你是一台差分方程状态机',
  intro:
    'FIR 只有输入延迟线，IIR 把输出也接回输入。你要在两种状态机上各跑一遍，看着 IIR 的极点跑出单位圆，最后用 b1 把 fs/4 的增益调到一半。',
  minutes: 16,
}
