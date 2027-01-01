import type { E0State } from '../../chapters/ecc/e0-chord'
import { E0_CURVE, E0_KEYS, E0_META, e0Chord } from '../../chapters/ecc/e0-chord'
import { NumLevel } from '../ai/shared'

const PROMPTS: Record<string, string> = {
  m: '斜率 m = (y2 − y1)/(x2 − x1)',
  x3: '第三交点横坐标 x3 = m² − x1 − x2',
  y3: '反射后的纵坐标 y3 = −(y1 + m·(x3 − x1))',
}

function header(state: E0State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">
          P = ({state.P[0]}, {state.P[1]})
        </span>
        <span className="sig-chip">
          Q = ({state.Q[0]}, {state.Q[1]})
        </span>
      </div>
      <p className="hint">
        曲线 y² = x³ {E0_CURVE.a}·x + {E0_CURVE.b}。过 P、Q 作弦交第三点，再关于 x
        轴反射——反射后的点就是 P + Q。
      </p>
    </>
  )
}

export function E0Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={E0_META}
      machine={e0Chord}
      seed="ecc-e0"
      keys={E0_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
