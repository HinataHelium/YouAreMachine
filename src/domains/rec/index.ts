/**
 * 推荐算法纯域函数。全部是可以在纸上手算的小规模运算：
 * 相似度、协同过滤预测、矩阵分解点积、一步梯度、BPR、NDCG、位置偏差与反馈循环。
 */

export type RatingMatrix = readonly (readonly number[])[]

export function dot(a: readonly number[], b: readonly number[]): number {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += (a[i] as number) * (b[i] as number)
  return sum
}

export function normSq(a: readonly number[]): number {
  return dot(a, a)
}

/** 余弦相似度；零向量按 0 处理 */
export function cosine(a: readonly number[], b: readonly number[]): number {
  const denom = Math.sqrt(normSq(a)) * Math.sqrt(normSq(b))
  return denom === 0 ? 0 : dot(a, b) / denom
}

/** 两个向量里「>0 的条目」当作集合，求交 / 并的大小 */
export function jaccardCounts(
  a: readonly number[],
  b: readonly number[],
): { readonly inter: number; readonly union: number } {
  let inter = 0
  let onlyA = 0
  let onlyB = 0
  for (let i = 0; i < a.length; i++) {
    const inA = (a[i] as number) > 0
    const inB = (b[i] as number) > 0
    if (inA && inB) inter++
    else if (inA) onlyA++
    else if (inB) onlyB++
  }
  return { inter, union: inter + onlyA + onlyB }
}

export function jaccard(a: readonly number[], b: readonly number[]): number {
  const { inter, union } = jaccardCounts(a, b)
  return union === 0 ? 0 : inter / union
}

export interface CfNeighbor {
  readonly id: number
  readonly sim: number
  readonly rating: number
}

/**
 * 用户协同过滤：给 targetUser 预测 item。
 * 相似度 = 两行评分向量的点积（未评分按 0）；只看评过 item 的用户，取前 k 个。
 * 排序：相似度降序，平手按用户编号升序。
 */
export function userNeighbors(
  ratings: RatingMatrix,
  targetUser: number,
  item: number,
  k: number,
): readonly CfNeighbor[] {
  const target = ratings[targetUser] as readonly number[]
  const candidates: CfNeighbor[] = []
  for (let u = 0; u < ratings.length; u++) {
    if (u === targetUser) continue
    const rating = (ratings[u] as readonly number[])[item] as number
    if (rating === 0) continue
    candidates.push({ id: u, sim: dot(target, ratings[u] as readonly number[]), rating })
  }
  candidates.sort((x, y) => y.sim - x.sim || x.id - y.id)
  return candidates.slice(0, k)
}

export interface CfPrediction {
  readonly neighbors: readonly CfNeighbor[]
  /** Σ sim·rating */
  readonly num: number
  /** Σ sim */
  readonly den: number
  readonly value: number
}

function weightedPredict(neighbors: readonly CfNeighbor[]): CfPrediction {
  let num = 0
  let den = 0
  for (const n of neighbors) {
    num += n.sim * n.rating
    den += n.sim
  }
  return { neighbors, num, den, value: den === 0 ? 0 : num / den }
}

export function userCfPredict(
  ratings: RatingMatrix,
  targetUser: number,
  item: number,
  k: number,
): CfPrediction {
  return weightedPredict(userNeighbors(ratings, targetUser, item, k))
}

/**
 * 物品协同过滤：给 user 预测 item。
 * 相似度 = 两列评分向量的点积；只看 user 评过的物品，取前 k 个。
 * 排序：相似度降序，平手按物品编号升序。
 */
export function itemNeighbors(
  ratings: RatingMatrix,
  user: number,
  item: number,
  k: number,
): readonly CfNeighbor[] {
  const candidates: CfNeighbor[] = []
  for (let i = 0; i < (ratings[0] as readonly number[]).length; i++) {
    if (i === item) continue
    const rating = (ratings[user] as readonly number[])[i] as number
    if (rating === 0) continue
    const colA = ratings.map((row) => row[item] as number)
    const colB = ratings.map((row) => row[i] as number)
    candidates.push({ id: i, sim: dot(colA, colB), rating })
  }
  candidates.sort((x, y) => y.sim - x.sim || x.id - y.id)
  return candidates.slice(0, k)
}

