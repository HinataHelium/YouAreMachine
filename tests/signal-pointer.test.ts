import { describe, expect, it } from 'vitest'
import { pointerToBox } from '../src/ui/signal/pointer'

const RECT = { left: 100, top: 50, width: 720, height: 280 }
const PAD = { left: 46, top: 30, right: 16, bottom: 32 }

describe('指针 → 绘图区坐标', () => {
  it('绘图区左上角是 (0, 0)，而不是 SVG 的左上角', () => {
    const point = pointerToBox(100 + 46, 50 + 30, RECT, 720, 280, PAD)
    expect(point.u).toBeCloseTo(0)
    expect(point.v).toBeCloseTo(0)
    expect(point.inside).toBe(true)
  })

  it('绘图区右下角是 (1, 1)', () => {
    const point = pointerToBox(100 + 720 - 16, 50 + 280 - 32, RECT, 720, 280, PAD)
    expect(point.u).toBeCloseTo(1)
    expect(point.v).toBeCloseTo(1)
    expect(point.inside).toBe(true)
  })

  it('绘图区中心是 (0.5, 0.5) —— 修之前这里会算成偏小/偏大', () => {
    const point = pointerToBox(
      100 + 46 + (720 - 46 - 16) / 2,
      50 + 30 + (280 - 30 - 32) / 2,
      RECT,
      720,
      280,
      PAD,
    )
    expect(point.u).toBeCloseTo(0.5)
    expect(point.v).toBeCloseTo(0.5)
    expect(point.inside).toBe(true)
  })

  it('点在内边距里会被夹到边界，并标记 inside=false', () => {
    const topLeft = pointerToBox(100, 50, RECT, 720, 280, PAD)
    expect(topLeft.u).toBe(0)
    expect(topLeft.v).toBe(0)
    expect(topLeft.inside).toBe(false)

    const bottomRight = pointerToBox(100 + 720, 50 + 280, RECT, 720, 280, PAD)
    expect(bottomRight.u).toBe(1)
    expect(bottomRight.v).toBe(1)
    expect(bottomRight.inside).toBe(false)
  })

  it('复平面（正方形、四周 22px 内边距）同样按绘图区换算', () => {
    const planeRect = { left: 0, top: 0, width: 340, height: 340 }
    const pad = { left: 22, top: 22, right: 22, bottom: 22 }
    const center = pointerToBox(170, 170, planeRect, 340, 340, pad)
    expect(center.u).toBeCloseTo(0.5)
    expect(center.v).toBeCloseTo(0.5)
    const topLeft = pointerToBox(22, 22, planeRect, 340, 340, pad)
    expect(topLeft.u).toBeCloseTo(0)
    expect(topLeft.v).toBeCloseTo(0)
  })
})
