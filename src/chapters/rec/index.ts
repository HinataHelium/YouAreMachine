/** 推荐算法八关：相似度、协同过滤、矩阵分解、梯度、BPR、NDCG、工程陷阱。 */

import type { LabMeta } from '../lab/common'
import { M0_META } from './m0-similarity'
import { M1_META } from './m1-user-cf'
import { M2_META } from './m2-item-cf'
import { M3_META } from './m3-mf'
import { M4_META } from './m4-sgd'
import { M5_META } from './m5-bpr'
import { M6_META } from './m6-ndcg'
import { M7_META } from './m7-bias'

export * from './m0-similarity'
export * from './m1-user-cf'
export * from './m2-item-cf'
export * from './m3-mf'
export * from './m4-sgd'
export * from './m5-bpr'
export * from './m6-ndcg'
export * from './m7-bias'

export const REC_LEVELS: readonly LabMeta[] = [
  M0_META,
  M1_META,
  M2_META,
  M3_META,
  M4_META,
  M5_META,
  M6_META,
  M7_META,
]
