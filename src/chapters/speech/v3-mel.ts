/**
 * V3 · Mel 滤波器组 —— 你是一台听觉滤波器组。
 *
 * 人耳对低频更敏感：把频率压到 Mel 刻度 mel(f) = 2595·log10(1 + f/700)，
 * 在 Mel 刻度上等间隔铺 M 个三角滤波器，每个滤波器把落在通带里的 FFT bin
 * 按三角权重加起来，得到一个频带能量。
 *
 * 玩家要：手算 mel(1000) 与等 mel 步长、手算某个滤波器在每个 bin 上的权重、
 * 再用手里的功率谱加权求和算出频带能量。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  filterbankEnergies,
  hzToMel,
  type MelFilter,
  type MelFilterbank,
  melFilterbank,
  powerSpectrum,
} from '../../domains/speech'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from '../signal/common'
import { classifyResidual, fail, num, ok, probeLoss, referenceOf } from '../signal/common'

export const V3_FS = 8000
export const V3_N = 64
export const V3_FILTERS = 8
export const V3_FMAX = V3_FS / 2
const TONE_FREQS = [350, 600, 900, 1300, 1800, 2400, 3000] as const
const TONE_AMPS = [0.8, 0.4, 0.2] as const

export interface V3State extends SignalState {
  readonly frame: readonly number[]
  readonly filterIndex: number
  readonly mel1000: number | null
  readonly melStep: number | null
  readonly weights: readonly number[] | null
  readonly energy: number | null
  readonly revProbe: ReverseProbe | null
}

export type V3Op =
  | { readonly kind: 'mel1000'; readonly value: number }
  | { readonly kind: 'melStep'; readonly value: number }
  | { readonly kind: 'weights'; readonly values: readonly number[] }
  | { readonly kind: 'energy'; readonly value: number }
  | { readonly kind: 'reverse' }

export function v3Bank(): MelFilterbank {
  return melFilterbank(V3_FS, V3_N, V3_FILTERS, V3_FMAX)
}

export function v3Power(state: V3State): number[] {
  return powerSpectrum(state.frame)
}

export function v3Filter(state: V3State): MelFilter {
  return v3Bank().filters[state.filterIndex - 1] as MelFilter
}

/** 该滤波器通带内的 FFT bin 下标（权重 > 0） */
export function v3Bins(state: V3State): number[] {
  const weights = v3Filter(state).weights
  const bins: number[] = []
  for (let k = 0; k < weights.length; k++) {
    if ((weights[k] as number) > 0) bins.push(k)
  }
  return bins
}

/** 该滤波器在通带内各 bin 上的权重 */
export function v3BinWeights(state: V3State): number[] {
  const filter = v3Filter(state)
  return v3Bins(state).map((bin) => filter.weights[bin] as number)
}

export function v3Energies(state: V3State): number[] {
  return filterbankEnergies(v3Power(state), v3Bank().filters)
}

/**
 * 逆回放：把 8 个频带能量按权重铺回 33 个 bin 的功率谱，
 * 和原功率谱在幅度域（√功率）逐 bin 比。带内分布是猜的，所以对不上。
 */
export function v3Probe(state: V3State): ReverseProbe {
  const power = v3Power(state)
  const energies = v3Energies(state)
  const filters = v3Bank().filters
  let error = 0
  let peak = 0
  for (let k = 0; k < power.length; k++) {
    let total = 0
    let weightSum = 0
    for (let i = 0; i < filters.length; i++) {
      const weight = (filters[i] as MelFilter).weights[k] as number
      if (weight > 0) {
        total += (energies[i] as number) * weight
        weightSum += weight
      }
    }
    const rebuilt = weightSum > 0 ? Math.sqrt(total / weightSum) : 0
    error = Math.max(error, Math.abs(rebuilt - Math.sqrt(power[k] as number)))
    peak = Math.max(peak, Math.sqrt(power[k] as number))
  }
  const relative = peak === 0 ? 0 : error / peak
  return {
    sent: `${V3_FILTERS} 个频带能量`,
    back: `按滤波器权重取平均功率，铺回 33 个 bin，与原功率谱在幅度域逐 bin 比`,
    residual: `最大偏差 ${num(error, 3)}（幅度峰值的 ${num(relative * 100, 0)}%）`,
    verdict: classifyResidual(relative, 1.0),
  }
}

