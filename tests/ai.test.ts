/** AI 板块：域函数手算对拍 + 十关 runToEnd 终局与域函数逐项相等。 */

import { describe, expect, it } from 'vitest'
import { B0_KEYS, b0ExpectedNums, b0Neuron } from '../src/chapters/ai/b0-neuron'
import { b1Mlp } from '../src/chapters/ai/b1-mlp'
import { b2Optimizers } from '../src/chapters/ai/b2-optimizers'
import { r0ExpectedNums, r0Mdp } from '../src/chapters/ai/r0-mdp'
import { r1ExpectedNums, r1Qlearn } from '../src/chapters/ai/r1-qlearn'
import { r2PolicyGrad } from '../src/chapters/ai/r2-policy-grad'
import { t0Score } from '../src/chapters/ai/t0-score'
import { t1Attention, t1ExpectedNums } from '../src/chapters/ai/t1-attention'
import { t2ExpectedNums, t2HeadsPe } from '../src/chapters/ai/t2-heads-pe'
import { t3Forward } from '../src/chapters/ai/t3-forward'
import type { LabState } from '../src/chapters/lab/common'
import { ASSIST_GUIDED, type Machine, type Op, runToEnd } from '../src/core/machine'
import {
  adamStep,
  attendOut,
  bellmanBackup,
  discountedReturn,
  EXP_ROM,
  layerNorm,
  mlp211Backward,
  mlp211Forward,
  momentumStep,
  policyGrads,
  policyProbs,
  policyUpdate,
  posEncode,
  qUpdate,
  rankByScore,
  scoreKeys,
  sgdScalar,
  sigmoidOf,
  softmaxTwo,
  splitHeads,
} from '../src/domains/ai'

// ---- 测试辅助 ----

function solve<S extends LabState, O extends Op, E>(machine: Machine<S, O, E>, seed: string) {
  return runToEnd(machine, machine.init(seed, ASSIST_GUIDED))
}

function initOf<S extends LabState, O extends Op, E>(machine: Machine<S, O, E>, seed: string): S {
  return machine.init(seed, ASSIST_GUIDED)
}

function expectSolved<S extends LabState & { readonly nums: readonly number[] }, O extends Op, E>(
  machine: Machine<S, O, E>,
  seed: string,
  expectOps: number,
) {
  const run = solve(machine, seed)
  expect(run.ok).toBe(true)
  expect(run.states[run.states.length - 1]?.finished ?? true).toBe(true)
  expect(run.ops.length).toBe(expectOps)
  return run
}

function neuronBackwardHelper(z: number, a: number, target: number, x: readonly number[]) {
  void z
  const loss = (a - target) * (a - target)
  const delta = 2 * (a - target) * a * (1 - a)
  return { loss, delta, grads: x.map((xi) => delta * xi) }
}

