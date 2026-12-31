/**
 * P0 · 32 位 LCG 状态寄存器
 *
 * 玩家自己拨 16 个时钟，把 a·x+c 的 64 位乘积截断成 32 位状态，
 * 在低位带上亲眼看到 0/1 交替；最后跑一次 8 位玩具 LCG 的暴力破解。
 * 没有任何选择题。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { hex32, LCG_A, LCG_C, lcgNext, lcgSequence, lcgSolve8 } from '../../domains/prng'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export const P0_CLOCKS = 16

export interface P0State extends LabState {
  readonly x0: number
  readonly x: number
  readonly clock: number
  readonly history: readonly number[]
  readonly lowBits: readonly number[]
  readonly toyOutputs: readonly number[]
  readonly toyParams: readonly { readonly a: number; readonly c: number }[]
}

export type P0Op = { readonly kind: 'clock'; readonly value: number } | { readonly kind: 'solve8' }

const PHASES = [
  { title: '时钟 01–08', detail: 'a·x+c 取低 32 位，看进位被截掉' },
  { title: '时钟 09–16', detail: '最低位逐拍落进低位带' },
  { title: '8 位玩具破解', detail: '枚举 256×256 组 (a, c) 反解参数' },
] as const

export function p0ToyOutputs(seed: string): readonly number[] {
  const rng = new Rng(`p0-toy:${seed}`)
  const a = 1 + rng.nextInt(255)
  const c = rng.nextInt(256)
  let x = rng.nextInt(256)
  const outputs = [x]
  for (let i = 0; i < 4; i++) {
    x = (a * x + c) & 0xff
    outputs.push(x)
  }
  return outputs
}

export const p0Lcg: Machine<P0State, P0Op, void> = {
  id: 'prng.p0',

  init(seed: string, _assist: AssistConfig): P0State {
    const rng = new Rng(`p0:${seed}`)
    const x0 = rng.nextU32()
    return {
      x0,
      x: x0,
      clock: 0,
      history: [],
      lowBits: [],
      toyOutputs: p0ToyOutputs(seed),
      toyParams: [],
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: P0State): readonly Op[] {
    if (state.finished) return []
    return state.clock < P0_CLOCKS ? [{ kind: 'clock' }] : [{ kind: 'solve8' }]
  },

  expected(state: P0State): P0Op | null {
    if (state.clock < P0_CLOCKS) return { kind: 'clock', value: lcgNext(state.x) }
    if (state.toyParams.length === 0) return { kind: 'solve8' }
    return null
  },

  step(state: P0State, op: P0Op): StepResult<P0State, void> {
    if (state.finished) return illegal(state, '寄存器已经跑完 16 拍并完成破解')

    if (op.kind === 'clock') {
      if (state.clock >= P0_CLOCKS) return illegal(state, '16 个时钟已经拨完')
      const next = lcgNext(state.x)
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 0xffffffff) {
        return illegal(state, '要填 0x00000000–0xffffffff 的 32 位状态')
      }
      if (op.value !== next) {
        return fail(
          state,
          `这一拍是 (${LCG_A} × 0x${hex32(state.x)} + ${LCG_C}) 取低 32 位，填进来的 0x${hex32(op.value)} 不对，再乘一遍。`,
          state.clock,
        )
      }
      const history = [...state.history, next]
      const lowBits = [...state.lowBits, next & 1]
      const clock = state.clock + 1
      return ok({
        ...state,
        x: next,
        clock,
        history,
        lowBits,
        phase: clock <= 8 ? 0 : 1,
      })
    }

    if (state.clock < P0_CLOCKS) return illegal(state, '先拨完 16 个时钟，再跑暴力破解')
    const hits = lcgSolve8(state.toyOutputs)
    return ok({
      ...state,
      toyParams: hits.map(({ a, c }) => ({ a, c })),
      phase: 2,
      finished: true,
    })
  },

  status(state: P0State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: P0State): ViewModel {
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule: [
        {
          label: '当前指令',
          value:
            state.clock < P0_CLOCKS ? `第 ${state.clock + 1} / ${P0_CLOCKS} 拍` : '暴力枚举 (a, c)',
        },
        { label: '递推式', value: 'x ← (1664525 · x + 1013904223) mod 2³²' },
        { label: '当前 x', value: `0x${hex32(state.x)}` },
        {
          label: '本步输入',
          value:
            state.clock < P0_CLOCKS
              ? '下一拍的 x（8 位十六进制，自己算）'
              : '256 × 256 组 (a, c) 全试',
        },
      ],
      ledger: [
        { label: '时钟', value: `${state.clock} / ${P0_CLOCKS}`, tone: 'hand' },
        { label: '寄存器 x', value: `0x${hex32(state.x)}` },
        { label: '低位带', value: state.lowBits.length ? state.lowBits.join(' ') : '待记录' },
        {
          label: '8 位破解',
          value: state.toyParams.length
            ? state.toyParams.map((p) => `a=${p.a}, c=${p.c}`).join(' / ')
            : '未运行',
          tone: state.toyParams.length ? 'auto' : 'observe',
        },
      ],
      progress: { done: state.clock + (state.finished ? 1 : 0), total: P0_CLOCKS + 1 },
      completed: state.finished,
      delegated: state.delegated,
    }
    return view
  },

  reference(state: P0State): readonly P0Op[] {
    return referenceOf(p0Lcg, state)
  },
}

export function p0ExpectedSequence(state: P0State): readonly number[] {
  return lcgSequence(state.x0, P0_CLOCKS)
}
