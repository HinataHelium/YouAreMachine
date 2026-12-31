import type { T1State } from '../../chapters/ai/t1-attention'
import { T1_KEYS, T1_META, t1Attention } from '../../chapters/ai/t1-attention'
import { indexed } from '../rec/shared'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  s0: '原始分数 s0 = q·k0（整数点积）',
  s1: '原始分数 s1 = q·k1（整数点积）',
  x0: '缩放分数 x0 = s0 ÷ 2',
  x1: '缩放分数 x1 = s1 ÷ 2',
  w0: '权重 w0 = e^{x0}/(e^{x0}+e^{x1})，exp 查表',
  w1: '权重 w1 = 1 − w0',
  y0: '输出 y0 = w0·v0[0] + w1·v1[0]',
  y1: '输出 y1 = w0·v0[1] + w1·v1[1]',
}

function header(state: T1State) {
  return (
    <>
      <div className="sig-chip-row">
        {indexed(state.q).map((entry) => (
          <span key={`q-${entry.key}`} className="sig-chip">
            q[{entry.at}] = {entry.value}
          </span>
        ))}
      </div>
      <table className="sig-table">
        <thead>
          <tr>
            <th>token</th>
            <th>k</th>
            <th>v</th>
          </tr>
        </thead>
        <tbody>
          {indexed(state.keys).map((entry) => (
            <tr key={`tok-${entry.key}`}>
              <td>token {entry.at}</td>
              <td>
                <code>{entry.value.join(' ')}</code>
              </td>
              <td>
                <code>{(state.values[entry.at] as readonly number[]).join(' ')}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        exp ROM 表：e^0=1　e^1=2.718　e^2=7.389　e^3=20.086　e^4=54.598。缩放分数已保证落在 0–4。
      </p>
    </>
  )
}

export function T1Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={T1_META}
      machine={t1Attention}
      seed="ai-t1"
      keys={T1_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
