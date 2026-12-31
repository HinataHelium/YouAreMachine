import { describeM5, M5_META, M5_SIGMOID_TABLE, m5Bpr, m5Finished } from '../../chapters/rec/m5-bpr'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { FloatListField } from '../signal/widgets'
import { FloatForm } from './shared'

export function M5Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m5Bpr, 'rec-m5', describeM5)
  const state = level.state
  const done = m5Finished(state)

  return (
    <LabShell meta={M5_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            p = <code>{state.p.join(' ')}</code> · q_i = <code>{state.qi.join(' ')}</code> · q_j ={' '}
            <code>{state.qj.join(' ')}</code> · η=0.1
          </span>
          <h3>
            {done
              ? '一步 BPR 走完——正样本被推得更前'
              : state.x === null
                ? '第一步：算得分差 x = p·(q_i − q_j)'
                : state.w === null
                  ? '第二步：查 σ 表写 w'
                  : '第三步：写六个新分量'}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>x</th>
              <th>σ(x)（ROM 表）</th>
            </tr>
          </thead>
          <tbody>
            {M5_SIGMOID_TABLE.map((row) => (
              <tr key={`sig-${row.x}`}>
                <td>{row.x}</td>
                <td>{row.w.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <table className="sig-table">
          <thead>
            <tr>
              <th>环节</th>
              <th>值（你写的）</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>x</td>
              <td>{state.x === null ? '—' : state.x}</td>
            </tr>
            <tr>
              <td>w</td>
              <td>{state.w === null ? '—' : state.w.toFixed(2)}</td>
            </tr>
            <tr>
              <td>新分量（p′0 p′1 q_i′0 q_i′1 q_j′0 q_j′1）</td>
              <td>
                {state.updated === null ? '—' : state.updated.map((v) => v.toFixed(2)).join('  ')}
              </td>
            </tr>
          </tbody>
        </table>

        <p className="hint">
          g = η·(1−w)。p′ += g·(q_i−q_j)（用户往正物品方向挪）；q_i′ += g·p（正物品往用户靠）；q_j′
          −= g·p（负物品被推开）。方向别弄反。
        </p>

        {state.x === null && !done ? (
          <IntForm
            fields={[{ key: 'value', label: '得分差 x = p·(q_i − q_j)' }]}
            button="提交 x"
            onSubmit={(values) => level.run({ kind: 'x', value: values.value ?? 0 })}
          />
        ) : null}

        {state.x !== null && state.w === null && !done ? (
          <FloatForm
            fields={[{ key: 'value', label: 'w = σ(x)（查表，两位小数）' }]}
            button="提交 w"
            onSubmit={(values) => level.run({ kind: 'w', value: values.value ?? 0 })}
          />
        ) : null}

        {state.w !== null && !done ? (
          <FloatListField
            label="六个新分量，按 p′0 p′1 q_i′0 q_i′1 q_j′0 q_j′1 顺序（空格分隔）"
            placeholder="例如 1.15 0.9 2.1 1.05 0.9 2.0"
            button="提交更新"
            onSubmit={(values) => level.run({ kind: 'update', values })}
          />
        ) : null}

        {done ? <p className="hint">x 被推大了——正样本排名更靠前。</p> : null}
      </div>
    </LabShell>
  )
}
