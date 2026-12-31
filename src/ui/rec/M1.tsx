import { describeM1, M1_META, m1Finished, m1UserCf } from '../../chapters/rec/m1-user-cf'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { ListInput } from '../lang/shared'
import { IntForm } from '../net/shared'
import { FloatForm, RatingTable } from './shared'

export function M1Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m1UserCf, 'rec-m1', describeM1)
  const state = level.state
  const done = m1Finished(state)

  return (
    <LabShell meta={M1_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            评分矩阵 · 预测 u{state.user} → i{state.item}
          </span>
          <h3>
            {done
              ? '预测完成——分子 ÷ 分母就是加权平均'
              : state.neighbors === null
                ? '第一步：写两个邻居用户编号（相似度从高到低）'
                : state.num === null
                  ? '第二步：写加权的分子与分母'
                  : '第三步：写预测评分（小数）'}
          </h3>
        </div>

        <RatingTable ratings={state.ratings} highlightRow={state.user} highlightCol={state.item} />

        <p className="hint">
          相似度 = 两行评分的点积（0 = 没评过）。只考虑评过 i{state.item}{' '}
          的用户；点积并列时编号小的先。分子 = Σ sim·rating，分母 = Σ sim。
        </p>

        {state.neighbors === null && !done ? (
          <ListInput
            label="邻居用户编号（按相似度从高到低，共 2 个）"
            placeholder="例如 1 3"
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
