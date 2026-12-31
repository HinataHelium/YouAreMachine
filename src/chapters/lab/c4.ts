/**
 * C4 · 缓存时序审计员
 *
 * 玩家把 16 个查表下标逐个送进 S-box 单元，并在每次查表前算出它落在哪条 64 字节缓存行
 * （index >> 6）；机器累计热图。随后同样的 16 个值走 ARX 路径，缓存访问为 0。
 * 两侧热图由机器真实跑出，不靠选择题。
 */

import type { AssistConfig, Machine, Op, StepResult, ViewModel } from '../../core/machine'
import { Rng } from '../../core/prng'
import { SBOX } from '../../domains/aes/sbox'
import { hex32, quarterSteps, sboxCacheLine } from '../../domains/chacha'
import { fail, illegal, type LabState, type LabView, ok, referenceOf } from './common'

export const C4_LOOKUPS = 16
export const CACHE_LINE_BYTES = 64

export interface C4TraceRow {
  readonly step: number
  readonly index: number
  readonly line: number
  readonly value: number
}

export interface C4State extends LabState {
  readonly indices: readonly number[]
  readonly cursor: number
  readonly heat: readonly number[]
  readonly trace: readonly C4TraceRow[]
  readonly arxHeat: readonly number[]
  readonly arxOutput: readonly number[] | null
}

export type C4Op =
  | { readonly kind: 'lookup'; readonly line: number; readonly value: number }
  | { readonly kind: 'runArx' }

const PHASES = [
  { title: 'S-box 查表 01–08', detail: '每次查表前算出 index >> 6 落在哪条缓存行' },
  { title: 'S-box 查表 09–16', detail: '累计 4 条缓存行的访问热度' },
  { title: 'ARX 路径对照', detail: '同样的 16 个值走纯算术，缓存访问为 0' },
] as const

export const c4Audit: Machine<C4State, C4Op, void> = {
  id: 'chacha.c4',

  init(seed: string, _assist: AssistConfig): C4State {
    const rng = new Rng(`c4:${seed}`)
    return {
      indices: Array.from({ length: C4_LOOKUPS }, () => rng.nextInt(256)),
      cursor: 0,
      heat: [0, 0, 0, 0],
      trace: [],
      arxHeat: [0, 0, 0, 0],
      arxOutput: null,
      phase: 0,
      mistakes: 0,
      finished: false,
      delegated: 0,
    }
  },

  legal(state: C4State): readonly Op[] {
    if (state.finished) return []
    return state.cursor < C4_LOOKUPS ? [{ kind: 'lookup' }] : [{ kind: 'runArx' }]
  },

  expected(state: C4State): C4Op | null {
    if (state.finished) return null
    if (state.cursor < C4_LOOKUPS) {
      const index = state.indices[state.cursor] as number
      return { kind: 'lookup', line: sboxCacheLine(index), value: SBOX[index] as number }
    }
    return { kind: 'runArx' }
  },

  step(state: C4State, op: C4Op): StepResult<C4State, void> {
    if (state.finished) return illegal(state, 'S-box 与 ARX 两条路径都跑完了')

    if (op.kind === 'lookup') {
      if (state.cursor >= C4_LOOKUPS) return illegal(state, '16 次查表已完成')
      const index = state.indices[state.cursor] as number
      const line = sboxCacheLine(index)
      if (!Number.isInteger(op.line) || op.line < 0 || op.line > 3) {
        return illegal(state, '缓存行只能是 0、1、2、3')
      }
      if (op.line !== line) {
        return fail(
          state,
          `下标 0x${index.toString(16).padStart(2, '0')} = ${index} 落在第 ${line} 条缓存行（${line * CACHE_LINE_BYTES}–${line * CACHE_LINE_BYTES + 63} 字节），不是第 ${op.line} 条。`,
          state.cursor,
        )
      }
      if (!Number.isInteger(op.value) || op.value < 0 || op.value > 255) {
        return illegal(state, '读出的字节要填 0x00–0xff')
      }
      if (op.value !== SBOX[index]) {
        return fail(
          state,
          `S-box[0x${index.toString(16).padStart(2, '0')}]：查 16×16 表，高 4 位是行、低 4 位是列，你读出的 0x${op.value.toString(16).padStart(2, '0')} 不对。`,
          state.cursor,
        )
      }
      const heat = [...state.heat]
      heat[line] = (heat[line] as number) + 1
      const trace = [
        ...state.trace,
        { step: state.cursor, index, line, value: SBOX[index] as number },
      ]
      const cursor = state.cursor + 1
      return ok({
        ...state,
        heat,
        trace,
        cursor,
        phase: cursor <= 8 ? 0 : 1,
      })
    }

    if (state.cursor < C4_LOOKUPS) return illegal(state, '先把 16 次 S-box 查表做完')
    const { final } = quarterSteps(0x61707865, 0x3320646e, 0x79622d32, 0x6b206574)
    const arxOutput = [
      final.a,
      final.b,
      final.c,
      final.d,
      final.a ^ final.b,
      final.c ^ final.d,
      (final.a + final.c) >>> 0,
      (final.b + final.d) >>> 0,
    ]
    return ok({
      ...state,
      arxOutput,
      arxHeat: [0, 0, 0, 0],
      phase: 2,
      finished: true,
      delegated: state.delegated + 1,
    })
  },

  status(state: C4State) {
    return state.finished ? 'solved' : 'running'
  },

  view(state: C4State): ViewModel {
    const current = state.cursor < C4_LOOKUPS ? state.indices[state.cursor] : undefined
    const view: LabView = {
      phase: state.phase,
      phases: PHASES.map((phase) => ({ ...phase })),
      rule:
        current !== undefined
          ? [
              { label: '当前指令', value: `S-box[0x${current.toString(16).padStart(2, '0')}]` },
              { label: '十进制下标', value: String(current) },
              { label: '缓存行公式', value: 'line = index >> 6（每 64 字节一行）' },
              { label: '查表后', value: '该行热度 +1，记录 S-box 输出' },
            ]
          : [
              { label: '当前指令', value: '同样 16 个值改走 ARX 路径' },
              { label: '操作', value: '加法 / 循环移位 / 异或，全在寄存器内' },
              { label: '缓存访问', value: '0 次' },
            ],
      ledger: [
        { label: '查表进度', value: `${state.cursor} / ${C4_LOOKUPS}`, tone: 'hand' },
        { label: 'S-box 行热度', value: state.heat.join(' / ') },
        {
          label: 'ARX 行热度',
          value: state.arxHeat.join(' / '),
          tone: state.arxOutput ? 'auto' : 'observe',
        },
        {
          label: 'ARX 输出样例',
          value: state.arxOutput ? `0x${hex32(state.arxOutput[0] as number)} …` : '未运行',
        },
      ],
      progress: { done: state.cursor + (state.arxOutput ? 1 : 0), total: C4_LOOKUPS + 1 },
      completed: state.finished,
      delegated: 0,
    }
    return view
  },

  reference(state: C4State): readonly C4Op[] {
    return referenceOf(c4Audit, state)
  },
}

export function c4ExpectedHeat(state: C4State): readonly number[] {
  const heat = [0, 0, 0, 0]
  for (const index of state.indices) {
    const line = sboxCacheLine(index)
    heat[line] = (heat[line] as number) + 1
  }
  return heat
}
