import { type C3State, c3Feedforward } from '../../chapters/lab/c3'
import type { LabMeta, LabView } from '../../chapters/lab/common'
import { hex32 } from '../../domains/chacha'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { Hex32Input, WordGrid } from './widgets'

export const C3_META: LabMeta = {
  id: 'c3',
  code: 'C3',
  title: '加回原状',
  role: 'feedforward 加法器 / 可逆性实验员',
  intro: '逐字把 20 轮后的状态加回初始状态，再用 ARX 逆运算做两次真实倒推实验。',
  minutes: 10,
}

export function describeC3(state: C3State): LabView {
  return c3Feedforward.view(state) as LabView
}

export function C3Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(c3Feedforward, 'chacha-3', describeC3)
  const state = level.state
  const slot = Math.min(state.cursor, 15)
  const inverseMatches =
    state.inverseOfRounds?.every((value, index) => value === state.initial[index]) ?? null
  const naiveMatches =
    state.naiveInverse?.every((value, index) => value === state.initial[index]) ?? null

  return (
    <LabShell meta={C3_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">加回 {state.cursor} / 16</span>
          <h3>
            {state.cursor < 16
              ? `c${slot} ← afterRounds[${slot}] + initial[${slot}]`
              : state.inverseOfRounds === null
                ? '授权机器代做：无 feedforward 的 20 轮倒推'
                : '授权机器代做：带 feedforward 的 20 轮倒推'}
          </h3>
        </div>

        {state.cursor < 16 ? (
          <>
            <p className="lab-mono">
              0x{hex32(state.afterRounds[slot] as number)} + 0x
              {hex32(state.initial[slot] as number)}（模 2³²）
            </p>
            <Hex32Input
              key={`ff-${slot}`}
              label="加回后的 32 位字"
              onSubmit={(value) => level.run({ kind: 'addBack', value })}
              autoFocus
            />
            <div className="op-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => level.run({ kind: 'trustRest' })}
              >
                信任剩余 {16 - state.cursor} 字（机器代做）
              </button>
            </div>
          </>
        ) : (
          <div className="op-row">
            {state.inverseOfRounds === null ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => level.run({ kind: 'invertRounds' })}
              >
                倒推 afterRounds（10 个逆双轮，机器规模，记 1 次代做）
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={state.finished}
                onClick={() => level.run({ kind: 'invertBlock' })}
              >
                倒推 block（10 个逆双轮，机器规模，记 1 次代做）
              </button>
            )}
          </div>
        )}

        <WordGrid
          words={state.block}
          filled={state.done}
          active={state.cursor < 16 ? [slot] : []}
        />

        <div className="lab-subhead">两次倒推实验的真实结果</div>
        <p className="lab-mono">
          无 feedforward：
          {inverseMatches === null
            ? '未运行'
            : inverseMatches
              ? '精确回到 initial'
              : '不等于 initial'}
          {'　·　'}带 feedforward：
          {naiveMatches === null ? '未运行' : naiveMatches ? '等于 initial' : '不等于 initial'}
        </p>
      </div>
    </LabShell>
  )
}
