/**
 * S6 · 倒谱 —— 你是一条变换链。
 *
 * 目标信号：周期脉冲串（声带）× 短声道响应 × 一个回声。
 * 玩家要把链条接成 FFT → 取幅度 → 取 log → IFFT，
 * 然后在倒谱上找出"周期对应的峰"（不是回声的峰），最后算出基频。
 *
 * 关键体感：log 把"卷积混合"变成"加法混合"，
 * 于是周期结构和声道包络在倒谱域里分开了。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  cepstrumPeak,
  convolve,
  fft,
  ifft,
  logMagnitudeSpectrum,
  magnitudeSpectrum,
  realCepstrum,
} from '../../domains/dsp'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from './common'
import { fail, num, ok, probeLoss, referenceOf, residualText } from './common'

export interface S6State extends SignalState {
  readonly period: number
  readonly echo: number
  readonly chain: readonly string[]
  readonly peakIndex: number | null
  readonly f0: number | null
  readonly revProbe: ReverseProbe | null
}

export type S6Op =
  | { readonly kind: 'chainStep'; readonly choice: string }
  | { readonly kind: 'pickPeak'; readonly index: number }
  | { readonly kind: 'submitF0'; readonly value: number }
  | { readonly kind: 'reverse' }

export const S6_FS = 8000
export const S6_N = 64

export interface S6Stage {
  readonly id: string
  readonly title: string
  readonly question: string
  readonly choices: readonly { readonly id: string; readonly label: string }[]
  readonly correct: string
  readonly wrong: Record<string, string>
}

export const S6_STAGES: readonly S6Stage[] = [
  {
    id: 'fft',
    title: '第一级',
    question: '先把时域信号搬到频域。用哪个模块？',
    choices: [
      { id: 'fft', label: 'FFT' },
      { id: 'square', label: '逐点平方' },
      { id: 'mean', label: '取平均' },
    ],
    correct: 'fft',
    wrong: {
      square: '平方还在时域，只是把幅度变成非负；先做 FFT 才能看到频率成分。',
      mean: '取平均把信号压成一个数，频域信息全没了。',
    },
  },
  {
    id: 'abs',
    title: '第二级',
    question: '频谱是复数。倒谱要对哪一部分取 log？',
    choices: [
      { id: 'abs', label: '幅度 |X|' },
      { id: 'real', label: '实部 Re(X)' },
      { id: 'imag', label: '虚部 Im(X)' },
    ],
    correct: 'abs',
    wrong: {
      real: '你只对实部取了 log。倒谱要对幅度谱取 log；相位要单独保留或丢弃，取决于你要重建什么。对实部取 log 在实部为负时都没有定义。',
      imag: '虚部同样会取到负值，log 没有定义。倒谱的输入是幅度 |X|。',
    },
  },
  {
    id: 'log',
    title: '第三级',
    question: '幅度谱上还是乘性关系。怎么把它变成加性？',
    choices: [
      { id: 'log', label: 'log' },
      { id: 'exp', label: 'exp' },
      { id: 'none', label: '什么都不做' },
    ],
    correct: 'log',
    wrong: {
      exp: 'exp 会把乘性关系变得更强。log 才能把 log(A·B) = log A + log B 用起来。',
      none: '不做变换，卷积在频域仍然是乘法；倒谱的关键一步就是把乘法取 log 变成加法。',
    },
  },
  {
    id: 'ifft',
    title: '第四级',
    question: 'log 幅度谱还在频域。下一步去哪？',
    choices: [
      { id: 'ifft', label: 'IFFT' },
      { id: 'fft', label: '再做一次 FFT' },
      { id: 'abs2', label: '再取一次幅度' },
    ],
    correct: 'ifft',
    wrong: {
      fft: '再正变换一次仍然在频域。要回到时域（倒谱域）需要 IFFT。',
      abs2: '再取幅度只会把负值折正，仍然在频域。',
    },
  },
]

export function s6Excitation(period: number): number[] {
  return Array.from({ length: S6_N }, (_, index) => (index % period === 0 ? 1 : 0))
}

export function s6Channel(echo: number): number[] {
  const h = new Array<number>(echo + 1).fill(0)
  h[0] = 1
  h[1] = 0.5
  h[2] = 0.25
  h[echo] = 0.6
  return h
}

/** 声带脉冲串 ⊛ 声道 ⊛ 回声，截到 64 点 */
export function s6Signal(state: S6State): number[] {
  return convolve(s6Excitation(state.period), s6Channel(state.echo)).slice(0, S6_N)
}

