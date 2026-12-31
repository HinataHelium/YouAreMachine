import { describe, expect, it } from 'vitest'
import {
  m0Similarity,
  m1UserCf,
  m2ItemCf,
  m3Mf,
  m4Sgd,
  m5Bpr,
  m6Ndcg,
  m7Bias,
} from '../src/chapters/rec'
import { ASSIST_GUIDED, runToEnd } from '../src/core/machine'
import {
  bprStep,
  cosine,
  dot,
  feedbackStep,
  globalMean,
  ipsCtr,
  itemCfPredict,
  jaccard,
  jaccardCounts,
  mfPredict,
  ndcgOf,
  normSq,
  sgdStep,
  userCfPredict,
} from '../src/domains/rec'

const MATRIX: readonly (readonly number[])[] = [
  [4, 0, 3, 1, 0],
  [2, 4, 0, 0, 3],
  [0, 2, 5, 1, 0],
  [3, 0, 4, 0, 2],
]

describe('rec 域函数', () => {
  it('点积 / 范数平方 / 余弦 / Jaccard', () => {
    expect(dot([1, 2, 3], [4, 5, 6])).toBe(32)
    expect(normSq([3, 4])).toBe(25)
    expect(cosine([1, 0], [0, 1])).toBe(0)
    expect(cosine([2, 0], [3, 0])).toBeCloseTo(1, 10)
    expect(jaccardCounts([1, 0, 2], [1, 3, 2])).toEqual({ inter: 2, union: 3 })
    expect(jaccard([1, 0, 2], [1, 3, 2])).toBeCloseTo(2 / 3, 10)
    expect(cosine([0, 0], [1, 2])).toBe(0)
  })

  it('user-CF：邻居按行点积排序，预测是加权平均', () => {
    // 目标：u0 → i1。评过 i1 的：u1（4 分），u2（2 分）。
    // sim(u0,u1) = 4·2 = 8；sim(u0,u2) = 3·5 + 1·1 = 16。
    const result = userCfPredict(MATRIX, 0, 1, 2)
    expect(result.neighbors.map((n) => n.id)).toEqual([2, 1])
    expect(result.num).toBe(16 * 2 + 8 * 4)
    expect(result.den).toBe(16 + 8)
    expect(result.value).toBeCloseTo(64 / 24, 10)
  })

  it('item-CF：邻居按列点积排序', () => {
    // 目标：u0 → i4（u0 没评过 i4）。u0 评过 i0、i2、i3。
    // 列 i4 = [0,3,0,2]；列 i0 = [4,2,0,3] → sim 12；列 i2 = [3,0,5,4] → sim 8；列 i3 = [1,0,1,0] → sim 0。
    const result = itemCfPredict(MATRIX, 0, 4, 2)
    expect(result.neighbors.map((n) => n.id)).toEqual([0, 2])
    expect(result.num).toBe(12 * 4 + 8 * 3)
    expect(result.den).toBe(20)
    expect(result.value).toBeCloseTo(72 / 20, 10)
  })

  it('矩阵分解预测与一步 SGD', () => {
    expect(mfPredict([2, 1], [3, 1], 3, 1, -1)).toBe(3 + 1 - 1 + 7)
    const step = sgdStep([2, 1], [3, 1], 9, 0.1)
    expect(step.error).toBe(2)
    expect(step.p2[0]).toBeCloseTo(2.6, 10)
    expect(step.p2[1]).toBeCloseTo(1.2, 10)
    expect(step.q2[0]).toBeCloseTo(3.4, 10)
    expect(step.q2[1]).toBeCloseTo(1.2, 10)
  })

  it('BPR 一步更新方向正确', () => {
    const step = bprStep([1, 1], [2, 1], [1, 2], 0.1)
    expect(step.x).toBe(0)
    expect(step.w).toBeCloseTo(0.5, 10)
    // g = 0.05；diff = [1, -1]
    expect(step.p2[0]).toBeCloseTo(1.05, 10)
    expect(step.p2[1]).toBeCloseTo(0.95, 10)
    expect(step.qi2[0]).toBeCloseTo(2.05, 10)
    expect(step.qj2[1]).toBeCloseTo(2 - 0.05, 10)
  })

  it('NDCG：完美排名得 1，打折与位置有关', () => {
    const perfect = ndcgOf([3, 2, 1, 0, 0])
    expect(perfect.value).toBeCloseTo(1, 10)
    const worst = ndcgOf([0, 0, 1, 2, 3])
    expect(worst.value).toBeLessThan(0.6)
    // 位置 1 的 gain 不打折
    const mixed = ndcgOf([3, 0, 0, 0, 0])
    expect(mixed.gains[0]).toBeCloseTo(3, 10)
    expect(mixed.dcg).toBeCloseTo(3, 10)
  })

  it('IPS 校正 / 全库均值 / 反馈循环', () => {
    const ips = ipsCtr([
      { click: 1, propensity: 1 },
      { click: 0, propensity: 0.5 },
      { click: 0, propensity: 0.25 },
    ])
    expect(ips.num).toBe(1)
    expect(ips.den).toBe(7)
    expect(ips.value).toBeCloseTo(1 / 7, 10)
    expect(globalMean(MATRIX)).toBeCloseTo(34 / 12, 10)
    expect(feedbackStep([2, 1, 1], 8)).toEqual([6, 3, 3])
  })
})

