import { describeM2, M2_META, m2Finished, m2ItemCf } from '../../chapters/rec/m2-item-cf'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { ListInput } from '../lang/shared'
import { IntForm } from '../net/shared'
import { FloatForm, RatingTable } from './shared'

export function M2Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m2ItemCf, 'rec-m2', describeM2)
  const state = level.state
  const done = m2Finished(state)

  return (
    <LabShell meta={M2_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            评分矩阵 · 预测 u{state.user} → i{state.item}
          </span>
          <h3>
            {done
              ? '预测完成——item-item 版的加权平均'
              : state.neighbors === null
                ? '第一步：写两个邻居物品编号（列点积从高到低）'
                : state.num === null
                  ? '第二步：写加权的分子与分母'
                  : '第三步：写预测评分（小数）'}
          </h3>
        </div>

        <RatingTable ratings={state.ratings} highlightRow={state.user} highlightCol={state.item} />

        <p className="hint">
          这次看列不看行：相似度 = 两列评分的点积。邻居只在 u{state.user}{' '}
          评过的物品里挑；列点积并列时编号小的先。分子 = Σ sim·rating（rating 是 u{state.user}{' '}
          给邻居物品的评分），分母 = Σ sim。
        </p>

        {state.neighbors === null && !done ? (
          <ListInput
            label="邻居物品编号（按列点积从高到低，共 2 个）"
            placeholder="例如 0 2"
            button="提交邻居"
            onSubmit={(values) => level.run({ kind: 'neighbors', values })}
            autoFocus
          />
        ) : null}

        {state.neighbors !== null && state.num === null && !done ? (
          <IntForm
            fields={[
              { key: 'num', label: '分子 Σ sim·rating' },
              { key: 'den', label: '分母 Σ sim' },
            ]}
            button="写入分子分母"
            onSubmit={(values) =>
              level.run({ kind: 'ratio', num: values.num ?? 0, den: values.den ?? 0 })
            }
          />
        ) : null}

        {state.num !== null && !done ? (
          <FloatForm
            fields={[{ key: 'value', label: '预测评分 = 分子 ÷ 分母' }]}
            button="提交预测"
            onSubmit={(values) => level.run({ kind: 'predict', value: values.value ?? 0 })}
          />
        ) : null}

        {done ? (
          <p className="hint">预测评分 = {(state.predict as number).toFixed(2)}。收工。</p>
        ) : null}
      </div>
    </LabShell>
  )
}