export interface S6Data {
  readonly signal: readonly number[]
  readonly spectrum: readonly number[]
  readonly magnitude: readonly number[]
  readonly logMagnitude: readonly number[]
  readonly cepstrum: readonly number[]
  readonly peak: number
}

/** 链条每一级的真实数据；UI 按 chain 的长度决定亮到哪一级 */
export function s6Data(state: S6State): S6Data {
  const signal = s6Signal(state)
  const spectrum = fft(signal, new Array<number>(S6_N).fill(0)).re
  return {
    signal,
    spectrum,
    magnitude: magnitudeSpectrum(signal),
    logMagnitude: logMagnitudeSpectrum(signal).slice(0, S6_N / 2 + 1),
    cepstrum: realCepstrum(signal),
    peak: cepstrumPeak(signal),
  }
}

/**
 * 逆回放实验：分两层量。
 *
 *   结构层：倒谱峰读回去的 quefrency 是不是真周期 —— 这个数直接比。
 *   波形层：log|FFT| 只剩幅度，逆回时域只能给一份零相位重建；把它和原信号
 *          逐点比，残差就是被丢掉的相位。
 *
 * 结构层精确、波形层对不上 —— "部分可逆"就是这么量出来的。
 */
export function s6Probe(state: S6State): ReverseProbe {
  const data = s6Data(state)
  const signal = data.signal
  const n = signal.length
  const spectrum = fft(
    signal.map((value) => value),
    new Array<number>(n).fill(0),
  )
  const magnitude = spectrum.re.map((re, index) => Math.hypot(re, spectrum.im[index] as number))
  const rebuild = ifft(magnitude, new Array<number>(n).fill(0)).re

  let waveError = 0
  let peak = 0
  for (let i = 0; i < n; i++) {
    waveError = Math.max(waveError, Math.abs((rebuild[i] ?? 0) - (signal[i] as number)))
    peak = Math.max(peak, Math.abs(signal[i] as number))
  }
  const relative = peak === 0 ? 0 : waveError / peak
  const structureOk = data.peak === state.period
  const waveExact = relative <= 1e-6
  const verdict = !structureOk ? 'no' : waveExact ? 'yes' : 'partial'

  return {
    sent: `${n} 点信号（周期 ${state.period}、回声 ${state.echo}）的 log|FFT|`,
    back: '倒谱峰读回周期；幅度谱零相位 IFFT 回时域',
    residual: `周期读回 ${data.peak}（真值 ${state.period}）；零相位重建最大偏差 ${residualText(waveError)}（峰值的 ${num(relative * 100, 0)}%）`,
    verdict,
  }
}

function makeState(seed: string): S6State {
  // 周期固定 8：64 点里正好 8 个周期；回声放在 20，
  // 两个峰在倒谱上分开，玩家必须辨认哪一个才是基频。
  const rng = new Rng(`s6:${seed}`)
  const echo = rng.nextRange(18, 22)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    period: 8,
    echo,
    chain: [],
    peakIndex: null,
    f0: null,
    revProbe: null,
  }
}

