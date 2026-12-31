/**
 * S5 · DFT 与 FFT —— 你是一个蝶形运算单元。
 *
 * 前半段：4 点 DFT 是四条向量首尾相接。玩家在复平面上点出端点，
 * 每一步都能看到"这一项往哪个方向推了多远"。
 *
 * 后半段：同样的 4 个点，换成 DIT 蝶形网络。玩家自己选旋转因子、
 * 自己算一次复数乘加，走完 2 级 4 个蝶形。结果必须和 DFT 逐项相同 ——
 * FFT 不是新变换，是 DFT 的快速算法。
 *
 * 最后加一段加窗：同样的频谱分辨率下，旁瓣和主瓣宽度的取舍。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  applyWindow,
  bitReverseOrder,
  butterfly,
  butterflyPlan,
  type Complex,
  cAdd,
  cMul,
  cx,
  dftComplex,
  fftOpCount,
  ifft,
  magnitudeSpectrum,
  twoTone,
  WINDOW_NAMES,
  WINDOW_TITLE,
  type WindowName,
  windowMetrics,
  windowValue,
} from '../../domains/dsp'
import type {
  LossEntry,
  ReverseProbe,
  RuleRow,
  SignalMeta,
  SignalState,
  SignalView,
} from './common'
import { classifyResidual, fail, num, ok, probeLoss, referenceOf, residualText } from './common'

/** 位反转重排后的原始下标顺序（N=4 → [0, 2, 1, 3]） */
export function s5BitReverseOrder(size: number): readonly number[] {
  const bits = Math.round(Math.log2(size))
  return Array.from({ length: size }, (_, index) => {
    let out = 0
    for (let i = 0; i < bits; i++) out |= ((index >> i) & 1) << (bits - 1 - i)
    return out
  })
}

export interface S5State extends SignalState {
  readonly x: readonly number[]
  readonly dftK: number
  readonly dftResults: readonly (Complex | null)[]
  readonly reversed: boolean
  readonly butterflyIndex: number
  readonly fftValues: readonly Complex[]
  readonly twiddle: number | null
  readonly window: WindowName
  readonly revProbe: ReverseProbe | null
}

export type S5Op =
  | { readonly kind: 'placeDft'; readonly re: number; readonly im: number }
  | { readonly kind: 'reverseInput'; readonly order?: readonly number[] }
  | { readonly kind: 'pickTwiddle'; readonly k: number }
  | {
      readonly kind: 'commitButterfly'
      readonly sumRe: number
      readonly sumIm: number
      readonly diffRe: number
      readonly diffIm: number
    }
  | { readonly kind: 'setWindow'; readonly name: WindowName }
  | { readonly kind: 'reverse' }

const SIGNAL_CHOICES: readonly (readonly number[])[] = [
  [1, 2, 3, 4],
  [1, 2, 3, 2],
  [1, 2, 1, 0],
  [0, 1, 2, 3],
]

export const S5_WINDOW_N = 64
export const S5_TONE_A = 8
export const S5_TONE_B = 13
export const S5_WINDOW_TASK = '旁瓣 ≤ −40 dB、主瓣 ≤ 4.5 bin、两个音还分得开'

function makeState(seed: string): S5State {
  const rng = new Rng(`s5:${seed}`)
  const x = SIGNAL_CHOICES[rng.nextInt(SIGNAL_CHOICES.length)] ?? SIGNAL_CHOICES[0]
  if (!x) throw new Error('unreachable')
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    x,
    dftK: 0,
    dftResults: new Array<Complex | null>(4).fill(null),
    reversed: false,
    butterflyIndex: 0,
    fftValues: x.map((value) => cx(value)),
    twiddle: null,
    window: 'rect',
    revProbe: null,
  }
}

export function s5DftTruth(state: S5State): Complex[] {
  return dftComplex(state.x.map((value) => cx(value)))
}

/** 当前 k 的四个贡献项：x[n]·W_4^(kn) */
export function s5DftTerms(state: S5State): Complex[] {
  const n = 4
  const terms: Complex[] = []
  for (let index = 0; index < n; index++) {
    const angle = (-2 * Math.PI * state.dftK * index) / n
    const w = cx(Math.cos(angle), Math.sin(angle))
    terms.push(cMul(cx(state.x[index] as number), w))
  }
  return terms
}

export function s5Plan(state: S5State) {
  return butterflyPlan(4)[state.butterflyIndex] ?? null
}

export interface S5WindowReport {
  readonly window: WindowName
  readonly sidelobeDb: number
  readonly mainLobeBins: number
  readonly spectrum: number[]
  readonly peaks: number
  readonly ok: boolean
}

