import {
  describeM7,
  M7_KEYS,
  M7_META,
  type M7Key,
  m7Bias,
  m7Finished,
} from '../../chapters/rec/m7-bias'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { NumberListField } from '../signal/widgets'
import { FloatForm } from './shared'

const PROMPTS: Record<M7Key, string> = {
  mean: '全库平均分（只算已评条目）',
  'ips-num': 'IPS 分子 = Σ click × (1/p)',
  'ips-den': 'IPS 分母 = Σ (1/p)',
  'ips-value': 'IPS 校正 CTR = 分子 ÷ 分母',
}

export function M7Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(m7Bias, 'rec-m7', describeM7)
  const state = level.state
  const done = m7Finished(state)
  const total = state.counts.reduce((s, c) => s + c, 0)
  const nextKey =
    state.stats.length < M7_KEYS.length ? (M7_KEYS[state.stats.length] as M7Key) : null

  return (
    <LabShell meta={M7_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            曝光事件（click, p）＝{' '}
            <code>{state.events.map((e) => `(${e.click}, ${e.propensity})`).join(' ')}</code> ·
            播放量＝ <code>{state.counts.join(' ')}</code> · 分配曝光＝ {state.shows}
          </span>
          <h3>
            {done
              ? '三笔账全清——冷启动、位置偏差、反馈循环'
              : nextKey !== null
                ? PROMPTS[nextKey]
                : '最后一笔：反馈循环后的播放量'}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>评分矩阵（0 = 没评过）</th>
            </tr>
          </thead>
          <tbody>
            {state.matrix.map((row) => (
              <tr key={`m7row-${row.join('-')}`}>
                <td>{row.map((v) => (v === 0 ? '·' : v)).join('  ')}</td>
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
            {M7_KEYS.map((key, at) => (
              <tr key={`m7-${key}`}>
                <td>{PROMPTS[key].split('（')[0]}</td>
                <td>{at < state.stats.length ? (state.stats[at] as number) : '—'}</td>
              </tr>
            ))}
            <tr>
              <td>放大后的播放量</td>
              <td>{state.nextCounts === null ? '—' : state.nextCounts.join('  ')}</td>
            </tr>
          </tbody>
        </table>

        <p className="hint">
          冷启动没有历史，全库平均分先顶上。位置偏差：位置越靠后越少被随机曝光（p 越小），click
          要除以 p 补回来。反馈循环：曝光按播放量占比分配——增量 = {state.shows} × count ÷ {total}
          ，这个数是整数。
        </p>

        {nextKey !== null && !done ? (
          nextKey === 'mean' || nextKey === 'ips-value' ? (
            <FloatForm
              fields={[{ key: 'value', label: PROMPTS[nextKey] }]}
              button="写入数值"
              onSubmit={(values) =>
                level.run({ kind: 'stat', key: nextKey, value: values.value ?? 0 })
              }
            />
          ) : (
            <IntForm
              fields={[{ key: 'value', label: PROMPTS[nextKey] }]}
              button="写入数值"
              onSubmit={(values) =>
                level.run({ kind: 'stat', key: nextKey, value: values.value ?? 0 })
              }
            />
          )
        ) : null}

        {nextKey === null && !done ? (
          <NumberListField
            label={`反馈循环后的播放量（增量 = ${state.shows} × count ÷ ${total}，空格分隔）`}
            placeholder="例如 4 2 2"
            button="提交播放量"
            onSubmit={(values) => level.run({ kind: 'feedback', values })}
          />
        ) : null}

        {done ? (
          <p className="hint">
            热门从 {state.counts.join(', ')} 变成 {state.nextCounts?.join(', ')}——
            占比更高的拿走了更多曝光。没人踩刹车，这就是为什么线上要混入探索流量。
          </p>
        ) : null}
      </div>
    </LabShell>
  )
}
