import {
  describeM0,
  M0_KEYS,
  M0_META,
  m0Finished,
  m0Similarity,
} from '../../chapters/rec/m0-similarity'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { indexed } from './shared'

const PROMPTS: Record<string, string> = {
  dot: '点积：逐位相乘再求和（0 乘任何数都是 0）',
  normA: '向量 A 的范数平方：每个分量的平方加起来',
  normB: '向量 B 的范数平方：每个分量的平方加起来',
  inter: '交集：两个向量在同一位置都 > 0 的个数',
  union: '并集：至少一个向量在该位置 > 0 的个数',
}

export function M0Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m0Similarity, 'rec-m0', describeM0)
  const state = level.state
  const nextKey = m0Finished(state) ? null : (M0_KEYS[state.stats.length] as string)

  return (
    <LabShell meta={M0_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            向量 A <code>{state.vecA.join(' ')}</code> · 向量 B <code>{state.vecB.join(' ')}</code>
          </span>
          <h3>{nextKey === null ? '五个部件齐了——余弦与 Jaccard 已确定' : PROMPTS[nextKey]}</h3>
        </div>

        <div className="sig-chip-row">
          {indexed(state.vecA).map((entry) => (
            <span key={`a-${entry.key}`} className="sig-chip">
              A[{entry.at}] = {entry.value}
            </span>
          ))}
          {indexed(state.vecB).map((entry) => (
            <span key={`b-${entry.key}`} className="sig-chip">
              B[{entry.at}] = {entry.value}
            </span>
          ))}
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>部件</th>
              <th>值（你写的）</th>
            </tr>
          </thead>
          <tbody>
            {M0_KEYS.map((key, at) => (
              <tr key={`stat-${key}`}>
                <td>{key}</td>
                <td>{at < state.stats.length ? (state.stats[at] as number) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="hint">
          这五个数完全确定余弦相似度（点积 ÷ 两范数开根）与 Jaccard（交 ÷
          并）。不开根号——但每个部件都要对。
        </p>

        {nextKey !== null ? (
          <IntForm
            fields={[{ key: 'value', label: PROMPTS[nextKey] }]}
            button="写入部件"
            onSubmit={(values) => level.run({ kind: 'stat', value: values.value ?? 0 })}
          />
        ) : null}
      </div>
    </LabShell>
  )
}
