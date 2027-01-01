import type { E6State } from '../../chapters/ecc/e6-traps'
import { E6_KEYS, E6_META, e6Traps } from '../../chapters/ecc/e6-traps'
import { NumLevel } from '../ai/shared'

const PROMPTS: Record<string, string> = {
  k: 'nonce 重用：k = (z1 − z2)·inv(s1 − s2) mod 19',
  d: '私钥：d = (s1·k − z1)·inv(r) mod 19',
  lhs: '待检点：y² mod 17',
  rhs: '待检点：x³ + 2x + 2 mod 17',
  valid: '待检点在曲线上吗？写 1 或 0',
  x2p: '小子群曲线：2P 的横坐标',
  order: 'P 的阶：最小 k 使 kP = ∞',
}

function header(state: E6State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">r = {state.r}</span>
        <span className="sig-chip">
          s1 = {state.s1}（z1 = {state.z1}）
        </span>
        <span className="sig-chip">
          s2 = {state.s2}（z2 = {state.z2}）
        </span>
      </div>
      <div className="sig-chip-row">
        <span className="sig-chip">
          待检点 = ({state.point[0]}, {state.point[1]})　曲线 F17：y² = x³ + 2x + 2
        </span>
        <span className="sig-chip">
          小子群曲线：y² = x³ + {state.smallCurve.a}x + {state.smallCurve.b} (mod 17)，P = (
          {state.smallPoint[0]}, {state.smallPoint[1]})
        </span>
      </div>
      <p className="hint">
        三段独立的小算：① 同一 nonce 签了两条消息；② 一个点是否在曲线上；③ 合数阶曲线上的 2P 与阶。
        模 19 与模 17 逆元表都在状态账本里。
      </p>
    </>
  )
}

export function E6Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={E6_META}
      machine={e6Traps}
      seed="ecc-e6"
      keys={E6_KEYS}
      prompts={PROMPTS}
      integer
      onExit={onExit}
      header={header}
    />
  )
}
