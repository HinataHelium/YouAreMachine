import { E1_KEYS, E1_META, e1Points } from '../../chapters/ecc/e1-points'
import { NumLevel } from '../ai/shared'

const PROMPTS: Record<string, string> = Object.fromEntries(
  Array.from({ length: 17 }, (_, x) => [
    `c${x}`,
    `x=${x}：x³+2x+2 mod 17 落在平方剩余里吗？y 有几个解（0/1/2）`,
  ]),
)

PROMPTS.affine = '仿射点数 = 17 列解数之和'
PROMPTS.group = '群阶 = 仿射点数 + 1（无穷远点）'

export function E1Level({ onExit }: { onExit: () => void }) {
  return (
    <NumLevel
      meta={E1_META}
      machine={e1Points}
      seed="ecc-e1"
      keys={E1_KEYS}
      prompts={PROMPTS}
      integer
      onExit={onExit}
    />
  )
}
