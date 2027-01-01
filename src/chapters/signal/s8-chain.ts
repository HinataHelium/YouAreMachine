/**
 * S8 · 综合信号链 —— 你是整条链。
 *
 * 从一段"有声带周期 + 一个高频干扰"的信号里提取基频：
 *   采样 → 量化 → 预滤波 → FFT → 幅度 → log → 倒谱 → 找峰 → 输出 f0
 *
 * 每一段都是前面某一关的浓缩。走完之后给一张链图：
 * 每一段的输入/输出是什么域、丢了什么信息、哪一步是可逆的。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  cepstrumPeak,
  clamp,
  fft,
  ifft,
  logMagnitudeSpectrum,
  magnitudeSpectrum,
  quantizeCode,
  quantizeValue,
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

export interface S8State extends SignalState {
  readonly fs: number
  readonly bits: number
  /** 两个小幅噪声分量的初相（弧度）：由 seed 选，换题就是换一版噪声 */
  readonly noise: readonly [number, number]
  readonly cutoff: number | null
  readonly sampled: boolean
  readonly quantized: boolean
  readonly filtered: boolean
  readonly fftDone: boolean
  readonly absDone: boolean
  readonly logDone: boolean
  readonly cepstrumDone: boolean
  readonly peak: number | null
  readonly f0: number | null
  readonly revProbe: ReverseProbe | null
}

export type S8Op =
  | { readonly kind: 'setFs'; readonly value: number }
  | { readonly kind: 'sample' }
  | { readonly kind: 'setBits'; readonly value: number }
  | { readonly kind: 'quantize'; readonly value?: number }
  | { readonly kind: 'setCutoff'; readonly value: number | null }
  | { readonly kind: 'filter' }
  | { readonly kind: 'fft' }
  | { readonly kind: 'abs' }
  | { readonly kind: 'log' }
  | { readonly kind: 'ifft' }
  | { readonly kind: 'pickPeak'; readonly index: number }
  | { readonly kind: 'submitF0'; readonly value: number }
  | { readonly kind: 'reverse' }

export const S8_N = 64
export const S8_F0 = 8
export const S8_INTERFERER = 27
export const S8_FS = 64
export const S8_BITS = 6
export const S8_CUTOFF = 20
export const S8_FS_CHOICES = [16, 64, 128] as const
export const S8_BIT_CHOICES = [4, 6, 8] as const
export const S8_CUTOFF_CHOICES = [20, 40] as const

/**
 * 连续信号：8 Hz 的脉冲串（声带）× 短声道 × 20 个样本的回声，
 * 再叠一个 27 Hz 干扰和一点点宽带噪声（两个小幅正弦，初相由 seed 决定）。
 *
 * 脉冲串用"在整周期处出现冲激"来定义，所以在任意采样率下都能采到；
 * 64 Hz 采样时周期正好是 8 个样本，quefrency 就是 8。
 */
export function s8RawAt(t: number, noise: readonly [number, number] = [0, 0]): number {
  const period = 1 / S8_F0
  const pulse = (time: number) => {
    if (time < 0) return 0
    const phase = time / period
    return Math.abs(phase - Math.round(phase)) < 1e-9 ? 1 : 0
  }
  return (
    0.2 *
    (pulse(t) +
      0.5 * pulse(t - 1 / S8_FS) +
      0.25 * pulse(t - 2 / S8_FS) +
      0.6 * pulse(t - 20 / S8_FS) +
      0.3 * Math.sin(2 * Math.PI * S8_INTERFERER * t) +
      0.02 * Math.sin(2 * Math.PI * 3.3 * t + noise[0]) +
      0.02 * Math.sin(2 * Math.PI * 11.7 * t + noise[1]))
  )
}

function makeState(seed: string): S8State {
  const rng = new Rng(`s8:${seed}`)
  const noise: readonly [number, number] = [
    (rng.nextInt(3600) / 3600) * 2 * Math.PI,
    (rng.nextInt(3600) / 3600) * 2 * Math.PI,
  ]
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    fs: S8_FS,
    bits: S8_BITS,
    noise,
    cutoff: null,
    sampled: false,
    quantized: false,
    filtered: false,
    fftDone: false,
    absDone: false,
    logDone: false,
    cepstrumDone: false,
    peak: null,
    f0: null,
    revProbe: null,
  }
}

