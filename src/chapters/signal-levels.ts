/**
 * 信号世界（S0–S6 已实现部分）。
 *
 * 这一章和密码学那几章有个本质区别：**三角函数没法手算到精确值**。
 * 所以关卡的重心不是"逐字节复现"，而是"看清一个变换到底在做什么"：
 *   - 该算的地方照样要算（混叠频率、量化码、卷积输出都是整数）
 *   - 不该算的地方不逼你算（正弦的精确取值交给波形图）
 */

import { Rng } from '../core/prng'
import { makeStepMachine, type StepQuestion } from '../core/steps'
import { aliasFrequency, convolve, quantizeCode, sine } from '../domains/dsp'

/** 方波的傅里叶级数近似：只取奇次谐波 */
export function squareApprox(count: number, periods: number, harmonics: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const t = (periods * 2 * Math.PI * index) / count
    let sum = 0
    for (let k = 1; k <= harmonics; k += 2) sum += Math.sin(k * t) / k
    return (sum * 4) / Math.PI
  })
}

/** 量化后的正弦，用来画台阶 */
export function quantizedSine(count: number, periods: number, bits: number): number[] {
  const raw = sine(periods, count, count)
  const levels = 2 ** bits - 1
  return raw.map((value) => Math.round(((value + 1) / 2) * levels))
}

// ---------------------------------------------------------------------------
// S0 · 周期与采样率
// ---------------------------------------------------------------------------

export function buildS0(rng: Rng): StepQuestion[] {
  const sampleRate = 100 * (2 + rng.nextInt(6))
  const freq = sampleRate / (2 + rng.nextInt(6))
  const perPeriod = sampleRate / freq

  return [
    {
      kind: 'value',
      input: 'int',
      prompt: `${freq} Hz 的正弦，采样率 ${sampleRate} Hz。一个周期里有多少个采样点？`,
      plot: sine(freq, sampleRate, 64),
      plotLabel: `${freq} Hz，${sampleRate} Hz 采样下的 64 个点`,
      answer: perPeriod,
      explain: '采样点数 = 采样率 ÷ 频率。这就是"这个信号被采得多细"。',
    },
    {
      kind: 'value',
      input: 'int',
      prompt: '4 Hz 的信号用 64 Hz 采样，64 个采样点里有多少个完整周期？',
      answer: 16,
      explain: '每个周期 16 个点，64 个点正好是 16 个周期。',
    },
    {
      kind: 'option',
      prompt: '采样率不变、信号频率加倍，一个周期里的采样点会怎样？',
      options: ['变多', '不变', '变少'],
      answer: 2,
      explain: '频率越高，一个周期占的时间越短，能采到的点就越少 —— 少到某个程度就不够了。',
    },
  ]
}

// ---------------------------------------------------------------------------
// S1 · 傅里叶级数
// ---------------------------------------------------------------------------

export function buildS1(_rng: Rng): StepQuestion[] {
  return [
    {
      kind: 'value',
      input: 'int',
      prompt: '方波的傅里叶级数里，第 3 次谐波的幅度是基频的几分之一？（填分母）',
      plot: squareApprox(128, 2, 9),
      plotLabel: '方波的前 5 项奇次谐波叠加',
      answer: 3,
      explain: '方波 = (4/π)·(sin + sin3ωt/3 + sin5ωt/5 + …)。第 k 次谐波的系数是 1/k。',
    },
    {
      kind: 'value',
      input: 'int',
      prompt: '第 5 次谐波的幅度是基频的几分之一？（填分母）',
      answer: 5,
      explain: '系数按 1/k 衰减，所以高次谐波越来越小，波形越来越接近方波。',
    },
    {
      kind: 'option',
      prompt: '为什么方波的级数里只有奇次谐波？',
      options: [
        '因为方波是偶函数',
        '因为方波有半波对称：下半周期是上半周期的反相',
        '因为偶次谐波不存在',
      ],
      answer: 1,
      explain: '半波对称让偶次谐波正负相消。对称性直接决定了频谱里哪些项为零。',
    },
  ]
}

// ---------------------------------------------------------------------------
// S2 · 采样与混叠
// ---------------------------------------------------------------------------

