/** M1 / M2 共用的小评分矩阵生成：4 个用户 × 5 个物品，0 = 没评过。 */

import { Rng } from '../../core/prng'
import type { RatingMatrix } from '../../domains/rec'

export interface CfInstance {
  readonly ratings: RatingMatrix
  readonly user: number
  readonly item: number
}

interface Constraints {
  /** 目标用户没评过目标物品 */
  readonly userUnrated: boolean
  /** 除目标用户外，还有多少人评过目标物品（M1 用） */
  readonly minRaters: number
  /** 目标用户评过的其他物品数（M2 用） */
  readonly minUserRated: number
  /** 加权分母 > 0（排除全零相似度） */
  readonly requirePositiveDen: boolean
  /** 预测值要有区分度：num > 0 */
  readonly requirePositiveNum: boolean
}

function generate(rng: Rng, c: Constraints): CfInstance | null {
  const ratings: number[][] = []
  for (let u = 0; u < 4; u++) {
    const row: number[] = []
    for (let i = 0; i < 5; i++) {
      row.push(rng.nextInt(10) < 4 ? 0 : 1 + rng.nextInt(4)) // 1..4，约四成没评
    }
    ratings.push(row)
  }
  const user = rng.nextInt(4)
  const item = rng.nextInt(5)

  if (c.userUnrated && (ratings[user] as number[])[item] !== 0) return null
  let raters = 0
  for (let u = 0; u < 4; u++) {
    if (u !== user && (ratings[u] as number[])[item] !== 0) raters++
  }
  if (raters < c.minRaters) return null
  const userRated = (ratings[user] as readonly number[]).filter((r) => r !== 0).length
  if (userRated < c.minUserRated) return null
  if (c.requirePositiveDen || c.requirePositiveNum) {
    let den = 0
    let num = 0
    for (let u = 0; u < 4; u++) {
      if (u === user) continue
      const r = (ratings[u] as number[])[item] as number
      if (r === 0) continue
      const sim = dotRows(ratings[user] as number[], ratings[u] as number[])
      num += sim * r
      den += sim
    }
    if (c.requirePositiveDen && den <= 0) return null
    if (c.requirePositiveNum && num <= 0) return null
  }
  return { ratings, user, item }
}

function dotRows(a: readonly number[], b: readonly number[]): number {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += (a[i] as number) * (b[i] as number)
  return sum
}

/** 确定性生成满足约束的实例；兜底用固定矩阵保证不会死循环。 */
export function makeCfInstance(seed: string, c: Constraints): CfInstance {
  const rng = new Rng(seed)
  for (let attempt = 0; attempt < 200; attempt++) {
    const instance = generate(rng, c)
    if (instance !== null) return instance
  }
  return {
    ratings: [
      [4, 0, 3, 1, 0],
      [2, 4, 0, 0, 3],
      [0, 2, 5, 1, 0],
      [3, 0, 4, 0, 2],
    ],
    user: 0,
    item: 4,
  }
}
