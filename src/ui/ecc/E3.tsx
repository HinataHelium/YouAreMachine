import type { E3State } from '../../chapters/ecc/e3-scalar'
import { E3_KEYS, E3_META, e3Scalar } from '../../chapters/ecc/e3-scalar'
import { NumLevel } from '../ai/shared'

const PROMPTS: Record<string, string> = {
  x1: '第 1 步（bit2）：R = 2G，若 bit2=1 再 +G —— 写 x',
  y1: '第 1 步的 y',
  x2: '第 2 步（bit1）：上一步的 R 先倍点，若 bit1=1 再 +G —— 写 x',
  y2: '第 2 步的 y',
  x3: '第 3 步（bit0）：上一步的 R 先倍点，若 bit0=1 再 +G —— 写 x（终值 = kG）',
  y3: '第 3 步的 y',
}

function header(state: E3State) {
  const bits = [(state.k >> 2) & 1, (state.k >> 1) & 1, state.k & 1]
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">G = (5, 1)</span>
        <span className="sig-chip">
          k = {state.k} = {state.k.toString(2)}₂
        </span>
        <span className="sig-chip">待处理位（高→低）：{bits.join(' ')}</span>
      </div>
      <p className="hint">
        R 从 G 起步（最高位恒为 1 已在 G 里）；对低 3 位从高到低：R ← 2R，若该位为 1 再 R ← R + G。
        模 17 逆元表：1 9 6 13 7 3 5 15 2 12 14 10 4 11 8 16。
      </p>
    </>
  )
}

export function E3Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={E3_META}
      machine={e3Scalar}
      seed="ecc-e3"
      keys={E3_KEYS}
      prompts={PROMPTS}
      integer
      onExit={onExit}
      header={header}
    />
  )
}
