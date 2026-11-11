import { Fragment } from 'react'
import { toHex } from '../core/hex'
import { SBOX } from '../domains/aes/sbox'

const NIBBLES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e', 'f']

/**
 * 标准的 16×16 S-box 表。
 *
 * 索引方式是「行 = 输入的高 4 位，列 = 输入的低 4 位」：
 * S[0x53] → 第 5 行第 3 列 → 0xed。
 *
 * 表里的值是在启动时由「求逆 + 仿射变换」现算出来的，不是硬编码常量。
 */
export function SboxTable({
  input = null,
  onPick,
  disabled,
}: {
  input?: number | null
  /** 第一个参数是表里的值，第二个是格子下标（= 该格对应的输入字节） */
  onPick?: (value: number, cell: number) => void
  disabled?: boolean
}) {
  const highlightRow = input === null ? -1 : input >> 4
  const highlightColumn = input === null ? -1 : input & 0x0f
  const output = input === null ? null : (SBOX[input] as number)

  return (
    <div className="sbox">
      <div className="sbox-head">
        <span>S-box</span>
        {input !== null ? (
          <code>
            S[0x{toHex([input])}] = 0x{toHex([output as number])}
          </code>
        ) : (
          <span className="hint">点格子选中后，在这里找对应的表项</span>
        )}
      </div>
      <div className="sbox-grid">
        <span className="axis corner">S</span>
        {NIBBLES.map((nibble) => (
          <span key={`h${nibble}`} className="axis">
            {nibble}
          </span>
        ))}
        {NIBBLES.map((rowLabel, row) => (
          <Fragment key={`r${rowLabel}`}>
            <span className="axis">{rowLabel}</span>
            {NIBBLES.map((columnLabel, column) => {
              const index = row * 16 + column
              const value = SBOX[index] as number
              const classes = ['sbox-cell']
              if (row === highlightRow && column === highlightColumn) classes.push('sbox-hit')
              if (onPick && !disabled) classes.push('sbox-cell-clickable')
              return (
                <button
                  key={`${rowLabel}${columnLabel}`}
                  type="button"
                  className={classes.join(' ')}
                  disabled={!onPick || disabled}
                  onClick={onPick ? () => onPick(value, index) : undefined}
                  title={`输入 0x${rowLabel}${columnLabel} → 输出 0x${toHex([value])}`}
                >
                  {toHex([value])}
                </button>
              )
            })}
          </Fragment>
        ))}
      </div>
    </div>
  )
}
