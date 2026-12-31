import { describeM6, M6_LOG2_TABLE, M6_META, m6Finished, m6Ndcg } from '../../chapters/rec/m6-ndcg'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { FloatListField } from '../signal/widgets'
import { FloatForm } from './shared'

export function M6Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m6Ndcg, 'rec-m6', describeM6)
  const state = level.state
  const done = m6Finished(state)
  const rankedRel = state.ranking.map((item) => state.rel[item] as number)

  return (
    <LabShell meta={M6_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            相关度（物品 0..4）＝ <code>{state.rel.join(' ')}</code> · 模型排名＝{' '}
            <code>{state.ranking.join(' ')}</code>
          </span>
          <h3>
            {done
              ? `NDCG = ${(state.ndcg as number).toFixed(2)}`
              : state.gains === null
                ? '第一步：按位置写五个 gain'
                : state.dcg === null
                  ? '第二步：DCG = 五个 gain 之和'
                  : state.idcg === null
                    ? '第三步：相关度降序重排，算 IDCG'
                    : '第四步：NDCG = DCG ÷ IDCG'}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>位置 k</th>
              <th>展示物品</th>
              <th>相关度</th>
              <th>log2(k+1)（ROM 表）</th>
            </tr>
          </thead>
          <tbody>
            {M6_LOG2_TABLE.map((row, k) => (
              <tr key={`lg-${row.position}`}>
                <td>{k + 1}</td>
                <td>i{state.ranking[k]}</td>
                <td>{rankedRel[k]}</td>
                <td>{row.log2}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="hint">
          gain(k) = 该位置相关度 ÷ log2(k+1)。位置越靠后折得越狠——排第 5 位的相关度 3 只值排第 1
          位的零头。IDCG 把同一批相关度降序重排再算，是这批东西的天花板。
        </p>

        {state.gains === null && !done ? (
          <FloatListField
            label="五个 gain，按位置 1..5 顺序（空格分隔，除到三位内）"
            placeholder="例如 3 1.26 1.5 0.86 0.78"
            button="提交 gains"
            onSubmit={(values) => level.run({ kind: 'gains', values })}
          />
        ) : null}

        {state.gains !== null && state.dcg === null && !done ? (
          <FloatForm
            fields={[{ key: 'value', label: 'DCG = 五个 gain 之和' }]}
            button="提交 DCG"
            onSubmit={(values) => level.run({ kind: 'dcg', value: values.value ?? 0 })}
          />
        ) : null}

        {state.dcg !== null && state.idcg === null && !done ? (
          <FloatForm
            fields={[{ key: 'value', label: 'IDCG（相关度降序重排后的和）' }]}
            button="提交 IDCG"
            onSubmit={(values) => level.run({ kind: 'idcg', value: values.value ?? 0 })}
          />
        ) : null}

        {state.idcg !== null && !done ? (
          <FloatForm
            fields={[{ key: 'value', label: 'NDCG = DCG ÷ IDCG' }]}
            button="提交 NDCG"
            onSubmit={(values) => level.run({ kind: 'ndcg', value: values.value ?? 0 })}
          />
        ) : null}

        {done ? (
          <p className="hint">
            DCG={state.dcg?.toFixed(2)} · IDCG={state.idcg?.toFixed(2)} → NDCG=
            {(state.ndcg as number).toFixed(2)}。1 表示完美排名，越低说明好东西被压到了后面。
          </p>
        ) : null}
      </div>
    </LabShell>
  )
}
