import { Fragment } from 'react'
import { toHex } from '../core/hex'

export interface MatrixProps {
  readonly cells: readonly (number | null)[]
  readonly caption?: string
  readonly selected?: number | null
  readonly wrong?: readonly number[]
  readonly marked?: readonly number[]
  readonly done?: readonly number[]
  readonly pulses?: readonly number[]
  readonly onPick?: (index: number) => void
  readonly accent?: boolean
  readonly compact?: boolean
  readonly hint?: number | null
}

/**
 * 4×4 状态矩阵。
 *
 * 显示位置 (r, c) 对应扁平下标 r + 4c —— 列主序，与 AES 一致。
 * 左上角标了 r\c，别小看这个标签，它是最省事的防错设计。
 */
export function Matrix({
  cells,
  caption,
  selected = null,
  wrong = [],
  marked = [],
  done = [],
  pulses = [],
  onPick,
  accent,
  compact,
  hint = null,
}: MatrixProps) {
  const doneSet = new Set(done)
  const pulseSet = new Set(pulses)
  const wrongSet = new Set(wrong)
  const markedSet = new Set(marked)

  return (
    <figure
      className={['matrix', accent ? 'matrix-accent' : '', compact ? 'matrix-compact' : '']
        .filter(Boolean)
        .join(' ')}
    >
      {caption ? <figcaption>{caption}</figcaption> : null}
      <div className="matrix-grid">
        <span className="axis corner">r\c</span>
        {[0, 1, 2, 3].map((column) => (
          <span key={`c${column}`} className="axis">
            c{column}
          </span>
        ))}
        {[0, 1, 2, 3].map((row) => (
          <Fragment key={`row${row}`}>
            <span className="axis">r{row}</span>
            {[0, 1, 2, 3].map((column) => {
              const index = row + 4 * column
              const value = cells[index] ?? null
              const classes = ['cell']
              if (value === null) classes.push('cell-empty')
              if (selected === index) classes.push('cell-selected')
              if (wrongSet.has(index)) classes.push('cell-wrong')
              if (markedSet.has(index)) classes.push('cell-marked')
              if (doneSet.has(index)) classes.push('cell-done')
              if (pulseSet.has(index)) classes.push('cell-pulse')
              if (hint === index) classes.push('cell-hint')
              if (onPick) classes.push('cell-clickable')

              const content = value === null ? '··' : toHex([value])
              const className = classes.join(' ')
              const title = `r${row}c${column} · index ${index}`
              const inner = (
                <span className="cell-value" key={content}>
                  {content}
                </span>
              )

              // 可交互时用真正的 button，别给 div 挂 onClick —— 键盘和读屏都要能用
              return onPick ? (
                <button
                  key={index}
                  type="button"
                  className={className}
                  title={title}
                  onClick={() => onPick(index)}
                >
                  {inner}
                </button>
              ) : (
                <div key={index} className={className} title={title}>
                  {inner}
                </div>
              )
            })}
          </Fragment>
        ))}
      </div>
    </figure>
  )
}
