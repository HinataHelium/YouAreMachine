import { type C0State, c0Assemble, c0ExpectedStream } from '../../chapters/lab/c0'
import type { LabMeta, LabView } from '../../chapters/lab/common'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { ByteRibbon, Hex32Input, WordGrid } from './widgets'

export const C0_META: LabMeta = {
  id: 'c0',
  code: 'C0',
  title: '装配状态',
  role: '32-bit 字装配台',
  intro: '把 64 字节输入按小端装成 16 个 32-bit 字，逐字落进 4×4 状态矩阵。',
  minutes: 8,
}

export function describeC0(state: C0State): LabView {
  return c0Assemble.view(state) as LabView
}

export function C0Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(c0Assemble, 'chacha-0', describeC0)
  const state = level.state
  const cursor = state.cursor
  const active = cursor < 16 ? (state.bytesOf[cursor] ?? []) : []

  return (
    <LabShell meta={C0_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">槽位 c{cursor} / c15</span>
          <h3>{cursor < 16 ? `装入第 ${cursor + 1} 个 32-bit 字` : '16 个字已全部装入'}</h3>
        </div>
        {cursor < 16 ? (
          <>
            <ByteRibbon bytes={active} label="来源字节" />
            <Hex32Input
              key={`pack-${cursor}`}
              label="小端拼出的 32-bit 字"
              onSubmit={(value) => level.run({ kind: 'pack', value })}
              autoFocus
            />
          </>
        ) : (
          <p className="hint">
            状态矩阵已装配完毕。系统逐字校验通过，下面 64 字节是这份初始状态的密钥流。
          </p>
        )}
        <WordGrid words={state.words} filled={state.done} active={cursor < 16 ? [cursor] : []} />
        {cursor < 16 ? (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => level.run({ kind: 'trustRest' })}
            >
              信任剩余 {16 - cursor} 字（机器代做）
            </button>
          </div>
        ) : null}
      </div>
      {state.finished ? (
        <div className="side-block">
          <h3>输出的 64 字节密钥流</h3>
          <p className="lab-hex-stream">
            {c0ExpectedStream(state)
              .map((byte) => byte.toString(16).padStart(2, '0'))
              .join(' ')}
          </p>
        </div>
      ) : null}
    </LabShell>
  )
}
