/** 信号世界 · 语音处理子板块的五关。 */

import type { SignalMeta } from '../signal/common'
import { V0_META } from './v0-harmonics'
import { V1_META } from './v1-formants'
import { V2_META } from './v2-envelope'
import { V3_META } from './v3-mel'
import { V4_META } from './v4-mfcc'

export * from './v0-harmonics'
export * from './v1-formants'
export * from './v2-envelope'
export * from './v3-mel'
export * from './v4-mfcc'

export const SPEECH_LEVELS: readonly SignalMeta[] = [V0_META, V1_META, V2_META, V3_META, V4_META]