/** 按 seed 生成 64 点测试帧：三个正弦叠加，频谱有疏有密，适合喂滤波器组 */
export function toneFrame(seed: string): number[] {
  const rng = new Rng(seed)
  const picked: number[] = []
  while (picked.length < 3) {
    const freq = rng.pick(TONE_FREQS)
    if (!picked.includes(freq)) picked.push(freq)
  }
  const phases = picked.map(() => (rng.nextInt(1000) / 1000) * Math.PI * 2)
  return Array.from({ length: V3_N }, (_, i) =>
    picked.reduce(
      (sum, freq, index) =>
        sum +
        (TONE_AMPS[index] as number) *
          Math.sin((2 * Math.PI * freq * i) / V3_FS + (phases[index] as number)),
      0,
    ),
  )
}

function makeState(seed: string): V3State {
  const rng = new Rng(`v3:${seed}`)
  // 先抽滤波器序号，保证和 toneFrame 的随机流互不影响：toneFrame 用独立 Rng
  const frame = toneFrame(`v3:${seed}`)
  const filterIndex = 2 + rng.nextInt(3)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    frame,
    filterIndex,
    mel1000: null,
    melStep: null,
    weights: null,
    energy: null,
    revProbe: null,
  }
}

export const v3Mel: Machine<V3State, V3Op, void> = {
  id: 'speech.mel',

  init(seed: string, _assist: AssistConfig): V3State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'mel1000' }]
    if (state.phase === 1) return [{ kind: 'melStep' }]
    if (state.phase === 2) return [{ kind: 'weights' }]
    if (state.phase === 3) return [{ kind: 'energy' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) return { kind: 'mel1000', value: Math.round(hzToMel(1000)) }
    if (state.phase === 1) return { kind: 'melStep', value: v3Bank().melStep }
    if (state.phase === 2) return { kind: 'weights', values: v3BinWeights(state) }
    if (state.phase === 3)
      return { kind: 'energy', value: v3Energies(state)[state.filterIndex - 1] as number }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'mel1000') return fail(state, '现在算 mel(1000)')
      if (Math.abs(op.value - hzToMel(1000)) > 2) {
        return fail(
          state,
          'mel(f) = 2595·log10(1 + f/700)。把 f = 1000 Hz 代进去；注意 1 + 1000/700 = 17/7。',
        )
      }
      return ok({ ...state, mel1000: op.value, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'melStep') return fail(state, '现在算等 mel 步长')
      const bank = v3Bank()
      if (Math.abs(op.value - bank.melStep) > 0.6) {
        return fail(
          state,
          `${V3_FILTERS} 个三角滤波器需要 ${V3_FILTERS + 2} 个等 mel 间隔边界点，从 mel(0) 到 mel(${V3_FMAX})。步长 = (mel(${V3_FMAX}) − mel(0)) / ${V3_FILTERS + 1}。`,
        )
      }
      return ok({ ...state, melStep: op.value, phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'weights') return fail(state, '现在手写该滤波器在每个通带 bin 上的权重')
      const expected = v3BinWeights(state)
      if (op.values.length !== expected.length) {
        const bins = v3Bins(state)
        return fail(
          state,
          `这个滤波器通带里有 ${expected.length} 个 bin（${bins.join(', ')}）。按这些 bin 的顺序写权重。`,
        )
      }
      for (let i = 0; i < expected.length; i++) {
        if (Math.abs((op.values[i] as number) - (expected[i] as number)) > 2e-3) {
          return fail(
            state,
            `第 ${i + 1} 个权重不对。三角滤波器：左边 f ≤ 中心 时 w = (f − f_left)/(f_center − f_left)；右边 w = (f_right − f)/(f_right − f_center)。bin 频率 = bin × ${V3_FS / V3_N} Hz。`,
          )
        }
      }
      return ok({ ...state, weights: [...expected], phase: 3 })
    }

    if (state.phase === 3) {
      if (op.kind !== 'energy') return fail(state, '现在算这个滤波器的频带能量')
      const expected = v3Energies(state)[state.filterIndex - 1] as number
      const tolerance = Math.max(0.5, Math.abs(expected) * 0.01)
      if (Math.abs(op.value - expected) > tolerance) {
        return fail(
          state,
          '频带能量 = Σ_k w[k]·P[k]：把通带内每个 bin 的权重乘上功率谱值，再相加。P[k] 见下表。',
        )
      }
      return ok({ ...state, energy: expected, phase: 4 })
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: v3Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeV3(state)
  },

  reference(state) {
    return referenceOf(v3Mel, state)
  },
}

