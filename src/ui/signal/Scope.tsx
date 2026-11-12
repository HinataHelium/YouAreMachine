/**
 * 时域/通用曲线画布。
 *
 * 这一章的"机器"几乎都围着一条轴工作：在时间轴上取点、在 quefrency 轴上找峰、
 * 在 ω 轴上读增益。所以这里做一个能画折线、台阶、竖线、散点的 SVG，
 * 需要交互时只把点击换算成数据坐标，判定仍然在机器里。
 */

import type { MouseEvent } from 'react'
import { clamp } from '../../domains/dsp'
import { pointerToBox } from './pointer'

export type ScopeTone = 'main' | 'ghost' | 'warm' | 'ok' | 'dim' | 'muted'

export interface ScopePoint {
  readonly x: number
  readonly y: number
}

export interface ScopeSeries {
  readonly id: string
  readonly kind: 'line' | 'stem' | 'dots' | 'step'
  readonly points: readonly ScopePoint[]
  readonly tone?: ScopeTone
  readonly label?: string
}

export interface ScopeMarker extends ScopePoint {
  readonly label?: string
  readonly tone?: ScopeTone
}

export interface ScopeProps {
  readonly xRange: readonly [number, number]
  readonly yRange: readonly [number, number]
  readonly series: readonly ScopeSeries[]
  readonly markers?: readonly ScopeMarker[]
  readonly cursorX?: number | null
  readonly xTicks?: number
  readonly yTicks?: number
  readonly xLabel?: string
  readonly yLabel?: string
  readonly onPick?: (x: number, y: number) => void
  readonly snapX?: number
  readonly snapY?: number
  readonly height?: number
  readonly caption?: string
  readonly ariaLabel?: string
}

const WIDTH = 720
const PAD_LEFT = 46
const PAD_RIGHT = 16
const PAD_TOP = 30
const PAD_BOTTOM = 32
const PADDING = { left: PAD_LEFT, top: PAD_TOP, right: PAD_RIGHT, bottom: PAD_BOTTOM }

