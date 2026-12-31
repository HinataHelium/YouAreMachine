import { useState } from 'react'
import { describeT0, T0_META, t0Finished, t0Score } from '../../chapters/ai/t0-score'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { indexed } from '../rec/shared'

const PROMPTS = ['q·k0：逐位相乘再求和', 'q·k1：逐位相乘再求和', 'q·k2：逐位相乘再求和']

export function T0Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(t0Score, 'ai-t0', describeT0)
  const state = level.state
  const [order, setOrder] = useState('')
  const scoresDone = state.scores.length >= 3
  const finished = t0Finished(state)

  return (
    <LabShell meta={T0_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            q = <code>{state.q.join(' ')}</code> · 三个 key 各 3 维
          </span>
          <h3>
            {finished
              ? '打分与排序完成'
              : scoresDone
                ? '按分数从高到低写 key 编号（如 2 0 1）'
                : PROMPTS[state.scores.length]}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>key</th>
              <th>向量</th>
              <th>点积（你写的）</th>
            </tr>
          </thead>
          <tbody>
            {indexed(state.keys).map((entry) => (
              <tr key={`k-${entry.key}`}>
                <td>k{entry.at}</td>
                <td>
                  <code>{entry.value.join(' ')}</code>
                </td>
                <td>{entry.at < state.scores.length ? (state.scores[entry.at] as number) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {scoresDone ? (
          <p className="hint">分数齐了。排序按从高到低；平手时编号小的在前。</p>
        ) : (
          <p className="hint">注意力的一切从点积开始：分数高的 key 会被多看一眼。</p>
        )}

        {!finished && !scoresDone ? (
          <IntForm
            fields={[{ key: 'value', label: PROMPTS[state.scores.length] }]}
            button="写入分数"
            onSubmit={(values) => level.run({ kind: 'score', value: values.value ?? 0 })}
          />
        ) : null}

        {!finished && scoresDone ? (
          <form
            className="lab-hex-form"
            onSubmit={(event) => {
              event.preventDefault()
              const parts = order
                .trim()
                .split(/\s+/)
                .map((p) => Number.parseInt(p, 10))
              if (parts.length !== 3 || parts.some((p) => !Number.isInteger(p))) return
              if (level.run({ kind: 'rank', order: parts })) setOrder('')
            }}
          >
            <label className="hex-field">
              <span>key 顺序（从高到低，空格分隔）</span>
              <input
                className="hex-input hex-input-wide"
                value={order}
                placeholder="0 1 2"
                spellCheck={false}
                onChange={(event) => setOrder(event.target.value.replace(/[^0-9 ]/g, ''))}
              />
            </label>
            <button type="submit" className="btn btn-primary">
              提交排序
            </button>
          </form>
        ) : null}
      </div>
    </LabShell>
  )
}
