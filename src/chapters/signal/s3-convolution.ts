/**
 * S3 · 卷积与相关 —— 你是一台滑动乘加器。
 *
 * 这一关把"延迟线"摊开：窗口里是哪几个数、乘的是 h 的哪一项、加出来是多少。
 * 卷积必须先翻转 h；相关不翻转。玩家如果直接把 h 正着滑，会被告知"你算的是相关"。
 *
 * 每个输出都要求玩家自己把乘积累加起来再写进去 —— 机器只负责把乘积摆出来。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import { convolveAt, correlateAt, reverse } from '../../domains/dsp'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from './common'
import { classifyResidual, fail, num, ok, probeLoss, referenceOf, residualText } from './common'

export type S3Mode = 'conv' | 'corr'

export interface S3State extends SignalState {
  readonly x: readonly number[]
  readonly h: readonly number[]
  readonly mode: S3Mode
  readonly flipped: boolean
  readonly n: number
  readonly tapped: readonly number[]
  readonly convOutputs: readonly number[]
  readonly corrOutputs: readonly number[]
  readonly revProbe: ReverseProbe | null
}

export type S3Op =
  | { readonly kind: 'toggleFlip'; readonly values?: readonly number[] }
  | { readonly kind: 'switchMode'; readonly mode: S3Mode }
  | { readonly kind: 'tap'; readonly k: number }
  | { readonly kind: 'commit'; readonly value: number }
  | { readonly kind: 'reverse' }

export interface S3Tap {
  readonly k: number
  readonly xIndex: number
  readonly xValue: number
  readonly coefficient: number
  readonly product: number
  readonly tapped: boolean
}

/**
 * 逆回放实验：已知 h 和卷积输出，用反卷积把 x 一个个代回来。
 *
 * y[n] = Σ h[k]·x[n−k]，h[0] ≠ 0，所以可以按 n 从小到大递推：
 * x̂[n] = (y[n] − Σ_{k≥1} h[k]·x̂[n−k]) / h[0]。
 * 代回来的 5 个数和原输入逐项比 —— 残差是不是零，就是这次实验的全部答案。
 */
export function s3Probe(state: S3State): ReverseProbe {
  const h = state.h
  const y = state.convOutputs
  const recon: number[] = []
  for (let n = 0; n < state.x.length; n++) {
    let acc = y[n] ?? 0
    for (let k = 1; k < h.length; k++) {
      acc -= (h[k] as number) * (recon[n - k] ?? 0)
    }
    recon.push(acc / (h[0] as number))
  }
  let maxError = 0
  for (let n = 0; n < state.x.length; n++) {
    maxError = Math.max(maxError, Math.abs((recon[n] as number) - (state.x[n] as number)))
  }
  const peak = Math.max(...state.x.map((value) => Math.abs(value)), 1)
  const relative = maxError / peak
  return {
    sent: `卷积输出 [${y.map((value) => num(value, 2)).join(', ')}] 与 h = [${h.map((value) => num(value, 2)).join(', ')}]`,
    back: '反卷积递推 x̂[n] = (y[n] − Σ h[k]·x̂[n−k]) / h[0]',
    residual: `重建输入 [${recon.map((value) => num(value, 2)).join(', ')}]，最大偏差 ${residualText(maxError)}`,
    verdict: classifyResidual(relative, 0.1),
  }
}

function makeState(seed: string): S3State {
  const rng = new Rng(`s3:${seed}`)
  const x = Array.from({ length: 5 }, () => rng.nextRange(1, 3))
  const h = Array.from({ length: 2 }, () => rng.nextRange(1, 2))
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    x,
    h,
    mode: 'conv',
    flipped: false,
    n: 0,
    tapped: [],
    convOutputs: [],
    corrOutputs: [],
    revProbe: null,
  }
}

export function s3Kernel(state: S3State): number[] {
  return state.flipped ? reverse(state.h) : [...state.h]
}

/** 当前窗口里的所有抽头；x 越界的位置补 0 */
export function s3Taps(state: S3State): S3Tap[] {
  const kernel = s3Kernel(state)
  const m = state.h.length
  return kernel.map((coefficient, k) => {
    const xIndex = state.mode === 'conv' ? state.n - (m - 1) + k : state.n + k
    const xValue = xIndex >= 0 && xIndex < state.x.length ? (state.x[xIndex] as number) : 0
    return {
      k,
      xIndex,
      xValue,
      coefficient,
      product: xValue * coefficient,
      tapped: state.tapped.includes(k),
    }
  })
}

