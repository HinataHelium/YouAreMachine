/**
 * AI 板块纯域函数。
 *
 * 一条铁律：能被玩家手算的都不藏在这里——这里的函数只负责两件事：
 * 1. 作为「参考实现」在终局与玩家的手填中间值逐项对拍；
 * 2. 生成界面上的 ROM 表（σ / exp / sin / 偏差修正分母）。
 * 所有手算友好性（整数、半整数、对称向量）由关卡侧的固定参数变体保证。
 */

import { dot } from '../rec'

// ---------- T0 · 点积打分 ----------

/** query 对一排 key 向量的点积打分（整数）。 */
export function scoreKeys(q: readonly number[], keys: readonly (readonly number[])[]): number[] {
  return keys.map((k) => dot(q, k))
}

/** 按分数从高到低排序 key 下标；平手按下标小者在前。 */
export function rankByScore(scores: readonly number[]): number[] {
  return scores
    .map((s, i) => ({ s, i }))
    .sort((x, y) => y.s - x.s || x.i - y.i)
    .map((e) => e.i)
}

// ---------- T1 · 单头注意力 ----------

/** e^0 … e^4，三位小数：softmax 的 ROM 表。 */
export const EXP_ROM: readonly number[] = [1, 2.718, 7.389, 20.086, 54.598]

/** 二元 softmax：w0 = e^{z0}/(e^{z0}+e^{z1})。z 必须落在 ROM 表范围内。 */
export function softmaxTwo(z0: number, z1: number): [number, number] {
  const e0 = EXP_ROM[z0] as number
  const e1 = EXP_ROM[z1] as number
  const w0 = e0 / (e0 + e1)
  return [w0, 1 - w0]
}

/** 缩放：score / sqrt(dk)。dk = 4 → 除以 2，整数。 */
export function scaleScore(score: number, sqrtDk: number): number {
  return score / sqrtDk
}

/** 注意力输出 = Σ w_i · v_i（逐维）。 */
export function attendOut(
  weights: readonly number[],
  values: readonly (readonly number[])[],
): number[] {
  const dim = (values[0] as readonly number[]).length
  const out = new Array<number>(dim).fill(0)
  for (let t = 0; t < weights.length; t++) {
    const v = values[t] as readonly number[]
    for (let d = 0; d < dim; d++)
      out[d] = (out[d] as number) + (weights[t] as number) * (v[d] as number)
  }
  return out
}

// ---------- T2 · 多头切分与正弦位置编码 ----------

/** 把 4 维向量切成 2 个头，每头 2 维。 */
export function splitHeads(v: readonly number[]): [number[], number[]] {
  return [v.slice(0, 2), v.slice(2, 4)]
}

/** 教学版正弦位置编码：第 i 对维度共用波长 λ_i；PE(pos,2i)=sin(pos/λ_i)，PE(pos,2i+1)=cos(pos/λ_i)。 */
export function posEncode(pos: number, wavelengths: readonly number[]): number[] {
  const out: number[] = []
  for (const lambda of wavelengths) {
    const x = pos / lambda
    out.push(Math.sin(x), Math.cos(x))
  }
  return out
}

// ---------- T3 · LayerNorm 与前向 ----------

export interface LayerNormResult {
  readonly mean: number
  readonly variance: number
  readonly xhat: number[]
  readonly y: number[]
}

/** 层归一化（除以总体标准差；本关种子保证标准差是整数）。 */
export function layerNorm(
  x: readonly number[],
  gamma: readonly number[],
  beta: readonly number[],
): LayerNormResult {
  const n = x.length
  const mean = x.reduce((a, b) => a + b, 0) / n
  const variance = x.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n
  const std = Math.sqrt(variance)
  const xhat = x.map((v) => (v - mean) / std)
  const y = xhat.map((v, i) => v * (gamma[i] as number) + (beta[i] as number))
  return { mean, variance, xhat, y }
}

export function relu(v: number): number {
  return v > 0 ? v : 0
}

/** 单 token 前向：y = FFN(LN(x))，注意力退化为恒等（权重 1）。 */
export function oneTokenForward(
  x: readonly number[],
  gamma: readonly number[],
  beta: readonly number[],
  w1: readonly (readonly number[])[],
  w2: readonly (readonly number[])[],
): { ln: LayerNormResult; hidden: number[]; out: number[] } {
  const ln = layerNorm(x, gamma, beta)
  const hidden = w1.map((row) => relu(dot(row, ln.y)))
  const out = w2.map((row) => dot(row, hidden))
  return { ln, hidden, out }
}

// ---------- B0 · 单神经元 ----------

/** σ 的整数点 ROM：z = -3 … 4，三位小数。 */
export const SIG_ROM: readonly number[] = [0.047, 0.119, 0.269, 0.5, 0.731, 0.881, 0.953, 0.982]

export function sigmoidOf(z: number): number {
  return SIG_ROM[z + 3] as number
}

