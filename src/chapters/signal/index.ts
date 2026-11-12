/** 信号世界的九关：机器、元信息、共用视图类型。 */

export * from './common'
export { describeS0, S0_META, s0Continuous } from './s0-continuous'
export { describeS1, S1_META, s1Sampling } from './s1-sampling'
export { describeS2, S2_META, s2Quantize } from './s2-quantize'
export { describeS3, S3_META, s3Convolution } from './s3-convolution'
export { describeS4, S4_META, s4Filter } from './s4-filter'
export { describeS5, S5_META, s5Fft } from './s5-fft'
export { describeS6, S6_META, s6Cepstrum } from './s6-cepstrum'
export { describeS7, S7_META, s7Modulation } from './s7-modulation'
export { describeS8, S8_META, s8Chain } from './s8-chain'

import type { SignalMeta } from './common'
import { S0_META } from './s0-continuous'
import { S1_META } from './s1-sampling'
import { S2_META } from './s2-quantize'
import { S3_META } from './s3-convolution'
import { S4_META } from './s4-filter'
import { S5_META } from './s5-fft'
import { S6_META } from './s6-cepstrum'
import { S7_META } from './s7-modulation'
import { S8_META } from './s8-chain'

export const SIGNAL_LEVELS: readonly SignalMeta[] = [
  S0_META,
  S1_META,
  S2_META,
  S3_META,
  S4_META,
  S5_META,
  S6_META,
  S7_META,
  S8_META,
]