export function s3ExpectedOutput(state: S3State): number {
  return state.mode === 'conv'
    ? convolveAt(state.x, state.h, state.n)
    : correlateAt(state.x, state.h, state.n)
}

export function s3OutputCount(state: S3State): number {
  return state.mode === 'conv'
    ? state.x.length + state.h.length - 1
    : Math.max(0, state.x.length - state.h.length + 1)
}

function activeOutputs(state: S3State): readonly number[] {
  return state.mode === 'conv' ? state.convOutputs : state.corrOutputs
}

function commitOutput(state: S3State, value: number): S3State {
  const outputs = [...activeOutputs(state), value]
  const done = state.n + 1 >= s3OutputCount(state)
  const nextPhase = done ? (state.mode === 'conv' ? 1 : 3) : state.phase
  return {
    ...state,
    convOutputs: state.mode === 'conv' ? outputs : state.convOutputs,
    corrOutputs: state.mode === 'corr' ? outputs : state.corrOutputs,
    n: state.n + 1,
    tapped: [],
    phase: nextPhase,
  }
}

export const s3Convolution: Machine<S3State, S3Op, void> = {
  id: 'signal.convolution',

  init(seed: string, _assist: AssistConfig): S3State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'toggleFlip' }, { kind: 'tap' }, { kind: 'commit' }]
    if (state.phase === 1) return [{ kind: 'switchMode' }]
    if (state.phase === 2) return [{ kind: 'tap' }, { kind: 'commit' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0 && !state.flipped)
      return { kind: 'toggleFlip', values: [...state.h].reverse() }
    if (state.phase === 1) return { kind: 'switchMode', mode: 'corr' }
    if (state.phase === 0 || state.phase === 2) {
      const m = state.h.length
      const nextTap = Array.from({ length: m }, (_, k) => k).find((k) => !state.tapped.includes(k))
      if (nextTap !== undefined) return { kind: 'tap', k: nextTap }
      return { kind: 'commit', value: s3ExpectedOutput(state) }
    }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (op.kind === 'toggleFlip') {
      if (state.phase === 1) return fail(state, '下一步是切到相关模式；相关的 h 不翻转')
      if (state.phase !== 0) return fail(state, '相关不需要翻转 h')
      if (state.n > 0 || state.tapped.length > 0) {
        return fail(state, '延迟线已经滑起来了，现在不能反悔翻转方向；撤销或重来')
      }
      const flipped = [...state.h].reverse()
      if (
        !op.values ||
        op.values.length !== flipped.length ||
        op.values.some((value, index) => value !== flipped[index])
      ) {
        return fail(
          state,
          `把 h = [${state.h.join(', ')}] 倒过来写：最后一个变第一个。你写的是 [${(op.values ?? []).join(', ')}]。`,
        )
      }
      return ok({ ...state, flipped: !state.flipped })
    }

    if (op.kind === 'switchMode') {
      if (state.phase !== 1) return fail(state, '卷积还没做完，先别切换')
      if (op.mode !== 'corr') return fail(state, '下一步是比较相关')
      return ok({
        ...state,
        mode: 'corr',
        flipped: false,
        n: 0,
        tapped: [],
        phase: 2,
      })
    }

    if (state.phase === 0 && !state.flipped) {
      if (op.kind === 'tap' || op.kind === 'commit') {
        return fail(
          state,
          '你没有翻转 h。卷积要先把 h 翻转，再沿 x 滑动；不翻转算的是相关。先把 h 翻过来。',
        )
      }
    }

    if (state.phase === 2 && state.flipped) {
      return fail(state, '相关不翻转 h；现在这样滑下去算的是卷积。先把 h 翻回去。')
    }

    if (op.kind === 'tap') {
      if (state.phase !== 0 && state.phase !== 2) return fail(state, '现在不是滑动乘加阶段')
      if (op.k < 0 || op.k >= state.h.length) return fail(state, '这个抽头不存在')
      if (state.tapped.includes(op.k)) return fail(state, `第 ${op.k} 个抽头已经加过了`)
      return ok({ ...state, tapped: [...state.tapped, op.k] })
    }

    if (op.kind === 'commit') {
      if (state.phase !== 0 && state.phase !== 2) return fail(state, '现在不是写输出的时候')
      if (state.tapped.length < state.h.length) {
        const missing = Array.from({ length: state.h.length }, (_, k) => k).filter(
          (k) => !state.tapped.includes(k),
        )
        return fail(
          state,
          `窗口里还有抽头没乘：${missing.map((k) => `h[${k}]`).join('、')}。卷积是对整个窗口做乘加，不能漏项。`,
        )
      }
      const expected = s3ExpectedOutput(state)
      if (op.value !== expected) {
        const terms = s3Taps(state)
          .map((tap) => `${tap.xValue}×${tap.coefficient}`)
          .join(' + ')
        return fail(state, `第 ${state.n} 个输出 = ${terms} = ${expected}。你写的是 ${op.value}。`)
      }
      return ok(commitOutput(state, op.value))
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: s3Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS3(state)
  },

  reference(state) {
    return referenceOf(s3Convolution, state)
  },
}