/** MSE 损失 (a−t)² 与链式法则中间量。 */
export function neuronBackward(
  z: number,
  a: number,
  target: number,
  x: readonly number[],
): { loss: number; delta: number; grads: number[] } {
  const loss = (a - target) * (a - target)
  const delta = 2 * (a - target) * a * (1 - a)
  const grads = x.map((xi) => delta * xi)
  void z
  return { loss, delta, grads }
}

export function sgdScalar(w: number, grad: number, eta: number): number {
  return w - eta * grad
}

// ---------- B1 · 两层网络（2-1-1） ----------

export interface Mlp211Forward {
  readonly zh: number
  readonly ah: number
  readonly zy: number
  readonly y: number
  readonly loss: number
}

export function mlp211Forward(
  x: readonly number[],
  w1: readonly number[],
  v: number,
  target: number,
): Mlp211Forward {
  const zh = dot(x, w1)
  const ah = relu(zh)
  const zy = v * ah
  const y = sigmoidOf(Math.round(zy))
  const loss = 0.5 * (y - target) * (y - target)
  return { zh, ah, zy, y, loss }
}

export interface Mlp211Backward {
  readonly deltaOut: number
  readonly dv: number
  readonly deltaH: number
  readonly dw1: number[]
}

export function mlp211Backward(
  x: readonly number[],
  v: number,
  target: number,
  fwd: Mlp211Forward,
): Mlp211Backward {
  // δ_out = (y − t) · y · (1 − y)
  const deltaOut = (fwd.y - target) * fwd.y * (1 - fwd.y)
  const dv = deltaOut * fwd.ah
  const deltaH = fwd.zh > 0 ? deltaOut * v : 0
  const dw1 = x.map((xi) => deltaH * xi)
  return { deltaOut, dv, deltaH, dw1 }
}

// ---------- B2 · 优化器 ----------

/** 动量：m = β·m + g；w' = w − η·m。 */
export function momentumStep(
  w: number,
  m: number,
  g: number,
  eta: number,
  beta: number,
): { m: number; w: number } {
  const mNew = beta * m + g
  return { m: mNew, w: w - eta * mNew }
}

export interface AdamStepResult {
  readonly m: number
  readonly v: number
  readonly mhat: number
  readonly vhat: number
  readonly w: number
}

/** Adam 一步（标量）：偏修正分母 1−β^t 由调用侧给定（ROM 表）。 */
export function adamStep(
  w: number,
  m: number,
  v: number,
  g: number,
  eta: number,
  beta1: number,
  beta2: number,
  corr1: number,
  corr2: number,
  eps: number,
): AdamStepResult {
  const mNew = beta1 * m + (1 - beta1) * g
  const vNew = beta2 * v + (1 - beta2) * g * g
  const mhat = mNew / corr1
  const vhat = vNew / corr2
  return { m: mNew, v: vNew, mhat, vhat, w: w - (eta * mhat) / (Math.sqrt(vhat) + eps) }
}

// ---------- R0 · 回报与备份 ----------

/** 折扣回报 G = Σ γ^k r_k。 */
export function discountedReturn(rewards: readonly number[], gamma: number): number {
  let g = 0
  let factor = 1
  for (const r of rewards) {
    g += factor * r
    factor *= gamma
  }
  return g
}

/** Bellman 备份：V(s) = Σ p_i (r_i + γ V(s_i'))。 */
export function bellmanBackup(
  probs: readonly number[],
  rewards: readonly number[],
  nextValues: readonly number[],
  gamma: number,
): number {
  let v = 0
  for (let i = 0; i < probs.length; i++) {
    v += (probs[i] as number) * ((rewards[i] as number) + gamma * (nextValues[i] as number))
  }
  return v
}

// ---------- R1 · Q-learning ----------

/** Q(s,a) ← Q + α (r + γ maxQ(s',·) − Q)。返回新值与 TD 目标。 */
export function qUpdate(
  q: number,
  reward: number,
  maxNext: number,
  alpha: number,
  gamma: number,
): { target: number; next: number } {
  const target = reward + gamma * maxNext
  return { target, next: q + alpha * (target - q) }
}

export function maxQ(row: readonly number[]): number {
  return Math.max(...row)
}

// ---------- R2 · 策略梯度 ----------

/** 二动作 softmax 策略：π 从 exp ROM 表来。 */
export function policyProbs(z0: number, z1: number): [number, number] {
  return softmaxTwo(z0, z1)
}

/**
 * REINFORCE 梯度：对被选动作 ∂logπ/∂z_a = 1 − π(a)，另一个动作是 −π(a')。
 * 返回 [∂logπ/∂z0, ∂logπ/∂z1]。
 */
export function policyGrads(pi0: number, action: number): [number, number] {
  if (action === 0) return [1 - pi0, -pi0]
  return [-pi0, pi0]
}

/** 策略更新：z' = z − η · (−R) · ∇logπ（上升奖励加权的 log π）。 */
export function policyUpdate(
  z: readonly number[],
  grads: readonly number[],
  reward: number,
  eta: number,
): number[] {
  return z.map((zi, i) => zi + eta * reward * (grads[i] as number))
}
