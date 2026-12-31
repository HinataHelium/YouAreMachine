import type { R1State } from '../../chapters/ai/r1-qlearn'
import { R1_KEYS, R1_META, r1Qlearn } from '../../chapters/ai/r1-qlearn'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  t1: '经验 1 的 TD 目标 = r + 0.5·maxQ(s′)。终局状态 maxQ = 0',
  q1: '经验 1 的新 Q = Q + 0.5·(目标 − Q)',
  t2: '经验 2 的 TD 目标 = r + 0.5·maxQ(s′)。s′ 查当前 Q 表',
  q2: '经验 2 的新 Q = Q + 0.5·(目标 − Q)',
  t3: '经验 3 的 TD 目标 = r + 0.5·maxQ(s′)。表已含前两条更新',
  q3: '经验 3 的新 Q = Q + 0.5·(目标 − Q)',
}

function header(state: R1State) {
  return (
    <>
      <table className="sig-table">
        <thead>
          <tr>
            <th>状态</th>
            <th>Q(·, a0)</th>
            <th>Q(·, a1)</th>
          </tr>
        </thead>
        <tbody>
          {state.qInit.map((row, s) => (
            <tr key={`q-${row.join('-')}`}>
              <td>s{s}</td>
              <td>{row[0]}</td>
              <td>{row[1]}</td>
            </tr>
          ))}
          <tr>
            <td>s3（终局）</td>
            <td>—</td>
            <td>—</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        经验序列：
        {state.episodes
          .map(
            (ep) => `(s${ep.s}, a${ep.a}, r=${ep.r}, s′=${ep.sNext === 3 ? '终' : `s${ep.sNext}`})`,
          )
          .join('　')}
        　　α = γ = 0.5
      </p>
    </>
  )
}

export function R1Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={R1_META}
      machine={r1Qlearn}
      seed="ai-r1"
      keys={R1_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