/** 两音信号在当前窗下的真实频谱与指标 */
export function s5WindowReport(window: WindowName): S5WindowReport {
  const clean = twoTone(S5_WINDOW_N, S5_TONE_A, S5_TONE_B)
  const shaped = applyWindow(clean, window)
  const spectrum = magnitudeSpectrum(shaped)
  const metrics = windowMetrics(window, S5_WINDOW_N)
  const peak = Math.max(...spectrum)
  let peaks = 0
  for (let k = 1; k < spectrum.length - 1; k++) {
    const left = spectrum[k - 1] as number
    const current = spectrum[k] as number
    const right = spectrum[k + 1] as number
    if (current > left && current >= right && current > peak * 0.2) peaks++
  }
  return {
    window,
    sidelobeDb: metrics.sidelobeDb,
    mainLobeBins: metrics.mainLobeBins,
    spectrum,
    peaks,
    ok: metrics.sidelobeDb <= -40 && metrics.mainLobeBins <= 4.5 && peaks >= 2,
  }
}

function complexMatch(value: Complex, re: number, im: number): boolean {
  return Math.abs(value.re - re) < 1e-6 && Math.abs(value.im - im) < 1e-6
}

/**
 * 逆回放实验：两段分开量。
 *
 *   1. 把 4 点 DFT 的结果做一次 IFFT，看能不能逐项回到原序列 —— 这是变换本身。
 *   2. 看这次选中的窗：每个样本被乘上 w[n]。要从加窗后的数据里把样本恢复
 *      出来，就得除以 w[n]；w[n] 越小，这个恢复越是在放大噪声。端点权值
 *      到底有多小，量出来就是。
 *
 * 变换回得来、窗又把边缘乘掉一部分 —— 于是得到的是"部分可逆"，不是拍脑袋。
 */
export function s5Probe(state: S5State): ReverseProbe {
  const truth = s5DftTruth(state)
  const back = ifft(
    truth.map((value) => value.re),
    truth.map((value) => value.im),
  ).re
  let roundTrip = 0
  for (let i = 0; i < state.x.length; i++) {
    roundTrip = Math.max(roundTrip, Math.abs((back[i] ?? 0) - (state.x[i] as number)))
  }

  const n = S5_WINDOW_N
  const weights = Array.from({ length: n }, (_, index) => windowValue(state.window, index, n))
  const weak = weights.filter((weight) => weight < 0.1).length
  const minWeight = Math.min(...weights)

  const peak = Math.max(...state.x.map((value) => Math.abs(value)), 1)
  const relative = roundTrip / peak
  const transformVerdict = classifyResidual(relative, 0.1)
  const verdict = transformVerdict === 'yes' ? (weak > 0 ? 'partial' : 'yes') : transformVerdict

  return {
    sent: `4 点 DFT 结果 + ${n} 点时域样本（${WINDOW_TITLE[state.window]}）`,
    back: 'IFFT 回时域逐项比，再查每个样本的窗权 w[n]',
    residual: `回环偏差 ${residualText(roundTrip)}；窗权最小 ${num(minWeight, 3)}（${weak}/${n} 个样本权值 < 0.1）`,
    verdict,
  }
}

function formatComplex(value: Complex): string {
  const re = num(value.re, 2)
  const im = num(value.im, 2)
  if (Number(re) === 0 && Number(im) === 0) return '0'
  if (Number(re) === 0) return `${im}j`
  if (Number(im) === 0) return re
  return `${re} ${Number(im) < 0 ? '−' : '+'} ${Math.abs(Number(im))}j`
}

