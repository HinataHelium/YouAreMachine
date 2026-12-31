import type { B0State } from '../../chapters/ai/b0-neuron'
import { B0_KEYS, B0_META, b0Neuron } from '../../chapters/ai/b0-neuron'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  z: 'z = w·x + b（整数）',
  a: 'a = σ(z)，查 σ ROM 表',
  L: 'L = (a − t)²',
  delta: 'δ = 2(a−t)·a·(1−a)',
  dw1: 'dw1 = δ·x0',
  dw2: 'dw2 = δ·x1',
  db: 'db = δ（偏置的输入是 1）',
  w1p: 'w1′ = w1 − 0.1·dw1（η = 0.1）',
  w2p: 'w2′ = w2 − 0.1·dw2',
  bp: 'b′ = b − 0.1·db',
}

const SIG_TABLE =
  'σ(−3)=0.047　σ(−2)=0.119　σ(−1)=0.269　σ(0)=0.5　σ(1)=0.731　σ(2)=0.881　σ(3)=0.953　σ(4)=0.982'

function header(state: B0State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">x = [{state.x.join(', ')}]</span>
        <span className="sig-chip">w = [{state.w.join(', ')}]</span>
        <span className="sig-chip">b = {state.b}</span>
        <span className="sig-chip">t = {state.target}</span>
      </div>
      <p className="hint">σ ROM 表：{SIG_TABLE}。1−a 不在表里，自己减。</p>
    </>
  )
}

export function B0Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={B0_META}
      machine={b0Neuron}
      seed="ai-b0"
      keys={B0_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
