import type { E2State } from '../../chapters/ecc/e2-add'
import { E2_KEYS, E2_META, e2Add } from '../../chapters/ecc/e2-add'
import { NumLevel } from '../ai/shared'

const PROMPTS: Record<string, string> = {
  invDx: 'P+Q：inv(x2 − x1) mod 17（查逆元表）',
  mAdd: 'P+Q：斜率 m = (y2 − y1)·inv(dx) mod 17',
  xAdd: 'P+Q：x3 = m² − x1 − x2 mod 17',
  yAdd: 'P+Q：y3 = m·(x1 − x3) − y1 mod 17',
  den: '2R：切线公式的分母 2y mod 17',
  invDen: '2R：inv(2y) mod 17（查表）',
  mDbl: '2R：切线斜率 m = (3x² + a)·inv(2y) mod 17',
  xDbl: '2R：x3 = m² − 2x mod 17',
  yDbl: '2R：y3 = m·(x − x3) − y mod 17',
}

function header(state: E2State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">
          P = ({state.P[0]}, {state.P[1]})
        </span>
        <span className="sig-chip">
          Q = ({state.Q[0]}, {state.Q[1]})
        </span>
        <span className="sig-chip">
          R = ({state.R[0]}, {state.R[1]})
        </span>
      </div>
      <p className="hint">
        曲线 F17：y² = x³ + 2x + 2（a = 2）。模 17 逆元表（1→16）：1 9 6 13 7 3 5 15 2 12 14 10 4 11
        8 16。
      </p>
    </>
  )
}

export function E2Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={E2_META}
      machine={e2Add}
      seed="ecc-e2"
      keys={E2_KEYS}
      prompts={PROMPTS}
      integer
      onExit={onExit}
      header={header}
    />
  )
}