export const s6Cepstrum: Machine<S6State, S6Op, void> = {
  id: 'signal.cepstrum',

  init(seed: string, _assist: AssistConfig): S6State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'chainStep' }]
    if (state.phase === 1) return [{ kind: 'pickPeak' }]
    if (state.phase === 2) return [{ kind: 'submitF0' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      const stage = S6_STAGES[state.chain.length]
      return stage ? { kind: 'chainStep', choice: stage.correct } : null
    }
    if (state.phase === 1) return { kind: 'pickPeak', index: s6Data(state).peak }
    if (state.phase === 2) return { kind: 'submitF0', value: S6_FS / state.period }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      const stage = S6_STAGES[state.chain.length]
      if (!stage) return fail(state, '链条已经接完了')
      if (op.kind !== 'chainStep') return fail(state, '现在接下一级模块')
      if (op.choice === stage.correct) {
        const chain = [...state.chain, op.choice]
        return ok({ ...state, chain, phase: chain.length >= S6_STAGES.length ? 1 : 0 })
      }
      const message = stage.wrong[op.choice] ?? '这个模块放在这里不对。'
      return fail(state, message)
    }

    if (state.phase === 1) {
      if (op.kind !== 'pickPeak') return fail(state, '现在在倒谱上找峰')
      const data = s6Data(state)
      if (op.index === data.peak) {
        return ok({ ...state, peakIndex: op.index, phase: 2 })
      }
      if (op.index === state.echo) {
        return fail(
          state,
          `${op.index} 是回声的延迟（${num((op.index / S6_FS) * 1000, 2)} ms），不是基频周期。倒谱里会有好几个峰：最靠前的那个周期峰才对应声带周期。`,
        )
      }
      if (op.index === 0) {
        return fail(
          state,
          'quefrency 0 对应频谱的整体包络（声道），不是周期结构。要找的是第一个明显的周期峰。',
        )
      }
      return fail(
        state,
        `倒谱在 quefrency ${op.index} 处不是主峰；当前最大峰在 ${data.peak}，对应周期 ${num((data.peak / S6_FS) * 1000, 2)} ms。`,
      )
    }

    if (state.phase === 2) {
      if (op.kind !== 'submitF0') return fail(state, '现在算基频')
      const expected = S6_FS / state.period
      if (Math.abs(op.value - expected) > 1e-6) {
        return fail(
          state,
          `quefrency 的单位是样本，不是秒。基频 f0 = fs / 周期 = ${S6_FS} / ${state.period} = ${num(expected)} Hz。你写的是 ${op.value}。`,
        )
      }
      return ok({ ...state, f0: expected, phase: 3 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: s6Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS6(state)
  },

  reference(state) {
    return referenceOf(s6Cepstrum, state)
  },
}

export function describeS6(state: S6State): SignalView {
  const phases = [
    { title: '搭链', detail: 'FFT → 幅度 → log → IFFT' },
    { title: '找峰', detail: '在倒谱上找周期峰，别把回声当基频' },
    { title: '算基频', detail: 'f0 = fs / 周期' },
    { title: '逆回放', detail: '周期读回，零相位重建波形量残差' },
  ]
  const stage = S6_STAGES[state.chain.length]
  const chainNames = state.chain.map(
    (id) =>
      S6_STAGES.find((entry) => entry.correct === id)?.choices.find((c) => c.id === id)?.label ??
      id,
  )
  const sub =
    state.phase === 0
      ? state.chain.length / S6_STAGES.length
      : state.phase === 1
        ? 0
        : state.phase === 2
          ? 0.5
          : state.revProbe
            ? 1
            : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `链条：${chainNames.length === 0 ? '空' : chainNames.join(' → ')}`,
      },
      { label: '本步输入', value: stage?.question ?? '链条已接完' },
      { label: '输出', value: `第 ${state.chain.length + 1} 级模块接入` },
      { label: '状态怎么变', value: '每一级都把上一级的输出当输入；接错会立刻看到后果' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `倒谱已算好（${S6_N} 点）；先找第一个明显的周期峰` },
      { label: '本步输入', value: '在 quefrency 轴上点一个峰' },
      { label: '输出', value: '一个 quefrency' },
      { label: '状态怎么变', value: '峰值就是周期；回声的峰会出现在另一个 quefrency' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `倒谱峰在 quefrency ${state.peakIndex}` },
      { label: '本步输入', value: `算 f0 = fs / 周期（fs = ${S6_FS} Hz）` },
      { label: '输出', value: '基频 Hz' },
      { label: '状态怎么变', value: '倒谱域里的"时间"叫 quefrency，单位是样本' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: `基频 ${state.f0} Hz；链条 FFT → |·| → log → IFFT` },
      { label: '本步输入', value: '按下逆回放：读周期、零相位重建波形' },
      { label: '输出', value: '周期残差与波形残差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '相位',
      detail: 'log|FFT| 丢掉了相位；倒谱只能保留周期与包络',
      tone: 'lost' as const,
    },
    {
      domain: '周期',
      detail:
        state.peakIndex === null
          ? '倒谱会把周期结构收成一个峰；回声是另一个峰，位置要你自己找'
          : `周期 ${state.period} 个样本在倒谱里变成一个峰；回声 ${state.echo} 是另一个峰`,
      tone: 'kept' as const,
    },
    {
      domain: '波形',
      detail: '重建不出原始波形，但能读出基频、音色包络和回声延迟',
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
      ? `周期读回来了（quefrency ${state.peakIndex ?? state.period} 就是周期 ${state.period}），回声延迟 ${state.echo} 也在；但 log|FFT| 里没有相位，零相位重建的波形和原信号差得远。倒谱保住了结构和周期，没保住波形 —— 部分可逆。`
      : '机器会从倒谱峰读回周期，再把幅度谱零相位 IFFT 回时域，和原信号逐点比出波形残差。',
  }
}

export const S6_META: SignalMeta = {
  id: 's6',
  code: 'S6',
  title: '倒谱',
  role: '你是一条变换链',
  intro:
    'FFT → 取幅度 → 取 log → IFFT。倒谱不是"又一个变换"，而是把频谱的包络和细节分开：卷积混合变成加法混合，周期结构变成一个峰。',
  minutes: 16,
}
