import {
  describeM3,
  M3_KEYS,
  M3_META,
  type M3Key,
  m3Finished,
  m3Mf,
} from '../../chapters/rec/m3-mf'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'

const PROMPTS: Record<M3Key, string> = {
  dot: '点积 p·q：逐位相乘再求和',
  pred: '预测 = μ + b_u + b_i + 点积（偏置带符号）',
  err: '误差 = 真实评分 − 预测（可为负）',
}

export function M3Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m3Mf, 'rec-m3', describeM3)
  const state = level.state
  const nextKey = m3Finished(state) ? null : (M3_KEYS[state.values.length] as M3Key)

  return (
    <LabShell meta={M3_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            p = <code>{state.p.join(' ')}</code> · q = <code>{state.q.join(' ')}</code> · μ=
            {state.mu} · b_u={state.bu} · b_i={state.bi} · 真实评分 r={state.rating}
          </span>
          <h3>{nextKey === null ? '点积 → 预测 → 误差，一条链走完' : PROMPTS[nextKey]}</h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>环节</th>
              <th>值（你写的）</th>
            </tr>
          </thead>
          <tbody>
            {M3_KEYS.map((key, at) => (
              <tr key={`m3-${key}`}>
                <td>{PROMPTS[key].split('：')[0]}</td>
                <td>{at < state.values.length ? (state.values[at] as number) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="hint">
          隐因子没有魔法：预测就是 μ + b_u + b_i + p·q。误差 = r −
          pred，评分比预测差它就是负的——训练时梯度就吃这个数。
        </p>

        {nextKey !== null ? (
          <IntForm
            fields={[{ key: 'value', label: PROMPTS[nextKey] }]}
            button="写入数值"
            onSubmit={(values) =>
              level.run({ kind: 'value', key: nextKey, value: values.value ?? 0 })
            }
          />
        ) : null}
      </div>
    </LabShell>
  )
}
