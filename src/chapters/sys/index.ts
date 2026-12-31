/** 系统底层四关：陷入内核、五级流水线、冒险与转发、乱序执行。 */

import type { LabMeta } from '../lab/common'
import { K0_META } from './k0-trap'
import { K1_META } from './k1-pipeline'
import { K2_META } from './k2-hazard'
import { K3_META } from './k3-ooo'

export * from './k0-trap'
export * from './k1-pipeline'
export * from './k2-hazard'
export * from './k3-ooo'

export const SYS_LEVELS: readonly LabMeta[] = [K0_META, K1_META, K2_META, K3_META]