export const s5Fft: Machine<S5State, S5Op, void> = {
  id: 'signal.fft',

  init(seed: string, _assist: AssistConfig): S5State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'placeDft' }]
    if (state.phase === 1) {
      if (!state.reversed) return [{ kind: 'reverseInput' }]
      return state.twiddle === null ? [{ kind: 'pickTwiddle' }] : [{ kind: 'commitButterfly' }]
    }
    if (state.phase === 2) return [{ kind: 'setWindow' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      const target = s5DftTruth(state)[state.dftK]
      if (!target) return null
      return { kind: 'placeDft', re: target.re, im: target.im }
    }
    if (state.phase === 1) {
      if (!state.reversed)
        return { kind: 'reverseInput', order: s5BitReverseOrder(state.fftValues.length) }
      const plan = s5Plan(state)
      if (!plan) return null
      if (state.twiddle === null) return { kind: 'pickTwiddle', k: plan.wK }
      const a = state.fftValues[plan.a] as Complex
      const b = state.fftValues[plan.b] as Complex
      const result = butterfly(a, b, plan.w)
      return {
        kind: 'commitButterfly',
        sumRe: result.sum.re,
        sumIm: result.sum.im,
        diffRe: result.diff.re,
        diffIm: result.diff.im,
      }
    }
    if (state.phase === 2) return { kind: 'setWindow', name: 'hamming' }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'placeDft') return fail(state, '现在做 4 点 DFT：在复平面上点出 X_k 的端点')
      const target = s5DftTruth(state)[state.dftK]
      if (!target) return fail(state, '4 个频点已经算完了')
      if (!complexMatch(target, op.re, op.im)) {
        const terms = s5DftTerms(state)
        let prefix = cx(0)
        const partial = terms.map((term) => {
          prefix = cAdd(prefix, term)
          return prefix
        })
        const hit = partial.findIndex((value) => complexMatch(value, op.re, op.im))
        if (hit >= 0) {
          return fail(
            state,
            `你点的是第 ${hit + 1} 项的端点 —— 那是部分和，还没有把四项加完。X_${state.dftK} 要把 ${state.dftK === 0 ? '四个实数' : `四个旋转后的向量`} 全部首尾相接。`,
          )
        }
        return fail(
          state,
          `X_${state.dftK} = ${terms.map(formatComplex).join(' + ')} = ${formatComplex(target)}。你点的是 (${num(op.re)}, ${num(op.im)})。`,
        )
      }
      const dftResults = [...state.dftResults]
      dftResults[state.dftK] = target
      const nextK = state.dftK + 1
      return ok({
        ...state,
        dftResults,
        dftK: nextK,
        phase: nextK >= 4 ? 1 : 0,
      })
    }

    if (state.phase === 1) {
      if (op.kind === 'reverseInput') {
        if (state.reversed) return fail(state, '输入已经按位倒序过了')
        const size = state.fftValues.length
        const bits = Math.round(Math.log2(size))
        const order = s5BitReverseOrder(size)
        const given = op.order ?? []
        if (given.length !== order.length || given.some((value, index) => value !== order[index])) {
          return fail(
            state,
            `位反转重排：把下标 0–${size - 1} 写成 ${bits} 位二进制，位数倒过来读，按新位置排。你写的顺序是 [${given.join(', ')}]。`,
          )
        }
        return ok({ ...state, reversed: true, fftValues: bitReverseOrder(state.fftValues) })
      }
      if (!state.reversed) {
        return fail(state, '第一步是位反转重排：让每一级的蝶形都能在原地完成')
      }
      const plan = s5Plan(state)
      if (!plan) return fail(state, '蝶形已经走完了')
      if (op.kind === 'pickTwiddle') {
        if (state.twiddle !== null) return fail(state, '这一级已经选过旋转因子了')
        if (op.k !== plan.wK) {
          return fail(
            state,
            `这一级是 size = ${plan.size} 的蝶形，旋转因子只能取 W_${plan.size}^0 … W_${plan.size}^${plan.size / 2 - 1}。你选的是 W_${plan.size}^${op.k}（对应 W_4^${op.k}）—— 旋转因子按级递增，不能跳级。`,
          )
        }
        return ok({ ...state, twiddle: op.k })
      }
      if (op.kind !== 'commitButterfly') return fail(state, '现在做一次蝶形：选 W，然后算两个输出')
      if (state.twiddle === null) return fail(state, '先选旋转因子')
      const a = state.fftValues[plan.a] as Complex
      const b = state.fftValues[plan.b] as Complex
      const result = butterfly(a, b, plan.w)
      const matches =
        complexMatch(result.sum, op.sumRe, op.sumIm) &&
        complexMatch(result.diff, op.diffRe, op.diffIm)
      if (!matches) {
        return fail(
          state,
          `a = ${formatComplex(a)}，b = ${formatComplex(b)}，W = ${formatComplex(plan.w)}。先算 W·b，再算 a + W·b 和 a − W·b；你写的是 ${formatComplex({ re: op.sumRe, im: op.sumIm })} 和 ${formatComplex({ re: op.diffRe, im: op.diffIm })}，其中至少一个不对。`,
        )
      }
      const fftValues = [...state.fftValues]
      fftValues[plan.a] = result.sum
      fftValues[plan.b] = result.diff
      const nextIndex = state.butterflyIndex + 1
      return ok({
        ...state,
        fftValues,
        butterflyIndex: nextIndex,
        twiddle: null,
        phase: nextIndex >= butterflyPlan(4).length ? 2 : 1,
      })
    }

    if (state.phase === 2) {
      if (op.kind !== 'setWindow') return fail(state, '现在选一个窗')
      if (!WINDOW_NAMES.includes(op.name)) return fail(state, '没有这个窗')
      const next = { ...state, window: op.name }
      const report = s5WindowReport(op.name)
      return ok(report.ok ? { ...next, phase: 3 } : next)
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: s5Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS5(state)
  },

  reference(state) {
    return referenceOf(s5Fft, state)
  },
}

