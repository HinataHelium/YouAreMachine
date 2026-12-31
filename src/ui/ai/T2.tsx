import type { T2State } from '../../chapters/ai/t2-heads-pe'
import { T2_KEYS, T2_META, T2_WAVELENGTHS, t2HeadsPe } from '../../chapters/ai/t2-heads-pe'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  sc0: '头分数 sc0 = 头0（emb 前两维）· qh0',
  sc1: '头分数 sc1 = 头1（emb 后两维）· qh1',
  p0: 'PE(1, dim0) = sin(1/1)',
  p1: 'PE(1, dim1) = cos(1/1)',
  p2: 'PE(1, dim2) = sin(1/2) = sin(0.5)',
  p3: 'PE(1, dim3) = cos(1/2) = cos(0.5)',
  o0: 'o0 = emb[0] + PE(1, dim0)',
  o1: 'o1 = emb[1] + PE(1, dim1)',
  o2: 'o2 = emb[2] + PE(1, dim2)',
  o3: 'o3 = emb[3] + PE(1, dim3)',
}

function header(state: T2State) {
  return (
    <>
      <table className="sig-table">
        <thead>
          <tr>
            <th>头</th>
            <th>切片</th>
            <th>查询</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>头 0</td>
            <td>
              <code>
                [{state.emb[0]}, {state.emb[1]}]
              </code>
            </td>
            <td>
              <code>{(state.qh[0] as readonly number[]).join(' ')}</code>
            </td>
          </tr>
          <tr>
            <td>头 1</td>
            <td>
              <code>
                [{state.emb[2]}, {state.emb[3]}]
              </code>
            </td>
            <td>
              <code>{(state.qh[1] as readonly number[]).join(' ')}</code>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        波长 λ = [{T2_WAVELENGTHS.join(', ')}]。sin/cos ROM
        表：sin(1)=0.841　cos(1)=0.540　sin(0.5)=0.479　cos(0.5)=0.878。 PE(0) = [0, 1, 0,
        1]（已给出）。
      </p>
    </>
  )
}

export function T2Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={T2_META}
      machine={t2HeadsPe}
      seed="ai-t2"
      keys={T2_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
