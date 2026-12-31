/** AI 十关：点积/注意力/前向、单神经元/两层网络/优化器、MDP/Q-learning/策略梯度。 */

import type { LabMeta } from '../lab/common'
import { B0_META } from './b0-neuron'
import { B1_META } from './b1-mlp'
import { B2_META } from './b2-optimizers'
import { R0_META } from './r0-mdp'
import { R1_META } from './r1-qlearn'
import { R2_META } from './r2-policy-grad'
import { T0_META } from './t0-score'
import { T1_META } from './t1-attention'
import { T2_META } from './t2-heads-pe'
import { T3_META } from './t3-forward'

export * from './b0-neuron'
export * from './b1-mlp'
export * from './b2-optimizers'
export * from './common'
export * from './r0-mdp'
export * from './r1-qlearn'
export * from './r2-policy-grad'
export * from './t0-score'
export * from './t1-attention'
export * from './t2-heads-pe'
export * from './t3-forward'

export const AI_LEVELS: readonly LabMeta[] = [
  T0_META,
  T1_META,
  T2_META,
  T3_META,
  B0_META,
  B1_META,
  B2_META,
  R0_META,
  R1_META,
  R2_META,
]
