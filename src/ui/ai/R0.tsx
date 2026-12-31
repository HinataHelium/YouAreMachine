import type { R0State } from '../../chapters/ai/r0-mdp'
import { R0_KEYS, R0_META, r0Mdp } from '../../chapters/ai/r0-mdp'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  G: '折扣回报 G = r0 + 0.5·r1 + 0.25·r2 + 0.125·r3',
  V: 'Bellman 备份 V = ½(r_a + 0.5·V_a′) + ½(r_b + 0.5·V_b′)',
  best: '贪心动作 = Q 值大的那个，写编号 0 或 1',
}

function header(state: R0State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">轨迹奖励：{state.rewards.join(' → ')}</span>
        <span className="sig-chip">γ = 0.5</span>
      </div>
      <table className="sig-table">
        <thead>
          <tr>
            <th>分支</th>
            <th>概率</th>
            <th>即时奖励</th>
            <th>后继价值 V′</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>a</td>
            <td>½</td>
            <td>{state.brRewards[0]}</td>
            <td>{state.nextValues[0]}</td>
          </tr>
          <tr>
            <td>b</td>
            <td>½</td>
            <td>{state.brRewards[1]}</td>
            <td>{state.nextValues[1]}</td>
          </tr>
        </tbody>
      </table>
      <div className="sig-chip-row">
        <span className="sig-chip">Q(a0) = {state.qValues[0]}</span>
        <span className="sig-chip">Q(a1) = {state.qValues[1]}</span>
      </div>
    </>
  )
}

export function R0Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={R0_META}
      machine={r0Mdp}
      seed="ai-r0"
      keys={R0_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
