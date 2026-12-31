import type { LabMeta, LabView } from '../../chapters/lab/common'
import { P2_CYCLES, type P2State, p2Pcg } from '../../chapters/lab/p2'
import { hex32, pcgShift } from '../../domains/prng'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { BitLane, Hex32Input, RegisterFile } from './widgets'

export const P2_META: LabMeta = {
  id: 'p2',
  code: 'P2',
  title: 'PCG',
  role: '输出置换单元',
  intro: '每个时钟分三级执行：LCG 推进状态、右移异或、循环左移 27；同时记录原始低位与置换后低位。',
  minutes: 12,
}

export function describeP2(state: P2State): LabView {
  return p2Pcg.view(state) as LabView
}

const STAGES = [
  { key: 'advance', code: 'state ← a·state + c' },
  { key: 'shift', code: 'x ← x ⊕ (x >>> 18)' },
  { key: 'rotate', code: 'x ← rotl(x, 27)' },
] as const

const CYCLE_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8] as const

export function P2Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(p2Pcg, 'prng-2', describeP2)
  const state = level.state
  const previous = state.rawLane.length > 1 ? state.rawLane[state.rawLane.length - 2] : undefined
  const shifted = state.shiftedLane[state.shiftedLane.length - 1] ?? pcgShift(state.state)

  return (
    <LabShell meta={P2_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            时钟 {state.cycle} / {P2_CYCLES}
          </span>
          <h3>算出下一级：{STAGES.find((s) => s.key === state.stage)?.code}</h3>
        </div>

        <div className="lab-stage-row">
          {STAGES.map((stage) => (
            <div
              key={stage.key}
              className={`lab-stage-box ${state.stage === stage.key ? 'is-active' : ''}`}
            >
              <span>{stage.key}</span>
              <code>{stage.code}</code>
            </div>
          ))}
        </div>

        <RegisterFile regs={[{ name: 'state', value: state.state }]} active={['state']} />
        <div className="lab-subhead">32 条位线（亮起的是本级翻转的位）</div>
        <BitLane value={state.stage === 'advance' ? state.state : shifted} previous={previous} />

        {state.finished ? null : (
          <Hex32Input
            key={`${state.cycle}-${state.stage}`}
            label={`${STAGES.find((stage) => stage.key === state.stage)?.code} 之后的值`}
            onSubmit={(value) => level.run({ kind: state.stage, value })}
            autoFocus
          />
        )}

        <div className="lab-subhead">低位对照（低 8 位十六进制）</div>
        <div className="lab-cache-grid">
          {CYCLE_SLOTS.map((slot) => {
            const raw = state.rawLane[slot - 1]
            const pcg = state.pcgLane[slot - 1]
            return (
              <div key={`lane-${slot}`} className="lab-cache-line">
                <span>{slot}</span>
                <b>raw {raw === undefined ? '──' : (raw & 0xff).toString(16).padStart(2, '0')}</b>
                <b>pcg {pcg === undefined ? '──' : (pcg & 0xff).toString(16).padStart(2, '0')}</b>
              </div>
            )
          })}
        </div>
        <p className="lab-mono">
          起点 0x{hex32(state.initial)}　·　当前状态 0x{hex32(state.state)}
        </p>
      </div>
    </LabShell>
  )
}
