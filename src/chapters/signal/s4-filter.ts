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
import type { Reversible, RuleRow, SignalMeta, SignalState, SignalView } from './common'
import { fail, num, ok, referenceOf } from './common'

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
  readonly revAnswer: Reversible | null
}

export type S4Op =
  | { readonly kind: 'tap'; readonly id: S4TapId }
  | { readonly kind: 'commit'; readonly value: number }
  | { readonly kind: 'setFeedbackSource'; readonly source: 'prev' | 'current' }
  | { readonly kind: 'setB1'; readonly value: number }
  | { readonly kind: 'reversibility'; readonly value: Reversible }

export const S4_FIR_TAPS: readonly S4TapId[] = ['x0', 'x1', 'x2']
export const S4_IIR_TAPS: readonly S4TapId[] = ['x0', 'y1']
export const S4_FIR_OUTPUTS = 6
export const S4_IIR_OUTPUTS = 5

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
    revAnswer: null,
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
    return [{ kind: 'reversibility' }]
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
    return { kind: 'reversibility', value: 'no' }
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

    if (op.kind !== 'reversibility') return fail(state, '回答可逆性问题')
    if (op.value === 'yes') {
      return fail(
        state,
        '不能。b = [1, 2, 1] 在 ω = π 处增益正好是 1 − 2 + 1 = 0：Nyquist 那个频率被彻底抹掉，输出里没有任何关于它的信息。',
      )
    }
    if (op.value === 'partial') {
      return fail(
        state,
        '不是"部分"：被零点滤掉的频率是永久消失，不是被削弱；你无法从输出里把它找回来。',
      )
    }
    return ok({ ...state, revAnswer: op.value, finished: true })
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
    { title: '可逆性', detail: '被零点滤掉的频率回得来吗' },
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
          : state.revAnswer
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
      { label: '本步输入', value: '判断：滤波之后能还原原信号吗' },
      { label: '输出', value: '一个可逆性结论' },
      { label: '状态怎么变', value: '结论写进信息账本' },
    )
  }

  const losses = [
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

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 4 },
    completed: state.finished,
    revReady: state.phase === 3,
    revQuestion: '滤波之后，能从输出还原原信号吗？',
    revAnswer: state.revAnswer,
    revExplain:
      state.revAnswer === 'no'
        ? `不能。b = [1, 2, 1] 在 ω = π 处增益为 ${num(frequencyResponse([1, 2, 1], [], Math.PI).magnitude, 3)}；被乘成 0 的频率在输出里没有任何痕迹。这和第 3 关"卷积可逆"的差别就在这里：h 有没有零点。`
        : '',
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
