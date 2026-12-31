import type { T3State } from '../../chapters/ai/t3-forward'
import { T3_KEYS, T3_META, t3Forward } from '../../chapters/ai/t3-forward'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  mu: '均值 μ = (x0 + x1) / 2',
  var: '方差 σ² = ((x0−μ)² + (x1−μ)²) / 2',
  xh0: 'x̂0 = (x0 − μ) / σ（种子保证 σ 是整数）',
  xh1: 'x̂1 = (x1 − μ) / σ',
  l0: 'LN 输出 l0 = γ0·x̂0 + β0',
  l1: 'LN 输出 l1 = γ1·x̂1 + β1',
  r0: '残差 r0 = l0 + v0（单 token 注意力输出就是 v）',
  r1: '残差 r1 = l1 + v1',
  h0: '隐层 h0 = ReLU(w1 第 0 行 · 残差)',
  h1: '隐层 h1 = ReLU(w1 第 1 行 · 残差)',
  o0: '输出 o0 = w2 第 0 行 · 隐层',
  o1: '输出 o1 = w2 第 1 行 · 隐层',
}

function header(state: T3State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">x = [{state.x.join(', ')}]</span>
        <span className="sig-chip">γ = [{state.gamma.join(', ')}]</span>
        <span className="sig-chip">β = [{state.beta.join(', ')}]</span>
        <span className="sig-chip">v = [{state.v.join(', ')}]</span>
      </div>
      <table className="sig-table">
        <thead>
          <tr>
            <th>矩阵</th>
            <th>行 0</th>
            <th>行 1</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>w1（FFN 第一层）</td>
            {(state.w1 as readonly (readonly number[])[]).map((row) => (
              <td key={`w1-${row.join('-')}`}>
                <code>[{row.join(', ')}]</code>
              </td>
            ))}
          </tr>
          <tr>
            <td>w2（FFN 第二层）</td>
            {(state.w2 as readonly (readonly number[])[]).map((row) => (
              <td key={`w2-${row.join('-')}`}>
                <code>[{row.join(', ')}]</code>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="hint">单 token 注意力权重恒为 1，输出就是 v。本关全程整数。</p>
    </>
  )
}

export function T3Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={T3_META}
      machine={t3Forward}
      seed="ai-t3"
      keys={T3_KEYS}
      prompts={PROMPTS}
      integer
      onExit={onExit}
      header={header}
    />
  )
}