export function s8Samples(state: S8State): number[] {
  return Array.from({ length: S8_N }, (_, n) => s8RawAt(n / state.fs, state.noise))
}

/** 量化前的 [0,1] 值：把 ±0.5 的信号抬到 [0,1] */
export function s8Values(state: S8State): number[] {
  return s8Samples(state).map((value) => clamp(0.5 + value, 0, 1))
}

/** 量化重建，去直流后回到 [−0.5, 0.5] */
export function s8Reconstruction(state: S8State): number[] {
  return s8Values(state).map(
    (value) => quantizeValue(quantizeCode(value, state.bits), state.bits) - 0.5,
  )
}

/**
 * 平滑低通：按 1 / (1 + (f/fc)^4) 衰减。
 *
 * 这里刻意不用"把高频 bin 清零"的砖墙滤波：清零会在频谱里留下精确的 0，
 * 取 log 之后变成一条 -20 dB 的平线，倒谱会出现假的峰。
 * 真实的模拟/数字滤波器不会有精确零点，用平滑滚降更接近真实，也更稳。
 */
export function s8Filtered(state: S8State): number[] {
  const centered = s8Reconstruction(state)
  if (state.cutoff === null) return centered
  const n = centered.length
  const { re, im } = fft(centered, new Array<number>(n).fill(0))
  for (let k = 0; k < n; k++) {
    const freq = (k <= n / 2 ? k : n - k) * (state.fs / n)
    const gain = 1 / (1 + (freq / state.cutoff) ** 4)
    re[k] = (re[k] as number) * gain
    im[k] = (im[k] as number) * gain
  }
  return ifft(re, im).re
}

export interface S8Data {
  readonly samples: readonly number[]
  readonly values: readonly number[]
  readonly reconstruction: readonly number[]
  readonly filtered: readonly number[]
  readonly spectrum: readonly number[]
  readonly logSpectrum: readonly number[]
  readonly cepstrum: readonly number[]
  readonly peak: number
  readonly f0: number
}

export function s8Data(state: S8State): S8Data {
  const filtered = s8Filtered(state)
  const spectrum = magnitudeSpectrum(filtered)
  // quefrency 0 与 1 是 log 谱的平滑起伏（包络），不是周期结构：从 2 开始找主峰
  const peak = cepstrumPeak(filtered, 2)
  return {
    samples: s8Samples(state),
    values: s8Values(state),
    reconstruction: s8Reconstruction(state),
    filtered,
    spectrum,
    logSpectrum: logMagnitudeSpectrum(filtered).slice(0, S8_N / 2 + 1),
    cepstrum: realCepstrum(filtered),
    peak,
    f0: state.fs / peak,
  }
}

/**
 * 逆回放实验：整条链只剩一个 f0，拿它去重建波形试试。
 *
 *   结构层：f0 是不是原信号的基频 —— 直接比数。
 *   波形层：按 f0 合成同周期的脉冲串，和量化重构出来的序列逐点比 ——
 *          量化、滤波、取幅度各自丢了东西，残差里全写着。
 */
export function s8Probe(state: S8State): ReverseProbe {
  const data = s8Data(state)
  const f0 = state.f0 ?? data.f0
  const recon = s8Reconstruction(state)
  const peak = Math.max(...recon.map((value) => Math.abs(value)), 1e-9)
  const period = f0 === 0 ? 0 : state.fs / f0
  const rebuilt = recon.map((_, n) => (period > 0 && Math.abs(n % period) < 1e-9 ? peak : 0))
  let waveError = 0
  for (let n = 0; n < recon.length; n++) {
    waveError = Math.max(waveError, Math.abs((rebuilt[n] as number) - (recon[n] as number)))
  }
  const relative = waveError / peak
  const structureOk = Math.abs(f0 - S8_F0) < 1e-9
  const waveExact = relative <= 1e-6
  const verdict = !structureOk ? 'no' : waveExact ? 'yes' : 'partial'

  return {
    sent: `${S8_N} 点量化重构序列 + 链的输出 f0 = ${num(f0)} Hz`,
    back: `按 f0 合成同周期脉冲串（周期 ${num(period)} 点），逐点比`,
    residual: `f0 残差 ${residualText(Math.abs(f0 - S8_F0))}；波形最大偏差 ${residualText(waveError)}（峰值的 ${num(relative * 100, 0)}%）`,
    verdict,
  }
}

