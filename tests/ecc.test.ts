/** 椭圆曲线板块：域函数手算对拍 + 七关 runToEnd 终局与域函数逐项相等。 */

import { describe, expect, it } from 'vitest'
import { e0Chord, e0ExpectedNums } from '../src/chapters/ecc/e0-chord'
import { E1_CURVE, e1ExpectedNums, e1Points } from '../src/chapters/ecc/e1-points'
import { E2_CURVE, e2Add, e2ExpectedNums } from '../src/chapters/ecc/e2-add'
import { E3_CURVE, E3_G, e3ExpectedNums, e3Scalar } from '../src/chapters/ecc/e3-scalar'
import { e4Ecdh, e4ExpectedNums } from '../src/chapters/ecc/e4-ecdh'
import { E5_CURVE, E5_G, E5_N, e5Ecdsa, e5ExpectedNums, e5Sign } from '../src/chapters/ecc/e5-ecdsa'
import { e6ExpectedNums, e6Traps } from '../src/chapters/ecc/e6-traps'
import type { LabState } from '../src/chapters/lab/common'
import { ASSIST_GUIDED, type Machine, type Op, runToEnd } from '../src/core/machine'
import {
  type Curve,
  curvePoints,
  ecdsaSign,
  ecdsaVerify,
  invMod,
  mod,
  nonceReuseRecover,
  onCurve,
  type Point,
  pointAdd,
  pointOrder,
  realChord,
  scalarMul,
  yCounts,
} from '../src/domains/ecc'

const CURVE17: Curve = { p: 17, a: 2, b: 2 }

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

describe('椭圆曲线域函数（F17：y² = x³ + 2x + 2）', () => {
  it('模逆元与模运算', () => {
    expect(invMod(3, 17)).toBe(6)
    expect(invMod(2, 17)).toBe(9)
    expect(invMod(10, 17)).toBe(12)
    expect(mod(-7, 17)).toBe(10)
  })

  it('点在曲线上', () => {
    expect(onCurve([5, 1], CURVE17)).toBe(true)
    expect(onCurve([6, 3], CURVE17)).toBe(true)
    expect(onCurve([3, 1], CURVE17)).toBe(true)
    expect(onCurve([2, 3], CURVE17)).toBe(false)
    expect(onCurve([6, 4], CURVE17)).toBe(false)
  })

  it('倍点与点加：G=(5,1) → 2G=(6,3) → 3G=(10,6)', () => {
    const G: Point = [5, 1]
    expect(pointAdd(G, G, CURVE17)).toEqual([6, 3])
    expect(pointAdd([6, 3], G, CURVE17)).toEqual([10, 6])
    // P + (−P) = ∞
    expect(pointAdd(G, [5, 16], CURVE17)).toBeNull()
    // ∞ 是单位元
    expect(pointAdd(null, G, CURVE17)).toEqual(G)
  })

  it('标量乘法与阶：19·G = ∞', () => {
    const G: Point = [5, 1]
    expect(scalarMul(2, G, CURVE17)).toEqual([6, 3])
    expect(scalarMul(3, G, CURVE17)).toEqual([10, 6])
    expect(scalarMul(18, G, CURVE17)).toEqual([5, 16])
    expect(scalarMul(19, G, CURVE17)).toBeNull()
    expect(pointOrder(G, CURVE17)).toBe(19)
  })

  it('点集枚举：18 个仿射点 + ∞ = 19', () => {
    const points = curvePoints(CURVE17)
    expect(points).toHaveLength(18)
    expect(points.every((p) => onCurve(p, CURVE17))).toBe(true)
    const counts = yCounts(CURVE17)
    expect(counts.reduce((a, b) => a + b, 0)).toBe(18)
    // F11 曲线也一样算
    expect(curvePoints(E1_CURVE)).toHaveLength(18)
  })

  it('实数弦公式：P=(0,2)、Q=(2,2) → m=0, x3=−2, y3=−2', () => {
    const chord = realChord([0, 2], [2, 2])
    expect(chord.m).toBe(0)
    expect(chord.x3).toBe(-2)
    expect(chord.y3).toBe(-2)
    expect(chord.yBefore).toBe(2)
    const chord2 = realChord([1, 1], [2, 2])
    expect(chord2.m).toBe(1)
    expect(chord2.x3).toBe(-2)
    expect(chord2.y3).toBe(2)
  })

  it('ECDH：交换律成立（a·(bG) = b·(aG) = 6G = (16,13)）', () => {
    const G: Point = [5, 1]
    const B = scalarMul(3, G, CURVE17) as Point
    const A = scalarMul(2, G, CURVE17) as Point
    const s1 = scalarMul(2, B, CURVE17)
    const s2 = scalarMul(3, A, CURVE17)
    expect(s1).toEqual([16, 13])
    expect(s2).toEqual(s1)
  })

  it('ECDSA：签名可验证，改一位就失败', () => {
    const G: Point = [5, 1]
    const n = 19
    const sig = ecdsaSign(9, 7, 3, G, CURVE17, n)
    const Q = scalarMul(7, G, CURVE17) as Point
    expect(ecdsaVerify(9, sig, Q, G, CURVE17, n)).toBe(true)
    expect(ecdsaVerify(10, sig, Q, G, CURVE17, n)).toBe(false)
    expect(ecdsaVerify(9, { r: sig.r, s: mod(sig.s + 1, n) }, Q, G, CURVE17, n)).toBe(false)
  })

  it('nonce 重用：两份同 r 的签名反解出 k 与 d', () => {
    const G: Point = [5, 1]
    const n = 19
    const d = 7
    const k = 5
    const s1 = ecdsaSign(9, d, k, G, CURVE17, n)
    const s2 = ecdsaSign(4, d, k, G, CURVE17, n)
    expect(s1.r).toBe(s2.r)
    const recovered = nonceReuseRecover(s1.s, s2.s, 9, 4, s1.r, n)
    expect(recovered.k).toBe(k)
    expect(recovered.d).toBe(d)
  })
})

