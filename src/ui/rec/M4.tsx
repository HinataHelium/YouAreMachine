import { describeM4, M4_META, m4Finished, m4Sgd } from '../../chapters/rec/m4-sgd'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { FloatListField } from '../signal/widgets'

export function M4Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m4Sgd, 'rec-m4', describeM4)
  const state = level.state
  const done = m4Finished(state)

  return (
    <LabShell meta={M4_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            p = <code>{state.p.join(' ')}</code> · q = <code>{state.q.join(' ')}</code> · r=
            {state.rating} · η=0.1
          </span>
          <h3>
            {done
              ? '一步走完——误差被吃掉了一点'
              : state.error === null
                ? '第一步：算误差 e = r − p·q'
                : '第二步：写四个新分量 p′0 p′1 q′0 q′1'}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>环节</th>
              <th>值（你写的）</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>误差 e</td>
              <td>{state.error === null ? '—' : state.error}</td>
            </tr>
            <tr>
              <td>新分量（p′0 p′1 q′0 q′1）</td>
              <td>
                {state.updated === null ? '—' : state.updated.map((v) => v.toFixed(1)).join('  ')}
              </td>
            </tr>
          </tbody>
        </table>

        <p className="hint">
          更新规则：p′ = p + η·e·q，q′ = q + η·e·p。η·e
          是同一个数——先把它算出来，再分别乘对面的向量分量。正则这关关着。
        </p>

        {state.error === null && !done ? (
          <IntForm
            fields={[{ key: 'value', label: '误差 e = r − p·q' }]}
            button="提交误差"
            onSubmit={(values) => level.run({ kind: 'error', value: values.value ?? 0 })}
          />
        ) : null}

        {state.error !== null && !done ? (
          <FloatListField
            label="四个新分量，按 p′0 p′1 q′0 q′1 顺序（空格分隔）"
            placeholder="例如 2.6 1.2 3.2 1.4"
            button="提交更新"
            onSubmit={(values) => level.run({ kind: 'update', values })}
          />
        ) : null}

        {done ? <p className="hint">新参数已生效。下一次预测会更接近 r。</p> : null}
      </div>
    </LabShell>
  )
}