export function describeS3(state: S3State): SignalView {
  const phases = [
    { title: '卷积', detail: '翻转 h，滑过 x，每个输出做一次乘加' },
    { title: '相关', detail: '不翻转，用同一组数再滑一遍' },
    { title: '逆回放', detail: '按 h 反卷积，把 x 代回来' },
  ]
  const taps = s3Taps(state)
  const outputs = activeOutputs(state)
  const sub =
    state.phase === 0
      ? outputs.length / s3OutputCount(state)
      : state.phase === 1
        ? 0
        : state.phase === 2
          ? (state.corrOutputs.length / s3OutputCount(state)) * 0.5 + 0.5
          : state.revProbe
            ? 1
            : 0

  const rule: RuleRow[] = []
  if (state.phase === 0 || state.phase === 2) {
    rule.push(
      {
        label: '当前状态',
        value: `${state.mode === 'conv' ? '卷积' : '相关'}；h ${state.flipped ? '已翻转' : '未翻转'}；第 ${state.n} 个输出`,
      },
      {
        label: '本步输入',
        value: '点窗口里的抽头做乘加，再把总和写进输出',
      },
      {
        label: '输出',
        value: `窗口 ${taps.map((tap) => `${tap.xValue}×${tap.coefficient}`).join(' + ')} = ?`,
      },
      {
        label: '状态怎么变',
        value:
          state.mode === 'conv'
            ? '窗口每写一个输出就右滑一格；h 必须提前翻转'
            : '相关不翻转；同一组数会得到另一条输出',
      },
    )
  } else if (state.phase === 1) {
    rule.push(
      {
        label: '当前状态',
        value: `卷积输出 ${state.convOutputs.length} 个：${state.convOutputs.join(', ')}`,
      },
      { label: '本步输入', value: '切到相关模式（h 不翻转）' },
      { label: '输出', value: '同一条 x、同一个 h，另一条结果' },
      { label: '状态怎么变', value: '相关用来找相似度；卷积用来描述系统响应' },
    )
  } else {
    rule.push(
      {
        label: '当前状态',
        value: `卷积：${state.convOutputs.join(', ')}；相关：${state.corrOutputs.join(', ')}`,
      },
      { label: '本步输入', value: '按下逆回放：按 h 把 x 反解回来' },
      { label: '输出', value: '反解出的 5 个输入与逐项残差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '时间',
      detail: '每个输出都把窗口里的多个输入压成了一个数；位置信息被混进幅度里',
      tone: 'partial' as const,
    },
    {
      domain: '可逆性',
      detail: '已知 h 且 h 没有零点时，卷积理论上可逆；噪声会被反卷积放大',
      tone: 'kept' as const,
    },
  ]
  if (state.revProbe) losses.push(probeLoss(state.revProbe))

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 3 },
    completed: state.finished,
    revReady: state.phase === 3,
    revProbe: state.revProbe,
    revExplain: state.revProbe
      ? '反解出的 5 个数和原输入逐项相同（差别只是浮点末位）：h 的频响在单位圆上没有零点，递推除法每一阶都除得动，卷积在这个条件下是一一对应的。噪声会被反卷积放大、h 一旦有零点就会除出问题 —— 那是下一关滤波器要面对的另一面。'
      : '机器会按 x̂[n] = (y[n] − Σ h[k]·x̂[n−k]) / h[0] 从 n = 0 递推，把 5 个输入逐个反解回来，再和原输入逐项比。',
  }
}

export const S3_META: SignalMeta = {
  id: 's3',
  code: 'S3',
  title: '卷积与相关',
  role: '你是一台滑动乘加器',
  intro:
    '同一条延迟线，h 翻过来滑是卷积，不翻是相关。每个输出你都要自己把窗口里的乘积加起来 —— 漏项、忘翻、写错和，都会被当场指出来。',
  minutes: 14,
}