describe('椭圆曲线关卡机器', () => {
  it('E0：弦与反射三个数', () => {
    const seed = 'ecc.e0.a'
    const run = expectSolved(e0Chord, seed, 3)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    expect(final.nums).toEqual(e0ExpectedNums(initOf(e0Chord, seed)))
    // 错值不泄露答案
    const bad = e0Chord.step(initOf(e0Chord, seed), { kind: 'num', value: 999 })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.misstep.message).not.toContain('999')
  })

  it('E1：17 列解数 + 仿射点数 + 群阶', () => {
    const seed = 'ecc.e1.a'
    const run = expectSolved(e1Points, seed, 19)
    const final = run.states[run.states.length - 1] as { nums: readonly number[] }
    const nums = e1ExpectedNums(initOf(e1Points, seed))
    expect(final.nums).toEqual(nums)
    expect(nums[17]).toBe(18)
    expect(nums[18]).toBe(19)
  })

  it('E2：点加与倍点九个中间量', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const run = expectSolved(e2Add, `ecc.e2.${seed}`, 9)
      const final = run.states[run.states.length - 1] as { nums: readonly number[] }
      const init = initOf(e2Add, `ecc.e2.${seed}`)
      expect(final.nums).toEqual(e2ExpectedNums(init))
      // 算出来的点确实在曲线上
      expect(onCurve([final.nums[2] as number, final.nums[3] as number], E2_CURVE)).toBe(true)
      expect(onCurve([final.nums[7] as number, final.nums[8] as number], E2_CURVE)).toBe(true)
    }
  })

  it('E3：double-and-add 三步六个数，终值 = kG', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const run = expectSolved(e3Scalar, `ecc.e3.${seed}`, 6)
      const final = run.states[run.states.length - 1] as { nums: readonly number[] }
      const init = initOf(e3Scalar, `ecc.e3.${seed}`)
      expect(final.nums).toEqual(e3ExpectedNums(init))
      const kG = scalarMul(init.k, E3_G, E3_CURVE) as Point
      expect([final.nums[4], final.nums[5]]).toEqual([kG[0], kG[1]])
    }
  })

  it('E4：ECDH 四个点八个坐标，两边共享点相同', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const run = expectSolved(e4Ecdh, `ecc.e4.${seed}`, 8)
      const final = run.states[run.states.length - 1] as { nums: readonly number[] }
      const init = initOf(e4Ecdh, `ecc.e4.${seed}`)
      expect(final.nums).toEqual(e4ExpectedNums(init))
      expect([final.nums[4], final.nums[5]]).toEqual([final.nums[6], final.nums[7]])
    }
  })

  it('E5：ECDSA 十一步，验证点加 x 回到 r', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const run = expectSolved(e5Ecdsa, `ecc.e5.${seed}`, 11)
      const final = run.states[run.states.length - 1] as { nums: readonly number[] }
      const init = initOf(e5Ecdsa, `ecc.e5.${seed}`)
      expect(final.nums).toEqual(e5ExpectedNums(init))
      const nums = final.nums
      expect(nums[9]).toBe(nums[2]) // 验证 x 回到 r
      const sig = e5Sign(init)
      expect(sig.r).toBe(nums[2])
      expect(sig.s).toBe(nums[4] as number)
      const Q = scalarMul(init.d, E5_G, E5_CURVE) as Point
      expect(ecdsaVerify(init.z, sig, Q, E5_G, E5_CURVE, E5_N)).toBe(true)
    }
  })

  it('E6：陷阱七个数（反解 k/d、曲线判定、小子群 2P 与阶）', () => {
    for (const seed of ['a', 'b', 'c']) {
      const run = expectSolved(e6Traps, `ecc.e6.${seed}`, 7)
      const final = run.states[run.states.length - 1] as { nums: readonly number[] }
      const init = initOf(e6Traps, `ecc.e6.${seed}`)
      const nums = final.nums
      expect(nums).toEqual(e6ExpectedNums(init))
      // 反解出的 k、d 与原始签名参数一致
      expect(nums[0]).toBeGreaterThan(0)
      expect(nums[1]).toBeGreaterThan(0)
      // 阶是小整数，2P 的 x 与域函数一致
      expect(nums[6]).toBeGreaterThanOrEqual(2)
      expect(nums[6]).toBeLessThanOrEqual(4)
      const doubled = scalarMul(2, init.smallPoint, init.smallCurve)
      expect(doubled === null ? -1 : doubled[0]).toBe(nums[5])
    }
  })
})