export function describeV3(state: V3State): SignalView {
  const phases = [
    { title: 'Mel 换算', detail: '手算 mel(1000)' },
    { title: 'Mel 步长', detail: '10 个边界点等分 mel(0)..mel(4000)' },
    { title: '三角权重', detail: '手算通带内每个 bin 的权重' },
    { title: '频带能量', detail: 'Σ w[k]·P[k]' },
    { title: '逆回放', detail: '由带能量铺回功率谱量残差' },
  ]
  const sub =
    state.phase === 0
      ? 0
      : state.phase === 1
        ? 0.25
        : state.phase === 2
          ? 0.5
          : state.phase === 3
            ? 0.75
            : state.revProbe
              ? 1
              : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `fs = ${V3_FS} Hz，N = ${V3_N}，${V3_FILTERS} 个三角滤波器覆盖 0..${V3_FMAX} Hz`,
      },
      { label: '本步输入', value: '手写 mel(1000)' },
      { label: '输出', value: '一个 mel 值' },
      { label: '状态怎么变', value: 'mel(f) = 2595·log10(1 + f/700)' },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `mel(0) = 0，mel(${V3_FMAX}) = ${num(hzToMel(V3_FMAX), 1)}` },
      { label: '本步输入', value: `手写等 mel 步长（${V3_FILTERS + 2} 个边界点）` },
      { label: '输出', value: '一个 mel 值' },
      { label: '状态怎么变', value: `步长 = (mel(${V3_FMAX}) − mel(0)) / ${V3_FILTERS + 1}` },
    )
  } else if (state.phase === 2) {
    const filter = v3Filter(state)
    rule.push(
      {
        label: '当前状态',
        value: `第 ${state.filterIndex} 个滤波器：${num(filter.left, 2)} – ${num(filter.center, 2)} – ${num(filter.right, 2)} Hz`,
      },
      { label: '本步输入', value: `手写通带内 ${v3Bins(state).length} 个 bin 的权重` },
      { label: '输出', value: '一组 0..1 的小数' },
      { label: '状态怎么变', value: '三角：左半升到 1，右半降到 0；带外为 0' },
    )
  } else if (state.phase === 3) {
    rule.push(
      { label: '当前状态', value: `第 ${state.filterIndex} 个滤波器权重已写好` },
      { label: '本步输入', value: '手写这个滤波器的频带能量' },
      { label: '输出', value: '一个非负数' },
      { label: '状态怎么变', value: 'E = Σ_k w[k]·P[k]' },
    )
  } else {
    rule.push(
      {
        label: '当前状态',
        value: `第 ${state.filterIndex} 个频带能量 = ${num(v3Energies(state)[state.filterIndex - 1] as number, 3)}`,
      },
      { label: '本步输入', value: '用 8 个频带能量铺回 33 个 bin 的功率谱' },
      { label: '输出', value: '与原功率谱的幅度偏差' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '频带',
      detail: `33 个 bin 被折成 ${V3_FILTERS} 个频带；低频带窄、高频带宽 —— Mel 刻度按听觉分辨率分配 bin`,
      tone: 'partial',
    },
    {
      domain: '带内分布',
      detail: '每个频带只留一个能量和，带内哪个 bin 有能量、相位是什么，都被压平了',
      tone: 'lost',
    },
  ]
  if (state.revProbe) losses.push(probeLoss(state.revProbe))

  return {
    phase: state.phase,
    phases,
    rule,
    losses,
    progress: { done: Math.round((state.phase + sub) * 100) / 100, total: 5 },
    completed: state.finished,
    revReady: state.phase === 4,
    revProbe: state.revProbe,
    revExplain: state.revProbe
      ? `${V3_FILTERS} 个频带能量都保住了，但每个频带内部只有一个总数：铺回去的频谱只能取平均功率，和原谱对不上。频带折叠是有损的 —— 部分可逆。`
      : '机器把 8 个频带能量按权重铺回 33 个 bin 的功率谱，和原功率谱在幅度域逐 bin 比。',
  }
}

export const V3_META: SignalMeta = {
  id: 'v3',
  code: 'V3',
  title: 'Mel 滤波器组',
  role: '你是一台听觉滤波器组',
  intro:
    '人耳对低频更敏感：Mel 刻度 mel(f) = 2595·log10(1 + f/700) 把频率压扁。在 Mel 刻度上等间隔铺 8 个三角滤波器，每个滤波器把落在带内的 FFT bin 按三角权重加起来。手算 mel、步长、权重和频带能量。',
  minutes: 14,
  series: '信号世界 · 语音处理',
}
