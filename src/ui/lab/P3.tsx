import type { LabMeta, LabView } from '../../chapters/lab/common'
import { type P3State, p3Mt, REAL_MT_N, TOY_MT_N } from '../../chapters/lab/p3'
import { hex32, temperSteps } from '../../domains/prng'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { BitLane, Hex32Input, RegisterFile } from './widgets'

export const P3_META: LabMeta = {
  id: 'p3',
  code: 'P3',
  title: 'MT19937',
  role: 'tempering + 状态恢复工作台',
  intro: '先逐条执行 4 步 tempering，再对 8 个输出逐字逆 tempering，恢复玩具 MT 的状态字。',
  minutes: 16,
}

export function describeP3(state: P3State): LabView {
  return p3Mt.view(state) as LabView
}

const OBSERVED_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7] as const

export function P3Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(p3Mt, 'prng-3', describeP3)
  const state = level.state
  const step = state.temperStep < 4 ? temperSteps(state.word)[state.temperStep] : undefined
  const currentOutput =
    state.temperStep >= 4 && state.recoverCursor < TOY_MT_N
      ? state.observed[state.recoverCursor]
      : undefined

  return (
    <LabShell meta={P3_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            {state.temperStep < 4
              ? `tempering ${state.temperStep + 1} / 4`
              : `恢复 ${state.recoverCursor} / ${TOY_MT_N}`}
          </span>
          <h3>
            {step
              ? `执行 ${step.label}`
              : currentOutput !== undefined
                ? `untemper(0x${hex32(currentOutput)})`
                : '把真实 MT 剩余的 616 字交给机器'}
          </h3>
        </div>

        <RegisterFile
          regs={[
            {
              name: step ? `y${state.temperStep}` : `out${state.recoverCursor}`,
              value: step ? (step.before as number) : (currentOutput ?? 0),
            },
          ]}
          active={[step ? `y${state.temperStep}` : `out${state.recoverCursor}`]}
        />
        <div className="lab-subhead">32 条位线</div>
        <BitLane value={step ? (step.before as number) : (currentOutput ?? 0)} />

        {step ? (
          <Hex32Input
            key={`temper-${state.temperStep}`}
            label="这一步之后的 32 位值"
            onSubmit={(value) => level.run({ kind: 'temperStep', value })}
            autoFocus
          />
        ) : currentOutput !== undefined ? (
          <Hex32Input
            key={`untemper-${state.recoverCursor}`}
            label="逆 tempering 得到的状态字"
            onSubmit={(value) => level.run({ kind: 'untemper', value })}
            autoFocus
          />
        ) : (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={state.finished}
              onClick={() => level.run({ kind: 'trustRest' })}
            >
              信任剩余 {REAL_MT_N - TOY_MT_N} 字（机器代做）
            </button>
          </div>
        )}

        <div className="lab-subhead">玩具 MT（N=8）的输出 → 恢复出的状态字</div>
        <div className="lab-cache-grid">
          {OBSERVED_SLOTS.map((slot) => (
            <div key={`obs-${slot}`} className="lab-cache-line">
              <span>{slot}</span>
              <b>0x{hex32(state.observed[slot] as number)}</b>
              <b>
                {state.recovered[slot] === null
                  ? '────────'
                  : `0x${hex32(state.recovered[slot] as number)}`}
              </b>
            </div>
          ))}
        </div>
        <p className="hint">
          真实 MT19937 有 624 个字：624 个输出就能逐字逆推回整份状态，所以它不是密码学随机数。
        </p>
      </div>
    </LabShell>
  )
}
