/**
 * S2 · 量化与编码 —— 你是一台 ADC。
 *
 * 两个动作必须分开做，而且顺序不能反：
 *   1. 把一个连续值落到 2^b 个档位中的一个（向下取整，取档位中心重建）
 *   2. 把档位编号写成 b 位二进制
 *
 * 关卡故意让玩家按"四舍五入"选一次档：规则卡写的是向下取整，
 * 编码与解码必须是同一个约定，否则重建值整体偏半个 LSB。
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  bitsToCode,
  codeToBits,
  quantizationErrorLsb,
  quantizeCode,
  quantizeLevels,
  quantizeValue,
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

export interface S2Commit {
  readonly value: number
  readonly code: number
  readonly bits: number
  readonly errorLsb: number
}

export interface S2State extends SignalState {
  readonly bits: number
  readonly values: readonly number[]
  readonly index: number
  readonly chosenCode: number | null
  readonly bitFlags: readonly boolean[]
  readonly committed: readonly S2Commit[]
  readonly revProbe: ReverseProbe | null
}

export type S2Op =
  | { readonly kind: 'chooseCode'; readonly code: number }
  | { readonly kind: 'toggleBit'; readonly index: number }
  | { readonly kind: 'commit' }
  | { readonly kind: 'setBits'; readonly bits: number }
  | { readonly kind: 'reverse' }

export const S2_START_BITS = 3
export const S2_REDUCED_BITS = 2
const TRAIN_VALUES = 4

export function s2Value(state: S2State): number {
  return state.values[state.index] ?? 0
}

export function s2LevelRange(code: number, bits: number): { low: number; high: number } {
  const size = 1 / quantizeLevels(bits)
  return { low: code * size, high: (code + 1) * size }
}

/**
 * 逆回放实验：把每个整数码查回档位中心，和量化前的原值逐项比。
 *
 * 只要有一个样本回不到原值，这个映射就不是一对一的 —— 判决不靠猜，
 * 靠残差里有没有非零项。
 */
export function s2Probe(state: S2State): ReverseProbe {
  const rows = state.committed
  const lsb = 1 / quantizeLevels(S2_REDUCED_BITS)
  let maxError = 0
  for (const row of rows) {
    const decoded = quantizeValue(row.code, row.bits)
    maxError = Math.max(maxError, Math.abs(decoded - row.value))
  }
  const relative = maxError / lsb
  const coarse = rows.filter((row) => row.bits === S2_REDUCED_BITS).length
  return {
    sent: `${rows.length} 个整数码（3 bit × ${rows.length - coarse}、2 bit × ${coarse}）`,
    back: '逐码查回档位中心（解码）',
    residual: `最大误差 ${residualText(maxError)}（${num(relative, 2)} LSB，2 bit 档宽 ${num(lsb, 2)}）`,
    verdict: classifyResidual(relative, 0),
  }
}

function makeState(seed: string): S2State {
  const rng = new Rng(`s2:${seed}`)
  const values = Array.from({ length: TRAIN_VALUES + 1 }, () => {
    const raw = 0.12 + (rng.nextU32() / 0xffffffff) * 0.76
    return Math.round(raw * 100) / 100
  })
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    bits: S2_START_BITS,
    values,
    index: 0,
    chosenCode: null,
    bitFlags: new Array<boolean>(S2_START_BITS).fill(false),
    committed: [],
    revProbe: null,
  }
}

function beginEncoding(state: S2State): S2State {
  return {
    ...state,
    phase: 1,
    chosenCode: state.chosenCode,
    bitFlags: new Array<boolean>(state.bits).fill(false),
  }
}

function afterCommit(state: S2State, commit: S2Commit): S2State {
  const committed = [...state.committed, commit]
  const nextIndex = state.index + 1
  const finishedTrain = state.bits === S2_START_BITS && committed.length >= TRAIN_VALUES
  const finishedReduced = state.bits !== S2_START_BITS && nextIndex >= state.values.length
  return {
    ...state,
    committed,
    index: nextIndex,
    chosenCode: null,
    bitFlags: new Array<boolean>(state.bits).fill(false),
    phase: finishedTrain ? 2 : finishedReduced ? 3 : state.phase === 1 ? 0 : state.phase,
  }
}

function targetBits(state: S2State): boolean[] {
  return codeToBits(state.chosenCode ?? 0, state.bits)
}