export function Scope({
  xRange,
  yRange,
  series,
  markers = [],
  cursorX = null,
  xTicks = 8,
  yTicks = 4,
  xLabel,
  yLabel,
  onPick,
  snapX,
  snapY,
  height = 280,
  caption,
  ariaLabel,
}: ScopeProps) {
  const [xMin, xMax] = xRange
  const [yMin, yMax] = yRange
  const innerW = WIDTH - PAD_LEFT - PAD_RIGHT
  const innerH = height - PAD_TOP - PAD_BOTTOM
  const sx = (x: number) => PAD_LEFT + ((x - xMin) / (xMax - xMin || 1)) * innerW
  const sy = (y: number) => PAD_TOP + ((yMax - y) / (yMax - yMin || 1)) * innerH

  const xTickValues = Array.from(
    { length: xTicks + 1 },
    (_, index) => xMin + ((xMax - xMin) * index) / xTicks,
  )
  const yTickValues = Array.from(
    { length: yTicks + 1 },
    (_, index) => yMin + ((yMax - yMin) * index) / yTicks,
  )
  const zeroVisible = yMin < 0 && yMax > 0
  const zeroY = sy(0)

  function stepPath(points: readonly ScopePoint[]): string {
    if (points.length === 0) return ''
    const first = points[0] as ScopePoint
    let path = `M ${sx(first.x).toFixed(1)} ${sy(first.y).toFixed(1)}`
    for (let index = 1; index < points.length; index++) {
      const previous = points[index - 1] as ScopePoint
      const current = points[index] as ScopePoint
      path += ` L ${sx(current.x).toFixed(1)} ${sy(previous.y).toFixed(1)}`
      path += ` L ${sx(current.x).toFixed(1)} ${sy(current.y).toFixed(1)}`
    }
    return path
  }

  function linePoints(points: readonly ScopePoint[]): string {
    return points.map((point) => `${sx(point.x).toFixed(1)},${sy(point.y).toFixed(1)}`).join(' ')
  }

  function handlePick(event: MouseEvent<HTMLButtonElement>) {
    if (!onPick) return
    const rect = event.currentTarget.getBoundingClientRect()
    const { u, v } = pointerToBox(event.clientX, event.clientY, rect, WIDTH, height, PADDING)
    let x = xMin + u * (xMax - xMin)
    let y = yMax - v * (yMax - yMin)
    if (snapX) x = Math.round(x / snapX) * snapX
    if (snapY) y = Math.round(y / snapY) * snapY
    onPick(clamp(x, xMin, xMax), clamp(y, yMin, yMax))
  }

  const content = (
    <>
      {xTickValues.map((tick) => (
        <line
          key={`grid-x-${tick}`}
          x1={sx(tick)}
          x2={sx(tick)}
          y1={PAD_TOP}
          y2={height - PAD_BOTTOM}
          className="sig-grid"
        />
      ))}
      {yTickValues.map((tick) => (
        <line
          key={`grid-y-${tick}`}
          x1={PAD_LEFT}
          x2={WIDTH - PAD_RIGHT}
          y1={sy(tick)}
          y2={sy(tick)}
          className="sig-grid"
        />
      ))}
      {zeroVisible ? (
        <line x1={PAD_LEFT} x2={WIDTH - PAD_RIGHT} y1={zeroY} y2={zeroY} className="sig-zero" />
      ) : null}
      {xTickValues.map((tick, index) => (
        <text
          key={`label-x-${tick}`}
          x={sx(tick)}
          y={height - 8}
          className={
            index === 0
              ? 'sig-axis-label sig-axis-label-start'
              : index === xTicks
                ? 'sig-axis-label sig-axis-label-right'
                : 'sig-axis-label'
          }
        >
          {formatTick(tick)}
        </text>
      ))}
      {yTickValues.map((tick) => (
        <text
          key={`label-y-${tick}`}
          x={PAD_LEFT - 6}
          y={sy(tick) + 3}
          className="sig-axis-label sig-axis-label-right"
        >
          {formatTick(tick)}
        </text>
      ))}

      {series.map((entry) => {
        const tone = entry.tone ?? 'main'
        if (entry.kind === 'line') {
          return (
            <polyline
              key={entry.id}
              points={linePoints(entry.points)}
              className={`sig-line is-${tone}`}
              fill="none"
            />
          )
        }
        if (entry.kind === 'step') {
          return (
            <path key={entry.id} d={stepPath(entry.points)} className={`sig-line is-${tone}`} />
          )
        }
        if (entry.kind === 'stem') {
          return (
            <g key={entry.id} className={`sig-stem is-${tone}`}>
              {entry.points.map((point) => (
                <g key={`${entry.id}-${point.x}`}>
                  <line x1={sx(point.x)} x2={sx(point.x)} y1={zeroY} y2={sy(point.y)} />
                  <circle cx={sx(point.x)} cy={sy(point.y)} r={2.6} />
                </g>
              ))}
            </g>
          )
        }
        return (
          <g key={entry.id} className={`sig-dots is-${tone}`}>
            {entry.points.map((point) => (
              <circle key={`${entry.id}-${point.x}`} cx={sx(point.x)} cy={sy(point.y)} r={3.2} />
            ))}
          </g>
        )
      })}

      {markers.map((marker) => (
        <g
          key={`marker-${marker.x}-${marker.y}-${marker.label ?? ''}`}
          className={`sig-marker is-${marker.tone ?? 'warm'}`}
        >
          <circle cx={sx(marker.x)} cy={sy(marker.y)} r={4} />
          {marker.label ? (
            <text x={sx(marker.x) + 6} y={sy(marker.y) - 6} className="sig-marker-label">
              {marker.label}
            </text>
          ) : null}
        </g>
      ))}

      {cursorX !== null ? (
        <line
          x1={sx(cursorX)}
          x2={sx(cursorX)}
          y1={PAD_TOP}
          y2={height - PAD_BOTTOM}
          className="sig-cursor"
        />
      ) : null}

      {xLabel ? (
        <text x={WIDTH - PAD_RIGHT} y={14} className="sig-axis-title">
          {xLabel}
        </text>
      ) : null}
      {yLabel ? (
        <text x={PAD_LEFT} y={14} className="sig-axis-title sig-axis-title-start">
          {yLabel}
        </text>
      ) : null}
    </>
  )

  if (onPick) {
    return (
      <div className="sig-scope">
        <button
          type="button"
          className="sig-scope-button"
          onClick={handlePick}
          aria-label={ariaLabel ?? caption ?? '可点击的波形图'}
        >
          <svg
            viewBox={`0 0 ${WIDTH} ${height}`}
            preserveAspectRatio="none"
            style={{ height }}
            role="img"
          >
            <title>{ariaLabel ?? caption ?? '可点击的波形图'}</title>
            {content}
          </svg>
        </button>
        {caption ? <p className="sig-scope-caption">{caption}</p> : null}
      </div>
    )
  }

  return (
    <figure className="sig-scope">
      <svg
        viewBox={`0 0 ${WIDTH} ${height}`}
        preserveAspectRatio="none"
        style={{ height }}
        role="img"
        aria-label={ariaLabel ?? caption ?? '波形图'}
      >
        <title>{ariaLabel ?? caption ?? '波形图'}</title>
        {content}
      </svg>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  )
}

function formatTick(value: number): string {
  const magnitude = Math.abs(value)
  if (magnitude >= 1000) return String(Math.round(value))
  if (magnitude >= 10) return value.toFixed(0)
  if (magnitude >= 1) return value.toFixed(1).replace(/\.0$/, '')
  if (magnitude === 0) return '0'
  return value.toFixed(2)
}
