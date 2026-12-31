import type { B1State } from '../../chapters/ai/b1-mlp'
import { B1_KEYS, B1_META, b1Mlp } from '../../chapters/ai/b1-mlp'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  zh: 'z_h = w·x（整数点积）',
  ah: 'a_h = ReLU(z_h)：正数原样，负数归 0',
  zy: 'z_y = v·a_h（整数）',
  y: 'y = σ(z_y)，查 σ ROM 表',
  L: 'L = ½(y − t)²',
  dout: 'δ_out = (y − t)·y·(1−y)',
  dv: 'dv = δ_out·a_h',
  dh: 'δ_h = δ_out·v·[z_h > 0]；z_h ≤ 0 时为 0',
  dw1: 'dw1 = δ_h·x0',
  dw2: 'dw2 = δ_h·x1',
}

const SIG_TABLE =
  'σ(−3)=0.047　σ(−2)=0.119　σ(−1)=0.269　σ(0)=0.5　σ(1)=0.731　σ(2)=0.881　σ(3)=0.953　σ(4)=0.982'

function header(state: B1State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">x = [{state.x.join(', ')}]</span>
        <span className="sig-chip">w = [{state.w1.join(', ')}]</span>
        <span className="sig-chip">v = {state.v}</span>
        <span className="sig-chip">t = {state.target}</span>
      </div>
      <p className="hint">σ ROM 表：{SIG_TABLE}。链路：x → ReLU 隐层 → σ 输出。</p>
    </>
  )
}

export function B1Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={B1_META}
      machine={b1Mlp}
      seed="ai-b1"
      keys={B1_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
