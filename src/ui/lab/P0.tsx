import type { LabMeta, LabView } from '../../chapters/lab/common'
import { P0_CLOCKS, type P0State, p0Lcg } from '../../chapters/lab/p0'
import { hex32 } from '../../domains/prng'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { Hex32Input, RegisterFile } from './widgets'

const CLOCK_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16] as const

export const P0_META: LabMeta = {
  id: 'p0',
  code: 'P0',
  title: 'LCG',
  role: '32 位状态寄存器',
  intro: '一拍一拍地拨时钟，把 64 位乘积截断回 32 位；再暴力解出 8 位玩具 LCG 的参数。',
  minutes: 10,
}

export function describeP0(state: P0State): LabView {
  return p0Lcg.view(state) as LabView
}

export function P0Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(p0Lcg, 'prng-0', describeP0)
  const state = level.state

  return (
    <LabShell meta={P0_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            时钟 {state.clock} / {P0_CLOCKS}
          </span>
          <h3>
            {state.clock < P0_CLOCKS
              ? `第 ${state.clock + 1} 拍：x ← (1664525 · x + 1013904223) mod 2³²`
              : '跑 8 位玩具破解'}
          </h3>
        </div>

        <RegisterFile regs={[{ name: 'x', value: state.x }]} active={['x']} />

        {state.clock < P0_CLOCKS ? (
          <Hex32Input
            key={`clock-${state.clock}`}
            label="下一拍的 x（自己乘、自己截断）"
            onSubmit={(value) => level.run({ kind: 'clock', value })}
            autoFocus
          />
        ) : (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={state.finished}
              onClick={() => level.run({ kind: 'solve8' })}
            >
              枚举 256×256 组 (a, c)
            </button>
          </div>
        )}

        <div className="lab-subhead">最低位带（每拍一位）</div>
        <div className="lab-bit-strip">
          {CLOCK_SLOTS.map((slot) => {
            const bit = state.lowBits[slot - 1]
            return (
              <div
                key={`low-${slot}`}
                className={`lab-bit-cell ${bit === undefined ? '' : bit ? 'is-one' : 'is-zero'}`}
              >
                <small>{slot}</small>
                <b>{bit === undefined ? '·' : bit}</b>
              </div>
            )
          })}
        </div>

        <div className="lab-subhead">8 位玩具 LCG 的连续输出</div>
        <p className="lab-mono">
          {state.toyOutputs.map((byte) => byte.toString(16).padStart(2, '0')).join(' → ')}
        </p>
        {state.toyParams.length ? (
          <p className="lab-mono">
            命中参数：{state.toyParams.map((p) => `a=${p.a}, c=${p.c}`).join(' / ')}
          </p>
        ) : null}

        <div className="lab-subhead">状态历史 x₁…x{state.history.length}</div>
        <p className="lab-mono">
          {state.history.length
            ? state.history.map((value) => `0x${hex32(value)}`).join(' → ')
            : '待拨时钟'}
        </p>
      </div>
    </LabShell>
  )
}
