import type { E5State } from '../../chapters/ecc/e5-ecdsa'
import { E5_KEYS, E5_META, e5Ecdsa } from '../../chapters/ecc/e5-ecdsa'
import { NumLevel } from '../ai/shared'

const PROMPTS: Record<string, string> = {
  rx: 'R = k·G 的 x（double-and-add）',
  ry: 'R 的 y',
  r: 'r = R.x mod 19',
  w: 'w = k⁻¹ mod 19（查模 19 逆元表）',
  s: 's = w·(z + r·d) mod 19',
  u1: 'u1 = z·w mod 19',
  u2: 'u2 = r·w mod 19',
  m: '验证点加：斜率 m = (y2−y1)·inv(x2−x1) mod 17',
  x: '验证点加：x3 = m² − x1 − x2 mod 17（应等于 r）',
  y: '验证点加：y3 = m·(x1 − x3) − y1 mod 17',
}

function header(state: E5State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">
          Q = dG = ({state.Q[0]}, {state.Q[1]})
        </span>
        <span className="sig-chip">d = {state.d}</span>
        <span className="sig-chip">k = {state.k}</span>
        <span className="sig-chip">z = {state.z}</span>
      </div>
      <p className="hint">
        F17：y² = x³ + 2x + 2，G = (5, 1)，n = 19。签名 r = (kG).x mod n、s = k⁻¹(z + r·d) mod n；
        验证 u1 = z·w、u2 = r·w，u1·G 与 u2·Q 在填完 u1、u2 后出现在状态账本里。
      </p>
    </>
  )
}

export function E5Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={E5_META}
      machine={e5Ecdsa}
      seed="ecc-e5"
      keys={E5_KEYS}
      prompts={PROMPTS}
      integer
      onExit={onExit}
      header={header}
    />
  )
}
