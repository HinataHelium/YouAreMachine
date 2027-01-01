/** 椭圆曲线七关：实数弦、有限域点集、点加倍点、标量乘、ECDH、ECDSA、陷阱。 */

import type { LabMeta } from '../lab/common'
import { E0_META } from './e0-chord'
import { E1_META } from './e1-points'
import { E2_META } from './e2-add'
import { E3_META } from './e3-scalar'
import { E4_META } from './e4-ecdh'
import { E5_META } from './e5-ecdsa'
import { E6_META } from './e6-traps'

export * from './common'
export * from './e0-chord'
export * from './e1-points'
export * from './e2-add'
export * from './e3-scalar'
export * from './e4-ecdh'
export * from './e5-ecdsa'
export * from './e6-traps'

export const ECC_LEVELS: readonly LabMeta[] = [
  E0_META,
  E1_META,
  E2_META,
  E3_META,
  E4_META,
  E5_META,
  E6_META,
]