export const s8Chain: Machine<S8State, S8Op, void> = {
  id: 'signal.chain',

  init(seed: string, _assist: AssistConfig): S8State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'setFs' }, { kind: 'sample' }]
    if (state.phase === 1) return [{ kind: 'setBits' }, { kind: 'quantize' }]
    if (state.phase === 2) return [{ kind: 'setCutoff' }, { kind: 'filter' }]
    if (state.phase === 3) return [{ kind: 'fft' }]
    if (state.phase === 4) return [{ kind: 'abs' }]
    if (state.phase === 5) return [{ kind: 'log' }]
    if (state.phase === 6) return [{ kind: 'ifft' }]
    if (state.phase === 7) return [{ kind: 'pickPeak' }]
    if (state.phase === 8) return [{ kind: 'submitF0' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      if (state.fs !== S8_FS) return { kind: 'setFs', value: S8_FS }
      return { kind: 'sample' }
    }
    if (state.phase === 1) {
      if (state.bits !== S8_BITS) return { kind: 'setBits', value: S8_BITS }
      return { kind: 'quantize', value: quantizeCode(s8Values(state)[0] as number, state.bits) }
    }
    if (state.phase === 2) {
      if (state.cutoff !== S8_CUTOFF) return { kind: 'setCutoff', value: S8_CUTOFF }
      return { kind: 'filter' }
    }
    if (state.phase === 3) return { kind: 'fft' }
    if (state.phase === 4) return { kind: 'abs' }
    if (state.phase === 5) return { kind: 'log' }
    if (state.phase === 6) return { kind: 'ifft' }
    if (state.phase === 7) return { kind: 'pickPeak', index: s8Data(state).peak }
    if (state.phase === 8) return { kind: 'submitF0', value: S8_F0 }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind === 'setFs') {
        if (!S8_FS_CHOICES.includes(op.value as (typeof S8_FS_CHOICES)[number])) {
          return fail(state, '采样率只给 16 / 64 / 128 Hz')
        }
        return ok({
          ...state,
          fs: op.value,
          sampled: false,
          quantized: false,
          filtered: false,
          fftDone: false,
          absDone: false,
          logDone: false,
          cepstrumDone: false,
        })
      }
      if (op.kind !== 'sample') return fail(state, '现在采样')
      const next = { ...state, sampled: true, delegated: (state.delegated ?? 0) + 1 }
      if (state.fs !== S8_FS) {
        return ok(next)
      }
      return ok({ ...next, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind === 'setBits') {
        if (!S8_BIT_CHOICES.includes(op.value as (typeof S8_BIT_CHOICES)[number])) {
          return fail(state, '位深只给 2 / 4 / 8 bit')
        }
        return ok({ ...state, bits: op.value, quantized: false })
      }
      if (op.kind !== 'quantize') return fail(state, '现在量化')
      const first = s8Values(state)[0] as number
      if (op.value === undefined || !Number.isInteger(op.value)) {
        return fail(
          state,
          `先手算第 0 个采样值的码：抬到 [0,1] 后是 ${num(first, 2)}，乘 2^${state.bits} 再向下取整 —— 填这个整数码。`,
        )
      }
      const expectedCode = quantizeCode(first, state.bits)
      if (op.value !== expectedCode) {
        return fail(
          state,
          `第 0 个采样值抬到 [0,1] 后是 ${num(first, 2)}；${state.bits} bit 共 ${2 ** state.bits} 档，${num(first, 2)} × ${2 ** state.bits} 向下取整是多少？你填的 ${op.value} 不对。`,
        )
      }
      const next = { ...state, quantized: true, delegated: (state.delegated ?? 0) + 1 }
      return ok(state.bits === S8_BITS ? { ...next, phase: 2 } : next)
    }

    if (state.phase === 2) {
      if (op.kind === 'setCutoff') {
        if (
          op.value !== null &&
          !S8_CUTOFF_CHOICES.includes(op.value as (typeof S8_CUTOFF_CHOICES)[number])
        ) {
          return fail(state, '截止频率只给 20 / 40 Hz 或"关"')
        }
        return ok({ ...state, cutoff: op.value, filtered: false })
      }
      if (op.kind !== 'filter') return fail(state, '现在滤波')
      const next = { ...state, filtered: true, delegated: (state.delegated ?? 0) + 1 }
      return ok(state.cutoff === S8_CUTOFF ? { ...next, phase: 3 } : next)
    }

    if (state.phase === 3) {
      if (op.kind !== 'fft') return fail(state, '现在做 FFT')
      return ok({ ...state, fftDone: true, phase: 4, delegated: (state.delegated ?? 0) + 1 })
    }
    if (state.phase === 4) {
      if (op.kind !== 'abs') return fail(state, '现在取幅度')
      return ok({ ...state, absDone: true, phase: 5, delegated: (state.delegated ?? 0) + 1 })
    }
    if (state.phase === 5) {
      if (op.kind !== 'log') return fail(state, '现在取 log')
      return ok({ ...state, logDone: true, phase: 6, delegated: (state.delegated ?? 0) + 1 })
    }
    if (state.phase === 6) {
      if (op.kind !== 'ifft') return fail(state, '现在做 IFFT')
      return ok({
        ...state,
        cepstrumDone: true,
        phase: 7,
        delegated: (state.delegated ?? 0) + 1,
      })
    }
    if (state.phase === 7) {
      if (op.kind !== 'pickPeak') return fail(state, '现在在倒谱上找峰')
      const data = s8Data(state)
      if (op.index === data.peak) return ok({ ...state, peak: op.index, phase: 8 })
      if (op.index === 0 || op.index === 1) {
        return fail(state, `quefrency ${op.index} 是 log 谱的平滑起伏（包络），不是周期结构。`)
      }
      return fail(
        state,
        `你点的是 quefrency ${op.index}，不是周期主峰。基频对应第一个明显的非零尖峰。`,
      )
    }
    if (state.phase === 8) {
      if (op.kind !== 'submitF0') return fail(state, '现在输出基频')
      const expected = state.fs / (state.peak as number)
      if (Math.abs(op.value - expected) > 1e-6) {
        return fail(
          state,
          `f0 = fs / quefrency = ${state.fs} / ${state.peak} = ${num(expected)} Hz。你写的是 ${op.value}。`,
        )
      }
      return ok({ ...state, f0: expected, phase: 9 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: s8Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS8(state)
  },

  reference(state) {
    return referenceOf(s8Chain, state)
  },
}

export function describeS8(state: S8State): SignalView {
  const phases = [
    { title: '采样', detail: '把连续信号变成 64 个瞬时值' },
    { title: '量化', detail: '幅度分成 2^b 档' },
    { title: '预滤波', detail: '把高频干扰挡在分析之前' },
    { title: 'FFT', detail: '搬到频域' },
    { title: '幅度', detail: '只留 |X|' },
    { title: 'log', detail: '乘性变加性' },
    { title: '倒谱', detail: 'IFFT 回倒谱域' },
    { title: '找峰', detail: '周期变成一个峰' },
    { title: '输出 f0', detail: 'fs / quefrency' },
    { title: '逆回放', detail: '拿 f0 合成波形，逐点比残差' },
  ]
  const sub =
    state.phase === 0
      ? state.sampled
        ? 0.8
        : 0
      : state.phase === 1
        ? state.quantized
          ? 0.8
          : 0
        : state.phase === 2
          ? state.filtered
            ? 0.8
            : 0
          : state.phase === 7
            ? state.peak
              ? 1
              : 0
            : state.phase === 8
              ? state.f0
                ? 1
                : 0
              : state.phase === 9
                ? state.revProbe
                  ? 1
                  : 0
                : 0.8

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      { label: '当前状态', value: `fs = ${state.fs} Hz，要采 ${S8_N} 点` },
      { label: '本步输入', value: '选采样率，然后按下采样' },
      { label: '输出', value: state.sampled ? '一条离散序列' : '一条连续波形，等你去采' },
      {
        label: '状态怎么变',
        value: `信号里有 ${S8_F0} Hz 基频、谐波和 ${S8_INTERFERER} Hz 干扰；采样率低于 2×${S8_INTERFERER} 会混叠`,
      },
    )
  } else if (state.phase === 1) {
    rule.push(
      {
        label: '当前状态',
        value: `采样率 ${state.fs} Hz，位深 ${state.bits} bit（${2 ** state.bits} 档）`,
      },
      { label: '本步输入', value: '选位深，然后量化' },
      { label: '输出', value: '一条台阶状的离散序列' },
      { label: '状态怎么变', value: '量化误差最大半个 LSB；4 bit 的台阶在图上很明显' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `干扰在 ${S8_INTERFERER} Hz，三次谐波在 ${3 * S8_F0} Hz` },
      { label: '本步输入', value: '选截止频率，然后滤波' },
      { label: '输出', value: '只剩低频谐波的序列' },
      {
        label: '状态怎么变',
        value: '截止 20 Hz 会同时删掉 24 Hz 谐波和 27 Hz 干扰；基频 8 Hz 不受影响',
      },
    )
  } else if (state.phase <= 6) {
    const names = ['FFT', '取幅度', '取 log', 'IFFT']
    const index = state.phase - 3
    rule.push(
      {
        label: '当前状态',
        value: `链条进行到：${names.slice(0, index).join(' → ') || '滤波后的序列'}`,
      },
      { label: '本步输入', value: names[index] ?? '下一步' },
      { label: '输出', value: '把数据交给下一级模块' },
      { label: '状态怎么变', value: 'FFT ↔ IFFT 可逆；取幅度丢相位；取 log 把卷积变加法' },
    )
  } else if (state.phase === 7) {
    rule.push(
      {
        label: '当前状态',
        value:
          '倒谱已算好；quefrency 0、1 是 log 谱的平滑起伏，从 2 起看，第一个明显的周期峰就是基频周期',
      },
      { label: '本步输入', value: '在 quefrency 轴上点主峰' },
      { label: '输出', value: '一个 quefrency' },
      { label: '状态怎么变', value: 'quefrency = 周期（样本数）；回声会出现在另一个峰' },
    )
  } else if (state.phase === 8) {
    rule.push(
      { label: '当前状态', value: `quefrency = ${state.peak}` },
      { label: '本步输入', value: `f0 = fs / quefrency` },
      { label: '输出', value: '基频 Hz' },
      { label: '状态怎么变', value: '这一步把"倒谱域的时间"换回"频率"' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: `整条链的输出：f0 = ${state.f0} Hz` },
      { label: '本步输入', value: '按下逆回放：拿 f0 合成波形，和量化序列逐点比' },
      { label: '输出', value: 'f0 残差与波形残差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '时间',
      detail: state.sampled ? `${S8_N} 个采样点；点与点之间没有数据` : '还没采样',
      tone: state.sampled ? ('lost' as const) : ('kept' as const),
    },
    {
      domain: '幅度',
      detail: `量化到 ${state.bits} bit（${2 ** state.bits} 档），误差最大半个 LSB`,
      tone: 'lost' as const,
    },
    {
      domain: '频率',
      detail:
        state.cutoff === S8_CUTOFF
          ? `截止 ${S8_CUTOFF} Hz：${3 * S8_F0} Hz 谐波与 ${S8_INTERFERER} Hz 干扰被永久滤掉`
          : '还没滤波',
      tone: state.cutoff === S8_CUTOFF ? ('lost' as const) : ('kept' as const),
    },
    {
      domain: '相位',
      detail: '取幅度那一刻丢掉相位；倒谱保留周期与包络，不保留波形',
      tone: 'lost' as const,
    },
    {
      domain: '结构',
      detail: '基频、周期、谐波位置都保留了下来 —— 这正是整条链想要的东西',
      tone: 'kept' as const,
    },
  ]
  if (state.revProbe) losses.push(probeLoss(state.revProbe))

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 10 },
    completed: state.finished,
    revReady: state.phase === 9,
    revProbe: state.revProbe,
    revExplain: state.revProbe
      ? `基频准（${state.f0 ?? S8_F0} Hz 分毫不差），波形对不上：量化把幅度切成了台阶，截止 ${S8_CUTOFF} Hz 把 ${3 * S8_F0} Hz 谐波和 ${S8_INTERFERER} Hz 干扰永久删掉，取幅度又把相位丢了。结构留下来了，波形没留下来 —— 部分可逆。这就是信号处理最诚实的结论：每一次表示转换都在选择保留什么、放弃什么。`
      : '机器会拿链的输出 f0 合成一条同周期的脉冲串，和量化重构出来的序列逐点比，把偏差写成残差。',
  }
}

export const S8_META: SignalMeta = {
  id: 's8',
  code: 'S8',
  title: '综合信号链',
  role: '你是整条链',
  intro:
    '从一段含噪信号里提取基频。采样、量化、预滤波、FFT、取幅度、log、倒谱、找峰 —— 每一段都是前面某一关的浓缩。走完你会拿到一张链图，以及一份完整的信息损失账本。',
  minutes: 20,
}