export const s2Quantize: Machine<S2State, S2Op, void> = {
  id: 'signal.quantize',

  init(seed: string, _assist: AssistConfig): S2State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0 || state.phase === 2) return [{ kind: 'chooseCode' }]
    if (state.phase === 1) return [{ kind: 'toggleBit' }, { kind: 'commit' }]
    return [{ kind: 'reverse' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 2 && state.bits !== S2_REDUCED_BITS) {
      return { kind: 'setBits', bits: S2_REDUCED_BITS }
    }
    if (state.phase === 0 || state.phase === 2) {
      return { kind: 'chooseCode', code: quantizeCode(s2Value(state), state.bits) }
    }
    if (state.phase === 1) {
      const target = targetBits(state)
      const wrong = target.findIndex((bit, index) => state.bitFlags[index] !== bit)
      if (wrong >= 0) return { kind: 'toggleBit', index: wrong }
      return { kind: 'commit' }
    }
    return { kind: 'reverse' }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (op.kind === 'setBits') {
      if (state.phase !== 2) return fail(state, '位深在最后一段才调')
      if (op.bits !== S2_REDUCED_BITS) {
        return fail(
          state,
          `这一关只需要对比 ${S2_REDUCED_BITS} bit：每少一位，档位减半、误差翻倍。${op.bits} bit 不是这次要看的。`,
        )
      }
      if (state.bits === op.bits) return fail(state, `已经是 ${op.bits} bit 了`)
      return ok({
        ...state,
        bits: op.bits,
        chosenCode: null,
        bitFlags: new Array<boolean>(op.bits).fill(false),
      })
    }

    if (state.phase === 0 || state.phase === 2) {
      if (op.kind !== 'chooseCode') return fail(state, '先把当前值落到一个档位上')
      if (state.chosenCode !== null) return fail(state, '档位已经选好了，下一步是编码')
      const levels = quantizeLevels(state.bits)
      if (op.code < 0 || op.code >= levels) {
        return fail(state, `${state.bits} bit 只有 0–${levels - 1} 共 ${levels} 个档位`)
      }
      const value = s2Value(state)
      const correct = quantizeCode(value, state.bits)
      if (op.code !== correct) {
        const scaled = value * levels
        return fail(
          state,
          `${state.bits} bit 共 ${levels} 档，每档 ${num(1 / levels, 4)}。${num(value)} ÷ ${num(1 / levels, 4)} = ${num(scaled, 2)}，按规则向下取整是第 ${correct} 档；你选了第 ${op.code} 档 —— 那是四舍五入。编码与解码必须用同一个约定，否则重建值会整体偏半个档。`,
        )
      }
      return ok(beginEncoding({ ...state, chosenCode: op.code }))
    }

    if (state.phase === 1) {
      if (op.kind === 'toggleBit') {
        if (state.chosenCode === null) return fail(state, '先选档位，再编码')
        if (op.index < 0 || op.index >= state.bits) return fail(state, '这一位不存在')
        const bitFlags = state.bitFlags.map((bit, index) => (index === op.index ? !bit : bit))
        return ok({ ...state, bitFlags })
      }
      if (op.kind !== 'commit') return fail(state, '拨完位就锁存')
      if (state.chosenCode === null) return fail(state, '还没有选档位')
      const written = bitsToCode(state.bitFlags)
      if (written !== state.chosenCode) {
        return fail(
          state,
          `码字 ${state.bitFlags.map((bit) => (bit ? 1 : 0)).join('')} 是第 ${written} 档，但你量化到的档位是第 ${state.chosenCode} 档。编码就是档位编号的二进制，不能另写一个。`,
        )
      }
      const value = s2Value(state)
      const commit: S2Commit = {
        value,
        code: state.chosenCode,
        bits: state.bits,
        errorLsb: quantizationErrorLsb(value, state.bits),
      }
      const next = afterCommit(state, commit)
      return ok(next)
    }

    if (op.kind !== 'reverse') return fail(state, '这一段只做一件事：跑逆回放')
    return ok({
      ...state,
      revProbe: s2Probe(state),
      finished: true,
      delegated: (state.delegated ?? 0) + 1,
    })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeS2(state)
  },

  reference(state) {
    return referenceOf(s2Quantize, state)
  },
}

