import type { E4State } from '../../chapters/ecc/e4-ecdh'
import { E4_KEYS, E4_META, e4Ecdh } from '../../chapters/ecc/e4-ecdh'
import { NumLevel } from '../ai/shared'

const PROMPTS: Record<string, string> = {
  ax: 'A = aG 的 x（a 看下方）',
  ay: 'A 的 y',
  bx: 'B = bG 的 x',
  by: 'B 的 y',
  s1x: 'S1 = a·B 的 x',
  s1y: 'S1 的 y',
  s2x: 'S2 = b·A 的 x（应与 S1 相同）',
  s2y: 'S2 的 y',
}

function header(state: E4State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">G = (5, 1)</span>
        <span className="sig-chip">Alice a = {state.a}</span>
        <span className="sig-chip">Bob b = {state.b}</span>
      </div>
      <p className="hint">
        A = aG、B = bG 各自用 double-and-add；然后 Alice 用私钥 a 乘 B，Bob 用私钥 b 乘 A。 模 17
        逆元表：1 9 6 13 7 3 5 15 2 12 14 10 4 11 8 16。
      </p>
    </>
  )
}

export function E4Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={E4_META}
      machine={e4Ecdh}
      seed="ecc-e4"
      keys={E4_KEYS}
      prompts={PROMPTS}
      integer
      onExit={onExit}
      header={header}
    />
  )
}