export function buildS2(rng: Rng): StepQuestion[] {
  const sampleRate = 10 * (2 + rng.nextInt(4))
  const freq = sampleRate / 2 + 1 + rng.nextInt(4)
  const alias = aliasFrequency(freq, sampleRate)
  const mirror = 2 * sampleRate - freq

  return [
    {
      kind: 'value',
      input: 'int',
      prompt: `${freq} Hz 的信号用 ${sampleRate} Hz 采样，看起来像多少 Hz？`,
      plot: sine(freq, sampleRate, 40),
      plotLabel: `${freq} Hz 的信号，只保留了 ${sampleRate} Hz 的采样点`,
      answer: alias,
      explain: '超出奈奎斯特频率的部分会折回低频：表观频率 = |f − round(f/fs)·fs|。',
    },
    {
      kind: 'value',
      input: 'int',
      prompt: `那么 ${mirror} Hz 的信号，用同样的 ${sampleRate} Hz 采样，看起来像多少 Hz？`,
      answer: aliasFrequency(mirror, sampleRate),
      explain: '同一个表观频率可以由无数个真实频率产生 —— 采样之后它们无法区分。',
    },
    {
      kind: 'option',
      prompt: '要正确采集 40 kHz 以内最高频率为 40 kHz 的信号，采样率至少多少？',
      options: ['40 kHz', '80 kHz', '160 kHz'],
      answer: 1,
      explain: '奈奎斯特要求 fs > 2·fmax。正好等于 2 倍时边界情况很危险，工程上还要留余量。',
    },
    {
      kind: 'option',
      prompt: '为什么是 2 倍，而不是 1.5 倍？',
      options: [
        '历史原因',
        '一个正弦每个周期至少要有两个点，才能确定它的频率和相位',
        '因为 FFT 要求 2 的幂',
      ],
      answer: 1,
      explain: '一个周期只采到一个点时，你连它是正是负都不知道；两个点是重建正弦的最低要求。',
    },
  ]
}

// ---------------------------------------------------------------------------
// S3 · 量化
// ---------------------------------------------------------------------------

export function buildS3(rng: Rng): StepQuestion[] {
  const bits = 3 + rng.nextInt(3)
  const value = Math.round((0.2 + (rng.nextU32() / 0xffffffff) * 0.6) * 100) / 100
  const code = quantizeCode(value, bits)

  return [
    {
      kind: 'value',
      input: 'int',
      prompt: `${bits} bit 量化：把 ${value}（范围 0–1）量化成整数码，是多少？`,
      plot: quantizedSine(96, 2, bits),
      plotLabel: `${bits} bit 量化的正弦：${2 ** bits} 个电平`,
      answer: code,
      explain: `码值 = round(值 × (2^${bits} − 1)) = round(${value} × ${2 ** bits - 1})。`,
    },
    {
      kind: 'value',
      input: 'int',
      prompt: '同样把 0.7 用 8 bit 量化，整数码是多少？',
      answer: quantizeCode(0.7, 8),
      explain: '8 bit 有 256 个电平（0–255），量化误差最多半个电平。',
    },
    {
      kind: 'option',
      prompt: '每多 1 个量化 bit，信噪比大约提高多少？',
      options: ['约 3 dB', '约 6 dB', '约 12 dB'],
      answer: 1,
      explain: 'SNR ≈ 6.02n dB。多一位就多 6 dB，这是"用位数换动态范围"的换算率。',
    },
  ]
}

// ---------------------------------------------------------------------------
// S4 · 卷积
// ---------------------------------------------------------------------------

export function buildS4(rng: Rng): StepQuestion[] {
  const signal = [1 + rng.nextInt(3), 2 + rng.nextInt(3), 1 + rng.nextInt(3), 3 + rng.nextInt(2)]
  const kernel = [1 + rng.nextInt(2), 1 + rng.nextInt(3)]
  const y = convolve(signal, kernel)

  return [
    {
      kind: 'value',
      input: 'int',
      prompt: `x = [${signal.join(', ')}]，h = [${kernel.join(', ')}]。卷积结果 y[1] 是多少？`,
      answer: y[1] as number,
      explain: 'y[n] = Σ x[n−k]·h[k]。展开就是"当前点乘 h[0]，加上前一个点乘 h[1]"。',
    },
    {
      kind: 'value',
      input: 'int',
      prompt: '继续算 y[2]。',
      answer: y[2] as number,
      explain: '窗口每次往右滑一格，重新做一次加权和。',
    },
    {
      kind: 'value',
      input: 'int',
      prompt: 'y[3] 是多少？',
      answer: y[3] as number,
      explain: '滑动窗口卷积 —— FIR 滤波器的全部本质就是这一步。',
    },
    {
      kind: 'option',
      prompt: '卷积公式里为什么要把 h 翻转（x[n−k] 而不是 x[n+k]）？',
      options: [
        '习惯问题',
        '因为卷积是"把系统对单位冲激的响应搬到过去的时间点上"',
        '为了让结果对称',
      ],
      answer: 1,
      explain: '翻转来自"冲激发生在过去"这一点。不翻转的叫互相关，用途不同。',
    },
  ]
}