export function describeS2(state: S2State): SignalView {
  const phases = [
    { title: '量化', detail: '把连续值落到 2^b 个档位之一' },
    { title: '编码', detail: '把档位编号写成 b 位二进制' },
    { title: '降位深', detail: '换成 2 bit，看误差怎么变大' },
    { title: '逆回放', detail: '整数码查回档位中心，量残差' },
  ]
  const value = s2Value(state)
  const code = state.chosenCode ?? quantizeCode(value, state.bits)
  const reconstruction = quantizeValue(code, state.bits)
  const errorLsb = quantizationErrorLsb(value, state.bits)
  const sub =
    state.phase === 0
      ? state.committed.length / TRAIN_VALUES
      : state.phase === 1
        ? 0.5
        : state.phase === 2
          ? state.bits === S2_REDUCED_BITS
            ? 0.5 + state.committed.length / (TRAIN_VALUES + 1) / 2
            : 0
          : state.revProbe
            ? 1
            : 0

  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      {
        label: '当前状态',
        value: `${state.bits} bit = ${quantizeLevels(state.bits)} 档；第 ${state.index + 1} 个采样值 ${num(value)}`,
      },
      { label: '本步输入', value: '在档位梯子上点一个档' },
      {
        label: '输出',
        value:
          state.chosenCode === null
            ? '待选：一个档位编号'
            : `第 ${code} 档，重建值 ${num(reconstruction, 4)}，误差 ${num(errorLsb, 2)} LSB`,
      },
      {
        label: '状态怎么变',
        value: `code = floor(${num(value)} × ${quantizeLevels(state.bits)})，重建取档位中心`,
      },
    )
  } else if (state.phase === 1) {
    rule.push(
      { label: '当前状态', value: `档位 ${state.chosenCode}，要写成 ${state.bits} 位二进制` },
      { label: '本步输入', value: '逐位拨 0 / 1，然后锁存' },
      { label: '输出', value: `码字 ${state.bitFlags.map((bit) => (bit ? 1 : 0)).join('')}` },
      { label: '状态怎么变', value: '码字必须等于档位编号，否则解码会偏档' },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: `${state.bits} bit；已完成 ${state.committed.length} 个样本` },
      {
        label: '本步输入',
        value: state.bits === S2_REDUCED_BITS ? '用 2 bit 处理最后一个样本' : '把位深降到 2 bit',
      },
      { label: '输出', value: `误差 ${num(errorLsb, 2)} LSB` },
      { label: '状态怎么变', value: '每少一位，档位减半，量化误差上限翻倍' },
    )
  } else {
    rule.push(
      { label: '当前状态', value: `${TRAIN_VALUES + 1} 个样本已经量化并编码` },
      { label: '本步输入', value: '按下逆回放：把整数码查回档位中心' },
      { label: '输出', value: '每个样本的还原误差' },
      { label: '状态怎么变', value: '残差写进信息账本：量化丢的是幅度分辨率' },
    )
  }

  const losses: LossEntry[] = [
    {
      domain: '幅度',
      detail: `每个值被折到 ${quantizeLevels(state.bits)} 个档位之一，误差最大半个 LSB`,
      tone: 'lost' as const,
    },
    {
      domain: '时间',
      detail: '采样时刻没有被量化影响，时间分辨率保留',
      tone: 'kept' as const,
    },
    {
      domain: '数值',
      detail: '档位编号可以无损地写成二进制码、再无损地读回来',
      tone: 'kept' as const,
    },
  ]
  if (state.committed.length > 0) {
    losses.push({
      domain: '可逆性',
      detail: '同一档位里的所有原始值都会解码成同一个值',
      tone: 'lost',
    })
  }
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
      ? `残差不是零：同一个码对应整个档位区间，解码只能回到档位中心 ${num(reconstruction, 4)}，原来的值落在区间哪一处已经不知道了。误差最大半个 LSB —— 这就是"用位数换动态范围"的全部代价。`
      : '机器会把每个整数码查回它对应的档位中心，再和量化前的原值逐项比，把最大误差写成残差。',
  }
}

export const S2_META: SignalMeta = {
  id: 's2',
  code: 'S2',
  title: '量化与编码',
  role: '你是一台 ADC',
  intro:
    '采样丢的是时间分辨率，量化丢的是幅度分辨率。你要亲手把连续值落到档位上、再写成二进制 —— 规则卡说向下取整，四舍五入会被当场抓住。',
  minutes: 12,
}
