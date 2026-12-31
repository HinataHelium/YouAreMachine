/** 网络世界五关：握手、挥手、TLS、事件循环、渲染流水线。 */

import type { LabMeta } from '../lab/common'
import { N0_META } from './n0-handshake'
import { N1_META } from './n1-teardown'
import { N2_META } from './n2-tls'
import { N3_META } from './n3-eventloop'
import { N4_META } from './n4-render'

export * from './n0-handshake'
export * from './n1-teardown'
export * from './n2-tls'
export * from './n3-eventloop'
export * from './n4-render'

export const NET_LEVELS: readonly LabMeta[] = [N0_META, N1_META, N2_META, N3_META, N4_META]