// ---------------------------------------------------------------------------
// S6 · 蝶形与 FFT
// ---------------------------------------------------------------------------

export function buildS6(_rng: Rng): StepQuestion[] {
  return [
    {
      kind: 'value',
      input: 'int',
      prompt: '2 点 DFT：x = [3, 1]（实数）。X[0] 的实部是多少？',
      answer: 4,
      explain: 'X[0] = x[0] + x[1]。2 点 DFT 只有加减，没有任何乘法。',
    },
    {
      kind: 'value',
      input: 'int',
      prompt: '同一个 x，X[1] 的实部是多少？',
      answer: 2,
      explain: 'X[1] = x[0] − x[1]。蝶形的两只输出就是"和"与"差"。',
    },
    {
      kind: 'option',
      prompt: '为什么 2 点 DFT 里只有加减？',
      options: ['因为 N 太小', '因为旋转因子只有 W⁰ = 1 和 W¹ = −1', '因为输入是实数'],
      answer: 1,
      explain: 'W = e^(−2πi/2) = −1。乘 1 和乘 −1 就是不变与取反，所以只剩加减。',
    },
    {
      kind: 'value',
      input: 'int',
      prompt: 'N = 8 的 radix-2 FFT 分几级？',
      answer: 3,
      explain: '每级把点数减半：8 → 4 → 2，共 log₂8 = 3 级。',
    },
    {
      kind: 'option',
      prompt: 'FFT 开头那一步"位反转"是为了什么？',
      options: [
        '为了让输入有序',
        '为了让每一级的蝶形都能在原地完成，不需要额外数组',
        '为了减少乘法次数',
      ],
      answer: 1,
      explain: '按位倒序重排之后，同一个蝶形的两个输入恰好相隔固定步长，可以原地覆盖。',
    },
  ]
}

export const s0Signal = makeStepMachine('signal.s0', (seed) => buildS0(new Rng(`s0:${seed}`)))
export const s1Series = makeStepMachine('signal.s1', (seed) => buildS1(new Rng(`s1:${seed}`)))
export const s2Alias = makeStepMachine('signal.s2', (seed) => buildS2(new Rng(`s2:${seed}`)))
export const s3Quantize = makeStepMachine('signal.s3', (seed) => buildS3(new Rng(`s3:${seed}`)))
export const s4Convolve = makeStepMachine('signal.s4', (seed) => buildS4(new Rng(`s4:${seed}`)))
export const s6Fft = makeStepMachine('signal.s6', (seed) => buildS6(new Rng(`s6:${seed}`)))

export interface SignalLevelMeta {
  readonly id: string
  readonly code: string
  readonly title: string
  readonly intro: string
  readonly machine: ReturnType<typeof makeStepMachine>
}

export const SIGNAL_LEVELS: readonly SignalLevelMeta[] = [
  {
    id: 's0',
    code: 'S0',
    title: '周期与采样率',
    intro: '频率决定一个周期有多长，采样率决定你多久看它一眼。',
    machine: s0Signal,
  },
  {
    id: 's1',
    code: 'S1',
    title: '傅里叶级数',
    intro: '方波不是一个"形状"，是一串越来越小的奇次谐波。',
    machine: s1Series,
  },
  {
    id: 's2',
    code: 'S2',
    title: '采样与混叠',
    intro: '采得太慢，高频会伪装成低频 —— 而且你分不出来。',
    machine: s2Alias,
  },
  {
    id: 's3',
    code: 'S3',
    title: '量化',
    intro: '把连续的振幅切成有限个台阶。每多一位，多 6 dB。',
    machine: s3Quantize,
  },
  {
    id: 's4',
    code: 'S4',
    title: '卷积',
    intro: '滤波器就是一次滑动加权和。',
    machine: s4Convolve,
  },
  {
    id: 's6',
    code: 'S6',
    title: '蝶形与 FFT',
    intro: '2 点 DFT 只有加减，剩下的就是把它们拼起来。',
    machine: s6Fft,
  },
]