export function itemCfPredict(
  ratings: RatingMatrix,
  user: number,
  item: number,
  k: number,
): CfPrediction {
  return weightedPredict(itemNeighbors(ratings, user, item, k))
}

/** 矩阵分解预测：μ + b_u + b_i + p·q */
export function mfPredict(
  p: readonly number[],
  q: readonly number[],
  mu: number,
  bu: number,
  bi: number,
): number {
  return mu + bu + bi + dot(p, q)
}

/**
 * 一步 SGD（无正则）：e = r − p·q；
 * p ← p + η·e·q，q ← q + η·e·p。
 */
export function sgdStep(
  p: readonly number[],
  q: readonly number[],
  target: number,
  lr: number,
): { readonly error: number; readonly p2: readonly number[]; readonly q2: readonly number[] } {
  const error = target - dot(p, q)
  return {
    error,
    p2: p.map((x, i) => x + lr * error * (q[i] as number)),
    q2: q.map((x, i) => x + lr * error * (p[i] as number)),
  }
}

export function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x))
}

/**
 * 一步 BPR 更新：x = p·(q_i − q_j)，w = σ(x)；
 * p ← p + η·(1−w)·(q_i − q_j)，q_i ← q_i + η·(1−w)·p，q_j ← q_j − η·(1−w)·p。
 */
export function bprStep(
  p: readonly number[],
  qi: readonly number[],
  qj: readonly number[],
  lr: number,
): {
  readonly x: number
  readonly w: number
  readonly p2: readonly number[]
  readonly qi2: readonly number[]
  readonly qj2: readonly number[]
} {
  const diff = qi.map((x, i) => x - (qj[i] as number))
  const x = dot(p, diff)
  const w = sigmoid(x)
  const g = (1 - w) * lr
  return {
    x,
    w,
    p2: p.map((v, i) => v + g * (diff[i] as number)),
    qi2: qi.map((v, i) => v + g * (p[i] as number)),
    qj2: qj.map((v, i) => v - g * (p[i] as number)),
  }
}

export interface NdcgResult {
  /** 按给定排名逐位置的 gain = rel / log2(rank+1) */
  readonly gains: readonly number[]
  readonly dcg: number
  readonly idcg: number
  readonly value: number
}

/** rels 是按模型排名顺序排好的相关度序列 */
export function ndcgOf(rels: readonly number[]): NdcgResult {
  const gains = rels.map((rel, index) => rel / Math.log2(index + 2))
  const dcg = gains.reduce((sum, g) => sum + g, 0)
  const ideal = [...rels].sort((a, b) => b - a)
  const idealGains = ideal.map((rel, index) => rel / Math.log2(index + 2))
  const idcg = idealGains.reduce((sum, g) => sum + g, 0)
  return { gains, dcg, idcg, value: idcg === 0 ? 0 : dcg / idcg }
}

export interface IpsEvent {
  /** 曝光里有没有点击 */
  readonly click: 0 | 1
  /** 该位置被随机曝光的概率（倾向分数） */
  readonly propensity: number
}

/** 逆倾向得分加权 CTR：num = Σ click/p，den = Σ 1/p */
export function ipsCtr(events: readonly IpsEvent[]): {
  readonly num: number
  readonly den: number
  readonly value: number
} {
  let num = 0
  let den = 0
  for (const e of events) {
    const inv = 1 / e.propensity
    num += e.click * inv
    den += inv
  }
  return { num, den, value: den === 0 ? 0 : num / den }
}

/** 冷启动回退：全部已评条目的平均分 */
export function globalMean(ratings: RatingMatrix): number {
  let sum = 0
  let count = 0
  for (const row of ratings) {
    for (const r of row) {
      if (r !== 0) {
        sum += r
        count++
      }
    }
  }
  return count === 0 ? 0 : sum / count
}

/**
 * 反馈循环放大一步：每个物品分到 shows × (count_i / Σcount) 次曝光，
 * 全部转化为播放量（每次曝光必播）。
 */
export function feedbackStep(counts: readonly number[], shows: number): readonly number[] {
  const total = counts.reduce((sum, c) => sum + c, 0)
  if (total === 0) return [...counts]
  return counts.map((c) => c + (shows * c) / total)
}
