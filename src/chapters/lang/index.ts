/** 形式语法四关：子集构造、下推自动机、SLR 分析表、表达式解释器。 */

import type { LabMeta } from '../lab/common'
import { L0_META } from './l0-subset'
import { L1_META } from './l1-pda'
import { L2_META } from './l2-lr'
import { L3_META } from './l3-parse'

export * from './l0-subset'
export * from './l1-pda'
export * from './l2-lr'
export * from './l3-parse'

export const LANG_LEVELS: readonly LabMeta[] = [L0_META, L1_META, L2_META, L3_META]
