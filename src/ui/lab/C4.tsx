import { useState } from 'react'
import { C4_LOOKUPS, type C4State, c4Audit } from '../../chapters/lab/c4'
import type { LabMeta, LabView } from '../../chapters/lab/common'
import { hex32 } from '../../domains/chacha'
import { SboxTable } from '../SboxTable'
import { HexInput } from '../shared'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'

export const C4_META: LabMeta = {
  id: 'c4',
  code: 'C4',
  title: 'ARX vs S-box',
  role: '缓存时序审计员',
  intro: '把 16 个下标逐个送进 S-box，算出每次落在哪条 64 字节缓存行；再让同样的数据走 ARX 路径。',
  minutes: 10,
}

export function describeC4(state: C4State): LabView {
  return c4Audit.view(state) as LabView
}

const LINES = [0, 1, 2, 3] as const

export function C4Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(c4Audit, 'c4-audit', describeC4)
  const state = level.state
  const current = state.cursor < C4_LOOKUPS ? state.indices[state.cursor] : undefined
  const maxHeat = Math.max(1, ...state.heat)
  const [lineText, setLineText] = useState('')
  const [valueText, setValueText] = useState('')

  function submitLine() {
    if (lineText.length !== 1 || valueText.length !== 2) return
    const line = Number.parseInt(lineText, 16)
    const value = Number.parseInt(valueText, 16)
    if (level.run({ kind: 'lookup', line, value })) {
      setLineText('')
      setValueText('')
    }
  }

  return (
    <LabShell meta={C4_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            查表 {state.cursor} / {C4_LOOKUPS}
          </span>
          <h3>
            {current !== undefined
              ? `S-box[0x${current.toString(16).padStart(2, '0')}] 落在哪条缓存行？`
              : '让同样的数据走 ARX 路径'}
          </h3>
        </div>

        {current !== undefined ? (
          <div className="op-row">
            <HexInput
              key={`line-${state.cursor}`}
              value={lineText}
              onChange={setLineText}
              autoFocus
              label="缓存行号（十六进制 0–3）"
            />
            <HexInput
              value={valueText}
              onChange={setValueText}
              onEnter={submitLine}
              label="读出的字节（S-box 值）"
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={submitLine}
              disabled={lineText.length !== 1 || valueText.length !== 2}
            >
              查表并记这一行
            </button>
          </div>
        ) : (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={state.finished}
              onClick={() => level.run({ kind: 'runArx' })}
            >
              授权机器在 ARX 路径上执行 16 次运算（记 1 次代做）
            </button>
          </div>
        )}

        <p className="hint">
          每次查表做两件事：由 index &gt;&gt; 6 算出缓存行，再在下面的 S-box 表里读出 S[index]。
        </p>
        <SboxTable />

        <div className="lab-subhead">S-box 四条缓存行热图（256 字节 = 4 × 64 字节）</div>
        <div className="lab-cache-grid">
          {LINES.map((line) => (
            <div key={`cache-${line}`} className="lab-cache-line">
              <span>行 {line}</span>
              <div className="lab-cache-bar">
                <div
                  className="lab-cache-fill"
                  style={{ width: `${(state.heat[line] / maxHeat) * 100}%` }}
                />
              </div>
              <b>{state.heat[line]} 次</b>
            </div>
          ))}
        </div>

        <div className="lab-subhead">ARX 路径缓存访问</div>
        <p className="lab-mono">
          {state.arxOutput
            ? `缓存行热度 ${state.arxHeat.join(' / ')}　·　输出样例 0x${hex32(state.arxOutput[0] as number)} 0x${hex32(state.arxOutput[1] as number)} …`
            : '待执行'}
        </p>

        <div className="lab-subhead">查表轨迹</div>
        <div className="lab-word-list">
          {state.trace.map((row) => (
            <span key={`trace-${row.step}`} className="lab-chip">
              0x{row.index.toString(16).padStart(2, '0')} → 行{row.line} →{' '}
              {row.value.toString(16).padStart(2, '0')}
            </span>
          ))}
        </div>
      </div>
    </LabShell>
  )
}
