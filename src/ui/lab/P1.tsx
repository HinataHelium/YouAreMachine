import type { LabMeta, LabView } from '../../chapters/lab/common'
import { P1_CYCLES, type P1State, p1Xorshift } from '../../chapters/lab/p1'
import { hex32 } from '../../domains/prng'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { BitLane, RegisterFile } from './widgets'

export const P1_META: LabMeta = {
  id: 'p1',
  code: 'P1',
  title: 'Xorshift',
  role: '移位异或网络',
  intro: '每一级把移位后的位阵列异或回原寄存器，12 级走完再逐位倒推回起点。',
  minutes: 10,
}

const STAGES = ['x ^= x << 13', 'x ^= x >>> 17', 'x ^= x << 5'] as const

export function describeP1(state: P1State): LabView {
  return p1Xorshift.view(state) as LabView
}

export function P1Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(p1Xorshift, 'prng-1', describeP1)
  const state = level.state
  const total = state.cycles * 3 + state.stage
  const previous = state.history.length > 0 ? state.history[state.history.length - 1] : undefined

  return (
    <LabShell meta={P1_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            级 {total} / 12 · 时钟 {state.cycles} / {P1_CYCLES}
          </span>
          <h3>{state.cycles < P1_CYCLES ? '执行下一级移位异或' : '执行逆运算回溯'}</h3>
        </div>

        <div className="lab-stage-row">
          {STAGES.map((label, index) => (
            <div
              key={label}
              className={`lab-stage-box ${state.cycles < P1_CYCLES && state.stage === index ? 'is-active' : ''}`}
            >
              <span>级 {index + 1}</span>
              <code>{label}</code>
            </div>
          ))}
        </div>

        <RegisterFile regs={[{ name: 'x', value: state.x }]} active={['x']} />
        <div className="lab-subhead">32 条位线（亮起的是本级翻转的位）</div>
        <BitLane value={state.x} previous={previous} />

        {state.cycles < P1_CYCLES ? (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => level.run({ kind: 'applyStage' })}
            >
              执行 {STAGES[state.stage]}
            </button>
          </div>
        ) : (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={state.finished}
              onClick={() => level.run({ kind: 'invert' })}
            >
              逆运算 × 4，回溯到起点
            </button>
          </div>
        )}

        <p className="lab-mono">
          起点 0x{hex32(state.x0)}　·　终值 0x{hex32(state.x)}
          {state.inverted === null ? '' : `　·　逆运算回到 0x${hex32(state.inverted)}`}
        </p>
      </div>
    </LabShell>
  )
}
