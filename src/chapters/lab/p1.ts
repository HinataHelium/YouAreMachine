/**
 * P1 · 移位异或网络
 *
 * 每个时钟把 x 依次过三级移位异或，每一级的结果都要玩家自己算完写进寄存器；
 * 跑满 4 个时钟后，再逐轮手算逆运算，把状态倒推回起点。全程没有「按一下就替你算」。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { hex32, xorshift32, xorshiftInverse } from '../../domains/prng'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export const P1_CYCLES = 4

export interface P1State extends LabState {
  readonly x0: number
  readonly x: number
  readonly cycles: number
  readonly stage: number
  readonly history: readonly number[]
  readonly invertStep: number
  readonly inverted: number | null
}

export type P1Op =
  | { readonly kind: 'applyStage'; readonly value: number }
  | { readonly kind: 'invertStage'; readonly value: number }

const STAGES = [
  { label: 'x ^= x << 13', detail: '左移 13 位再异或，高位混进低位' },
  { label: 'x ^= x >>> 17', detail: '右移 17 位再异或，往反方向混' },
  { label: 'x ^= x << 5', detail: '左移 5 位再异或，把前两步搅开' },
] as const

const PHASES = [
  { title: '位线 01–04', detail: '前两个时钟的三级移位异或' },
  { title: '位线 05–08', detail: '继续搅动状态寄存器' },
  { title: '位线 09–12', detail: '四个时钟走完，对照 xorshift32' },
  { title: '逆运算回溯', detail: '从终值逐轮倒推回起点' },
] as const

/** 给定当前值和级号，算出这一级之后的寄存器值 */
export function p1StageNext(x: number, stage: number): number {
  if (stage === 0) return (x ^ (x << 13)) >>> 0
  if (stage === 1) return (x ^ (x >>> 17)) >>> 0
  return (x ^ (x << 5)) >>> 0
}

function isU32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffffff
}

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
      invertStep: 0,
      inverted: null,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: P1State): readonly Op[] {
    if (state.finished) return []
    return state.cycles < P1_CYCLES ? [{ kind: 'applyStage' }] : [{ kind: 'invertStage' }]
  },

  expected(state: P1State): P1Op | null {
    if (state.cycles < P1_CYCLES) {
      return { kind: 'applyStage', value: p1StageNext(state.x, state.stage) }
    }
    if (state.invertStep < P1_CYCLES) {
      return { kind: 'invertStage', value: xorshiftInverse(state.x) }
    }
    return null
  },

  step(state: P1State, op: P1Op): StepResult<P1State, void> {
    if (state.finished) return illegal(state, '正向与逆向都已经走完')

    if (op.kind === 'applyStage') {
      if (state.cycles >= P1_CYCLES) return illegal(state, '4 个时钟已经跑完')
      const total = state.cycles * 3 + state.stage
      const next = p1StageNext(state.x, state.stage)
      if (!isU32(op.value)) return illegal(state, '要填 0x00000000–0xffffffff 的 32 位值')
      if (op.value !== next) {
        const stage = STAGES[state.stage] as (typeof STAGES)[number]
        return fail(
          state,
          `第 ${total + 1} 级 ${stage.label}：对 0x${hex32(state.x)} 做完这一步写进来的 0x${hex32(op.value)} 不对，${stage.detail.split('，')[0]}。`,
          total,
        )
      }
      const stage = state.stage + 1
      const cycles = state.cycles + (stage === 3 ? 1 : 0)
      return ok({
        ...state,
        x: next,
        stage: stage === 3 ? 0 : stage,
        cycles,
        history: [...state.history, next],
        phase: Math.min(3, Math.floor((total + 1) / 4)),
      })
    }

    if (state.cycles < P1_CYCLES) return illegal(state, '先跑完 12 个移位异或级')
    if (state.invertStep >= P1_CYCLES) return illegal(state, '4 轮倒推已经做完')
    if (!isU32(op.value)) return illegal(state, '要填 0x00000000–0xffffffff 的 32 位值')
    const back = xorshiftInverse(state.x)
    if (op.value !== back) {
      return fail(
        state,
        `倒推第 ${state.invertStep + 1} / ${P1_CYCLES} 轮：逆向要按相反顺序拆掉三级移位异或（先解 x ^= x << 5，再解 x ^= x >>> 17，最后解 x ^= x << 13），写进来的 0x${hex32(op.value)} 不对。`,
        12 + state.invertStep,
      )
    }
    const invertStep = state.invertStep + 1
    const done = invertStep >= P1_CYCLES
    return ok({
      ...state,
      x: back,
      invertStep,
      inverted: done ? back : null,
      phase: 3,
      finished: done,
    })
  },

  status(state: P1State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: P1State): ViewModel {
    const total = state.cycles * 3 + state.stage
    const forward = state.cycles < P1_CYCLES
    const stage = forward ? (STAGES[state.stage] as (typeof STAGES)[number]) : undefined
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule: forward
        ? [
            { label: '当前指令', value: `${total + 1} / 12 · ${stage?.label ?? ''}` },
            { label: '作用', value: stage?.detail ?? '' },
            { label: '当前状态', value: `0x${hex32(state.x)}` },
            { label: '本步输入', value: '这一级之后的 32 位值（自己移位、自己异或）' },
          ]
        : [
            { label: '当前指令', value: `倒推第 ${state.invertStep + 1} / ${P1_CYCLES} 轮` },
            { label: '作用', value: '撤销一整轮 xorshift32，把状态退回上一个时钟' },
            { label: '当前状态', value: `0x${hex32(state.x)}` },
            { label: '本步输入', value: '倒推后的 32 位值（三级移位异或反向逐个解）' },
          ],
      ledger: [
        { label: '移位异或级', value: `${total} / 12`, tone: 'hand' },
        { label: '状态寄存器', value: `0x${hex32(state.x)}` },
        {
          label: '逆运算轮次',
          value: `${state.invertStep} / ${P1_CYCLES}`,
          tone: state.invertStep > 0 ? 'hand' : 'observe',
        },
        { label: '终局校验', value: state.finished ? '正反向均与 xorshift32 一致' : '等待完成' },
      ],
      progress: { done: total + state.invertStep, total: 12 + P1_CYCLES },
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
