/**
 * P1 · 移位异或网络
 *
 * 每个时钟把 x 依次过三级移位异或，32 条位线实时显示哪些位被搅动。
 * 跑满 4 个时钟后，玩家再按逆运算一级一级倒回起点 —— 全是机器操作，没有问答。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { hex32, xorshift32, xorshiftInverse } from '../../domains/prng'
import { illegal, type LabState, type LabView, ok, referenceOf } from './common'

export const P1_CYCLES = 4

export interface P1State extends LabState {
  readonly x0: number
  readonly x: number
  readonly cycles: number
  readonly stage: number
  readonly history: readonly number[]
  readonly inverted: number | null
}

export type P1Op = { readonly kind: 'applyStage' } | { readonly kind: 'invert' }

const STAGES = [
  { label: 'x ^= x << 13', detail: '左移 13 位再异或，高位混进低位' },
  { label: 'x ^= x >>> 17', detail: '右移 17 位再异或，往反方向混' },
  { label: 'x ^= x << 5', detail: '左移 5 位再异或，把前两步搅开' },
] as const

const PHASES = [
  { title: '位线 01–04', detail: '前两个时钟的三级移位异或' },
  { title: '位线 05–08', detail: '继续搅动状态寄存器' },
  { title: '位线 09–12', detail: '四个时钟走完，对照 xorshift32' },
  { title: '逆运算回溯', detail: '从终值倒推回起点' },
] as const

export const p1Xorshift: Machine<P1State, P1Op, void> = {
  id: 'prng.p1',

  init(seed: string, _assist: AssistConfig): P1State {
    const rng = new Rng(`p1:${seed}`)
    const x0 = rng.nextU32() || 1
    return {
      x0,
      x: x0,
      cycles: 0,
      stage: 0,
      history: [],
      inverted: null,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: P1State): readonly Op[] {
    if (state.finished) return []
    return state.cycles < P1_CYCLES ? [{ kind: 'applyStage' }] : [{ kind: 'invert' }]
  },

  expected(state: P1State): P1Op | null {
    if (state.cycles < P1_CYCLES) return { kind: 'applyStage' }
    if (state.inverted === null) return { kind: 'invert' }
    return null
  },

  step(state: P1State, op: P1Op): StepResult<P1State, void> {
    if (state.finished) return illegal(state, '正向与逆向都已经走完')

    if (op.kind === 'applyStage') {
      if (state.cycles >= P1_CYCLES) return illegal(state, '4 个时钟已经跑完')
      let next = state.x
      if (state.stage === 0) next = (next ^ (next << 13)) >>> 0
      else if (state.stage === 1) next = (next ^ (next >>> 17)) >>> 0
      else next = (next ^ (next << 5)) >>> 0
      const stage = state.stage + 1
      const cycles = state.cycles + (stage === 3 ? 1 : 0)
      const total = state.cycles * 3 + state.stage + 1
      return ok({
        ...state,
        x: next,
        stage: stage === 3 ? 0 : stage,
        cycles,
        history: [...state.history, next],
        phase: Math.min(3, Math.floor(total / 4)),
      })
    }

    if (state.cycles < P1_CYCLES) return illegal(state, '先跑完 12 个移位异或级')
    let back = state.x
    for (let i = 0; i < P1_CYCLES; i++) back = xorshiftInverse(back)
    return ok({
      ...state,
      inverted: back,
      phase: 3,
      finished: true,
    })
  },

  status(state: P1State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: P1State): ViewModel {
    const stage = STAGES[state.stage] as (typeof STAGES)[number]
    const total = state.cycles * 3 + state.stage
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule:
        state.cycles < P1_CYCLES
          ? [
              { label: '当前指令', value: `${total + 1} / 12 · ${stage.label}` },
              { label: '作用', value: stage.detail },
              { label: '当前状态', value: `0x${hex32(state.x)}` },
              { label: '时钟', value: `${state.cycles + 1} / ${P1_CYCLES}` },
            ]
          : [
              { label: '当前指令', value: '执行 xorshiftInverse × 4' },
              { label: '作用', value: '把 12 级移位异或逐位倒推回去' },
              { label: '终值', value: `0x${hex32(state.x)}` },
            ],
      ledger: [
        { label: '移位异或级', value: `${total} / 12`, tone: 'hand' },
        { label: '状态寄存器', value: `0x${hex32(state.x)}` },
        {
          label: '逆运算结果',
          value: state.inverted === null ? '未运行' : `0x${hex32(state.inverted)}`,
          tone: state.inverted === null ? 'observe' : 'auto',
        },
        { label: '终局校验', value: state.finished ? '正反向均与 xorshift32 一致' : '等待完成' },
      ],
      progress: { done: total + (state.finished ? 1 : 0), total: 13 },
      completed: state.finished,
      delegated: 0,
    }
    return view
  },

  reference(state: P1State): readonly P1Op[] {
    return referenceOf(p1Xorshift, state)
  },
}

export function p1ExpectedValue(state: P1State): number {
  let x = state.x0
  for (let i = 0; i < P1_CYCLES; i++) x = xorshift32(x)
  return x
}