export function describeS5(state: S5State): SignalView {
  const phases = [
    { title: '4 点 DFT', detail: '四个向量首尾相接，点出每个 X_k 的端点' },
    { title: '蝶形', detail: '位反转 + 两级蝶形，自己做复数乘加' },
    { title: '加窗', detail: '旁瓣与主瓣宽度的取舍' },
    { title: '逆回放', detail: 'IFFT 回时域，再查窗权' },
  ]
  const plan = s5Plan(state)
  const report = s5WindowReport(state.window)
  const dftTruth = s5DftTruth(state)
  const ops = fftOpCount(4)
  const sub =
    state.phase === 0
      ? state.dftK / 4
      : state.phase === 1
        ? (state.reversed ? 0.25 : 0) + (state.butterflyIndex / butterflyPlan(4).length) * 0.75
        : state.phase === 2
          ? report.ok
            ? 1
            : 0.4
          : state.revProbe
            ? 1
            : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      { label: '当前状态', value: `x = [${state.x.join(', ')}]；正在算 X_${state.dftK}` },
      { label: '本步输入', value: '四个 x[n]·W_4^(kn) 首尾相接，点出终点' },
      { label: '输出', value: `X_${state.dftK} 的实部与虚部` },
      { label: '状态怎么变', value: '四个频点算完，频域表就填满了' },
    )
  } else if (state.phase === 1) {
    rule.push(
      {
        label: '当前状态',
        value: state.reversed
          ? `位反转后：[${state.fftValues.map(formatComplex).join(', ')}]；第 ${state.butterflyIndex + 1}/4 个蝶形`
          : '输入还没重排',
      },
      {
        label: '本步输入',
        value: plan
          ? `选 W_${plan.size}^k，然后算 a ± W·b（a=${formatComplex(state.fftValues[plan.a] as Complex)}，b=${formatComplex(state.fftValues[plan.b] as Complex)}）`
          : '收尾',
      },
      { label: '输出', value: plan ? `两个输出放回位置 ${plan.a} 与 ${plan.b}` : '4 点 FFT 结果' },
      {
        label: '状态怎么变',
        value: `每级把点数减半：2 级，${ops.fftMults} 次复数乘（直接 DFT 要 ${ops.directMults} 次）`,
      },
    )
  } else if (state.phase === 2) {
    rule.push(
      {
        label: '当前状态',
        value: `当前窗：${WINDOW_TITLE[state.window]}；旁瓣 ${num(report.sidelobeDb, 1)} dB，主瓣 ${num(report.mainLobeBins, 1)} bin，数到 ${report.peaks} 个峰`,
      },
      { label: '本步输入', value: '换一个窗，看旁瓣和主瓣怎么互相让步' },
      { label: '输出', value: `两音（bin ${S5_TONE_A} 与 ${S5_TONE_B}）的频谱` },
      {
        label: '状态怎么变',
        value: '目标：旁瓣压到 −40 dB 以下，同时主瓣不超过 4.5 bin、两个音还分得开',
      },
    )
  } else {
    rule.push(
      {
        label: '当前状态',
        value: `DFT 与 FFT 的结果逐项相同：${dftTruth.map(formatComplex).join(', ')}`,
      },
      { label: '本步输入', value: '按下逆回放：IFFT 回时域，并查每个样本的窗权' },
      { label: '输出', value: '回环偏差与最小的窗权' },
      { label: '状态怎么变', value: '残差写进信息账本' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '时间',
      detail: 'FFT 是可逆的：4 个时域点 ↔ 4 个频域点，信息量不变',
      tone: 'kept' as const,
    },
    {
      domain: '相位',
      detail: '复数频谱同时保留幅度和相位；只取幅度才会丢相位',
      tone: 'kept' as const,
    },
    {
      domain: '窗',
      detail: report.ok
        ? 'Hann/Blackman 两端为 0，边缘样本被永久抹掉；主瓣变宽，近的两个频率会糊在一起'
        : '当前窗还没有满足旁瓣与主瓣的指标',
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
      ? `两段残差各说一件事：DFT → IFFT 回来逐项相同，变换本身没有任何损失；但 ${WINDOW_TITLE[state.window]} 把端点样本乘到只有 ${num(windowValue(state.window, 0, S5_WINDOW_N), 2)}，要从加窗后的数据里恢复它们就得除以这么小的数，噪声一起被放大。窗是频域分辨率和时域完整性之间的一次交换 —— 所以是部分可逆。`
      : '机器会把 DFT 结果做 IFFT 回时域逐项比对，同时把当前窗每个位置的权值列出来，看边缘被压掉了多少。',
  }
}

export const S5_META: SignalMeta = {
  id: 's5',
  code: 'S5',
  title: 'DFT 与 FFT',
  role: '你是一个蝶形运算单元',
  intro:
    '四个时域点 → 四个频域点。先用向量加法做一遍 DFT，再换成位反转 + 两级蝶形做一遍；结果必须逐项相同。最后用窗函数交换旁瓣与主瓣宽度。',
  minutes: 20,
}
