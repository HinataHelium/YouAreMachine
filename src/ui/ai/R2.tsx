import type { R2State } from '../../chapters/ai/r2-policy-grad'
import { R2_KEYS, R2_META, r2PolicyGrad } from '../../chapters/ai/r2-policy-grad'
import { NumLevel } from './shared'

const PROMPTS: Record<string, string> = {
  pi0: 'π0 = e^{z0}/(e^{z0}+e^{z1})，exp 查表',
  pi1: 'π1 = 1 − π0',
  g0: 'g0 = R·∂logπ/∂z0：动作 0 被选 → R·(1−π0)；否则 → R·(−π0)',
  g1: 'g1 = R·∂logπ/∂z1：动作 1 被选 → R·π0；否则 → R·(−π1)',
  z0p: 'z0′ = z0 + 0.1·g0',
  z1p: 'z1′ = z1 + 0.1·g1',
}

function header(state: R2State) {
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">z0 = {state.z[0]}</span>
        <span className="sig-chip">z1 = {state.z[1]}</span>
        <span className="sig-chip">选中 a{state.action}</span>
        <span className="sig-chip">R = {state.reward}</span>
      </div>
      <p className="hint">
        exp ROM
        表：e^0=1　e^1=2.718　e^2=7.389　e^3=20.086　e^4=54.598。被选中的动作概率被推高，没被选中的被压低。
      </p>
    </>
  )
}

export function R2Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={R2_META}
      machine={r2PolicyGrad}
      seed="ai-r2"
      keys={R2_KEYS}
      prompts={PROMPTS}
      onExit={onExit}
      header={header}
    />
  )
}