describe('AI 域函数', () => {
  it('点积打分与排序', () => {
    const scores = scoreKeys(
      [1, 2],
      [
        [2, 0],
        [1, 1],
        [0, 3],
      ],
    )
    expect(scores).toEqual([2, 3, 6])
    expect(rankByScore(scores)).toEqual([2, 1, 0])
    // 平手取小号
    expect(rankByScore([4, 4, 1])).toEqual([0, 1, 2])
  })

  it('softmax 与 exp ROM 表', () => {
    expect(EXP_ROM[0]).toBe(1)
    expect(softmaxTwo(0, 0)[0]).toBeCloseTo(0.5, 10)
    const [w0] = softmaxTwo(1, 0)
    expect(w0).toBeCloseTo(2.718 / 3.718, 6)
    expect(softmaxTwo(2, 1)[0]).toBeCloseTo(7.389 / (7.389 + 2.718), 6)
  })

  it('注意力输出是权重的加权和', () => {
    const out = attendOut(
      [0.25, 0.75],
      [
        [2, 4],
        [0, 8],
      ],
    )
    expect(out[0]).toBeCloseTo(0.5, 10)
    expect(out[1]).toBeCloseTo(7, 10)
  })

  it('多头切分与位置编码', () => {
    const [h0, h1] = splitHeads([1, 2, 3, 4])
    expect(h0).toEqual([1, 2])
    expect(h1).toEqual([3, 4])
    // PE(0) = sin(0), cos(0), sin(0), cos(0)
    expect(posEncode(0, [1, 2]).map((v) => Math.round(v))).toEqual([0, 1, 0, 1])
    expect(posEncode(1, [1])[0]).toBeCloseTo(Math.sin(1), 10)
    expect(posEncode(1, [1])[1]).toBeCloseTo(Math.cos(1), 10)
  })

  it('LayerNorm：对称向量 x̂ = [−1, 1]', () => {
    const ln = layerNorm([1, 5], [1, 2], [0, 1])
    expect(ln.mean).toBe(3)
    expect(ln.variance).toBe(4)
    expect(ln.xhat).toEqual([-1, 1])
    expect(ln.y).toEqual([-1, 3])
  })

  it('σ ROM 表端点与中点', () => {
    expect(sigmoidOf(0)).toBe(0.5)
    expect(sigmoidOf(-3)).toBeCloseTo(0.047, 6)
    expect(sigmoidOf(4)).toBeCloseTo(0.982, 6)
  })

  it('单神经元反向传播手算对拍', () => {
    // x=[2,1], w=[1,1], b=−1 → z=2, a=0.881, t=0
    const a = sigmoidOf(2)
    const back = neuronBackwardHelper(2, a, 0, [2, 1])
    expect(back.loss).toBeCloseTo(0.881 * 0.881, 6)
    expect(back.delta).toBeCloseTo(2 * 0.881 * 0.881 * 0.119, 6)
    expect(back.grads[0]).toBeCloseTo(back.delta * 2, 10)
    expect(back.grads[1]).toBeCloseTo(back.delta, 10)
  })

  it('两层网络前向与反向（含 ReLU 关断）', () => {
    const fwd = mlp211Forward([1, 2], [1, 0], 2, 0)
    expect(fwd.zh).toBe(1)
    expect(fwd.ah).toBe(1)
    expect(fwd.zy).toBe(2)
    expect(fwd.y).toBeCloseTo(0.881, 6)
    const back = mlp211Backward([1, 2], 2, 0, fwd)
    const y = fwd.y
    expect(back.deltaOut).toBeCloseTo(y * y * (1 - y), 6)
    expect(back.dv).toBeCloseTo(back.deltaOut, 6)
    expect(back.deltaH).toBeCloseTo(back.deltaOut * 2, 6)
    expect(back.dw1[0]).toBeCloseTo(back.deltaH, 6)
    expect(back.dw1[1]).toBeCloseTo(back.deltaH * 2, 6)
    // ReLU 关断：z_h < 0
    const dead = mlp211Forward([2, 1], [-1, 1], 2, 1)
    expect(dead.ah).toBe(0)
    const backDead = mlp211Backward([2, 1], 2, 1, dead)
    expect(backDead.deltaH).toBe(0)
    expect(backDead.dw1[0]).toBe(0)
    expect(backDead.dw1[1]).toBe(0)
  })

  it('三种优化器一步', () => {
    // SGD
    expect(sgdScalar(2, 2, 0.1)).toBeCloseTo(1.8, 10)
    // Momentum：m = 0.9·0 + 2 = 2；w = 2 − 0.2 = 1.8
    const mo = momentumStep(2, 0, 2, 0.1, 0.9)
    expect(mo.m).toBeCloseTo(2, 10)
    expect(mo.w).toBeCloseTo(1.8, 10)
    // Adam：m = 0.9·0.2 + 0.1·(−1) = 0.08；v = 0.5·2 + 0.5·1 = 1.5
    const ad = adamStep(1.92, 0.2, 2, -1, 0.1, 0.9, 0.5, 0.19, 0.75, 0.5)
    expect(ad.m).toBeCloseTo(0.08, 10)
    expect(ad.v).toBeCloseTo(1.5, 10)
    expect(ad.mhat).toBeCloseTo(0.08 / 0.19, 10)
    expect(ad.vhat).toBeCloseTo(2, 10)
    expect(ad.w).toBeCloseTo(1.92 - (0.1 * (0.08 / 0.19)) / (Math.sqrt(2) + 0.5), 8)
  })

  it('折扣回报与 Bellman 备份', () => {
    expect(discountedReturn([1, 0, 2, 4], 0.5)).toBeCloseTo(2, 10)
    expect(discountedReturn([2, 1, 0, 3], 0.5)).toBeCloseTo(2.875, 10)
    expect(bellmanBackup([0.5, 0.5], [2, 0], [4, 2], 0.5)).toBeCloseTo(2.5, 10)
  })

  it('Q-learning 更新与策略梯度', () => {
    const { target, next } = qUpdate(4, 4, 6, 0.5, 0.5)
    expect(target).toBe(7)
    expect(next).toBe(5.5)
    // 终局：maxQ = 0
    const terminal = qUpdate(2, 2, 0, 0.5, 0.5)
    expect(terminal.next).toBe(2)
    // 策略：z=[0,0] → π=[0.5,0.5]
    const [pi0, pi1] = policyProbs(0, 0)
    expect(pi0).toBeCloseTo(0.5, 10)
    expect(pi1).toBeCloseTo(0.5, 10)
    const grads = policyGrads(pi0, 0)
    expect(grads[0]).toBeCloseTo(0.5, 10)
    expect(grads[1]).toBeCloseTo(-0.5, 10)
    const updated = policyUpdate([0, 0], grads, 1, 0.1)
    expect(updated[0]).toBeCloseTo(0.05, 10)
    expect(updated[1]).toBeCloseTo(-0.05, 10)
  })
})

