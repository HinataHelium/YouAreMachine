import type { B2State } from '../../chapters/ai/b2-optimizers'
import { B2_KEYS, B2_META, b2Optimizers, b2SqrtRom } from '../../chapters/ai/b2-optimizers'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  w1s: 'SGD 第 1 步：w − 0.1·g1',
  w2s: 'SGD 第 2 步：上一步 − 0.1·g2',
  m1: '动量 m1 = 0.9·0 + g1（初速为 0）',
  w1m: '动量 w1m = w0 − 0.1·m1',
  m2: '动量 m2 = 0.9·m1 + g2',
  w2m: '动量 w2m = w1m − 0.1·m2',
  m2a: 'Adam m2 = 0.9·m1a + 0.1·g2',
  v2a: 'Adam v2 = 0.5·v1a + 0.5·g2²',
  mh2: 'm̂ = m2 / 0.19（1 − 0.9²）',
  vh2: 'v̂ = v2 / 0.75（1 − 0.5²）',
  w2a: 'w2a = w1a − 0.1·m̂/(√v̂ + 0.5)，√v̂ 查表',
}

function round3(v: number): string {
  return String(Math.round(v * 1000) / 1000)
}

function header(state: B2State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">w0 = {state.w0}</span>
        <span className="sig-chip">g1 = {state.g1}</span>
        <span className="sig-chip">g2 = {state.g2}</span>
        <span className="sig-chip">η = 0.1</span>
      </div>
      <p className="hint">
        Adam 第 1 步（已给定）：m1a={round3(state.m1a)}　v1a={round3(state.v1a)}　 m̂1=
        {round3(state.m1a / 0.1)}　v̂1={round3(state.v1a / 0.5)}　w1a={round3(state.w1a)}。你从第 2
        步接手。
      </p>
      <p className="hint">
        √ ROM 表：
        {b2SqrtRom(state)
          .map((r) => `√${round3(r.x)}=${round3(r.sqrt)}`)
          .join('　')}
      </p>
      <p className="hint">偏修正 ROM：1−0.9²=0.19　1−0.5²=0.75</p>
    </>
  )
}

export function B2Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={B2_META}
      machine={b2Optimizers}
      seed="ai-b2"
      keys={B2_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