describe('推荐关卡机器', () => {
  it('M0：走到终局，五个统计量逐位对拍', () => {
    const start = m0Similarity.init('m0.seed1', ASSIST_GUIDED)
    const solved = runToEnd(m0Similarity, start)
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    expect(state.stats.length).toBe(5)
    // 同种子确定性
    const again = runToEnd(m0Similarity, m0Similarity.init('m0.seed1', ASSIST_GUIDED))
    expect((again.states.at(-1) as (typeof again.states)[number]).vecA).toEqual(state.vecA)
    // 错值不泄露答案
    const fresh = m0Similarity.init('m0.seed2', ASSIST_GUIDED)
    const bad = m0Similarity.step(fresh, { kind: 'stat', value: -999 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep?.message).not.toContain('-999')
  })

  it('M1：邻居 → 分子分母 → 预测，全流程可解', () => {
    const solved = runToEnd(m1UserCf, m1UserCf.init('m1.seed1', ASSIST_GUIDED))
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    expect(state.predict).not.toBeNull()
    // 预测值必须等于域函数
    const prediction = userCfPredict(state.ratings, state.user, state.item, 2)
    expect(state.predict).toBeCloseTo(prediction.value, 10)
  })

  it('M2：物品版同样可解且与域函数一致', () => {
    const solved = runToEnd(m2ItemCf, m2ItemCf.init('m2.seed1', ASSIST_GUIDED))
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    const prediction = itemCfPredict(state.ratings, state.user, state.item, 2)
    expect(state.predict).toBeCloseTo(prediction.value, 10)
    // 邻居里不能包含目标物品自己
    expect(state.neighbors).not.toContain(state.item)
  })

  it('M3：点积 → 预测 → 误差', () => {
    const solved = runToEnd(m3Mf, m3Mf.init('m3.seed1', ASSIST_GUIDED))
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    expect(state.values[2]).toBe(state.rating - (state.values[1] as number))
    expect(mfPredict(state.p, state.q, state.mu, state.bu, state.bi)).toBe(state.values[1])
  })

  it('M4：误差与新分量都在容差内对拍', () => {
    const solved = runToEnd(m4Sgd, m4Sgd.init('m4.seed1', ASSIST_GUIDED))
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    const step = sgdStep(state.p, state.q, state.rating, 0.1)
    expect(state.error).toBe(step.error)
    const updated = state.updated as readonly number[]
    expect(updated[0]).toBeCloseTo(step.p2[0], 2)
    expect(updated[3]).toBeCloseTo(step.q2[1], 2)
  })

  it('M5：x 落在 ROM 表范围，更新方向正确', () => {
    const solved = runToEnd(m5Bpr, m5Bpr.init('m5.seed1', ASSIST_GUIDED))
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    expect(Math.abs(state.x as number)).toBeLessThanOrEqual(2)
    const step = bprStep(state.p, state.qi, state.qj, 0.1)
    const updated = state.updated as readonly number[]
    expect(updated[0]).toBeCloseTo(step.p2[0], 2)
    expect(updated[4]).toBeCloseTo(step.qj2[0], 2)
    // 排对时正物品分量不减
    if (step.x > 0) {
      expect(updated[2]).toBeGreaterThanOrEqual(state.qi[0] as number)
    }
  })

  it('M6：gains/DCG/IDCG/NDCG 与域函数一致', () => {
    const solved = runToEnd(m6Ndcg, m6Ndcg.init('m6.seed1', ASSIST_GUIDED))
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    const result = ndcgOf(state.ranking.map((item) => state.rel[item] as number))
    expect(state.ndcg).toBeCloseTo(result.value, 10)
    // 种子保证不会撞满分
    expect(result.value).toBeLessThan(0.99)
  })

  it('M7：均值 → IPS → 反馈循环', () => {
    const solved = runToEnd(m7Bias, m7Bias.init('m7.seed1', ASSIST_GUIDED))
    expect(solved.ok).toBe(true)
    const state = solved.states.at(-1) as (typeof solved.states)[number]
    expect(state.stats[0]).toBeCloseTo(globalMean(state.matrix), 6)
    expect(state.stats[3]).toBeCloseTo(ipsCtr(state.events).value, 6)
    expect(state.nextCounts).toEqual(feedbackStep(state.counts, state.shows))
    // 增量保证是整数
    const before = state.counts
    const after = state.nextCounts as readonly number[]
    for (let i = 0; i < before.length; i++) {
      expect(Number.isInteger(after[i])).toBe(true)
      expect((after[i] as number) - (before[i] as number)).toBeGreaterThanOrEqual(0)
    }
  })
})
