import { toHex } from '../core/hex'
import { powerCycle } from '../domains/aes'

const NIBBLE_RANGE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

/**
 * 3^k 表。
 *
 * 它把"乘法群是循环群"这件事变成可以查的东西：任意非零元 a 都能写成 3 的某次幂，
 * 于是乘法变成指数加法、求逆变成 255 减指数。
 */
export function PowerTable({ base = 0x03 }: { base?: number }) {
  const cycle = powerCycle(base)
  return (
    <div className="power-table">
      <div className="power-head">
        {toHex([base])}
        <sup>k</sup> 表 · k = 0 … 254 · 底数 {toHex([base])}，阶 255
      </div>
      <div className="power-grid">
        {NIBBLE_RANGE.map((row) => (
          <PowerRow key={`row-${row}`} row={row} cycle={cycle} />
        ))}
      </div>
    </div>
  )
}

function PowerRow({ row, cycle }: { row: number; cycle: readonly number[] }) {
  return (
    <>
      <span className="power-index">{row * 16}</span>
      {NIBBLE_RANGE.map((column) => {
        const exponent = row * 16 + column
        const value = cycle[exponent]
        if (value === undefined) return <span key={`k-${exponent}`} className="power-cell" />
        return (
          <span
            key={`k-${exponent}`}
            className="power-cell"
            title={`3^${exponent} = 0x${toHex([value])}`}
          >
            {toHex([value])}
          </span>
        )
      })}
    </>
  )
}