describe('AI 关卡机器', () => {
  it('T0：三个点积 + 排序，8 个种子全可解', () => {
    for (const seed of ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']) {
      const run = solve(t0Score, `t0.${seed}`)
      expect(run.ok).toBe(true)
      expect(run.ops.length).toBe(4)
    }
    // 错值不泄露答案
    const fresh = t0Score.init('t0.bad', ASSIST_GUIDED)
    const bad = t0Score.step(fresh, { kind: 'score', value: -999 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep.message).not.toContain('-999')
  })

  it('T1：8 步序列走完，终局与域函数一致', () => {
    const seed = 'ai.t1.a'
    const run = expectSolved(t1Attention, seed, 8)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    expect(final.nums).toEqual(t1ExpectedNums(initOf(t1Attention, seed)))
  })

  it('T2：10 步序列走完，终局与域函数一致', () => {
    const seed = 'ai.t2.b'
    const run = expectSolved(t2HeadsPe, seed, 10)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    expect(final.nums).toEqual(t2ExpectedNums(initOf(t2HeadsPe, seed)))
  })

  it('T3：12 步序列走完，全程整数', () => {
    const run = expectSolved(t3Forward, 'ai.t3.a', 12)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    for (const v of final.nums) expect(Number.isInteger(v)).toBe(true)
  })

  it('B0：10 步链式法则走完，终局与域函数一致', () => {
    const seed = 'ai.b0.a'
    const run = expectSolved(b0Neuron, seed, 10)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    expect(final.nums).toEqual(b0ExpectedNums(initOf(b0Neuron, seed)))
    expect(b0ExpectedNums(initOf(b0Neuron, seed))).toHaveLength(B0_KEYS.length)
  })

  it('B1：10 步反向传播走完（含 ReLU 关断变体）', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const run = solve(b1Mlp, `ai.b1.${seed}`)
      expect(run.ok).toBe(true)
      expect(run.ops.length).toBe(10)
    }
  })

  it('B2：11 步优化器走完', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const run = solve(b2Optimizers, `ai.b2.${seed}`)
      expect(run.ok).toBe(true)
      expect(run.ops.length).toBe(11)
    }
  })

  it('R0：回报 → 备份 → 贪心动作，终局与域函数一致', () => {
    const seed = 'ai.r0.a'
    const run = expectSolved(r0Mdp, seed, 3)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    expect(final.nums).toEqual(r0ExpectedNums(initOf(r0Mdp, seed)))
  })

  it('R1：六步 Q 更新走完，全部是 0.125 的整数倍', () => {
    const seed = 'ai.r1.a'
    const run = expectSolved(r1Qlearn, seed, 6)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    expect(final.nums).toEqual(r1ExpectedNums(initOf(r1Qlearn, seed)))
    for (const v of r1ExpectedNums(initOf(r1Qlearn, seed))) {
      expect(Math.abs(v * 8 - Math.round(v * 8))).toBeLessThan(1e-9)
    }
  })

  it('R2：策略梯度六步走完，终局与域函数一致', () => {
    const seed = 'ai.r2.a'
    const run = expectSolved(r2PolicyGrad, seed, 6)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    const init = initOf(r2PolicyGrad, seed)
    const [pi0, pi1] = policyProbs(init.z[0] as number, init.z[1] as number)
    expect(final.nums[0]).toBeCloseTo(pi0, 6)
    expect(final.nums[1]).toBeCloseTo(pi1, 6)
  })
})
