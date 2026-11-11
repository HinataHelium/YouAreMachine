import type { CSSProperties } from 'react'
import { toHex } from '../core/hex'

export interface ShiftAnim {
  readonly row: number
  readonly offset: number
  readonly from: readonly number[]
}

/**
 * ShiftRows 的专用舞台。
 *
 * 每一行是一条 8 格的长条：真实内容 4 格 + 同样的 4 格副本。
 * 左移 k 格时，把整条向左平移 k 格的距离 —— 左边滑出去的正好从右边接上，
 * 到位的画面与被移位的行一模一样，于是动画结束可以直接切回静态渲染，无缝。
 *
 * 用 12.5% 而不是像素：8 格长条宽 200%，一格就是长条的 12.5%，也就是可视区的 25%。
 * 这样无论屏幕多宽，位移量都精确等于 k 格。
 */
export function ShiftBoard({
  cells,
  selected,
  done,
  anim,
  onPick,
  onAnimationEnd,
}: {
  cells: readonly number[]
  selected: number | null
  done: readonly number[]
  anim: ShiftAnim | null
  onPick: (row: number) => void
  onAnimationEnd: () => void
}) {
  return (
    <div className="shift-board">
      {[0, 1, 2, 3].map((row) => {
        const animating = anim?.row === row
        const source = animating
          ? [...(anim.from as readonly number[]), ...(anim.from as readonly number[])]
          : rowValues(cells, row)
        // 每格带一个稳定的 id，避免用数组下标当 key
        const items = source.map((value, index) => ({ id: `${row}-${index}`, value }))

        const classes = ['shift-row']
        if (selected === row) classes.push('is-selected')
        if (done.includes(row)) classes.push('is-done')

        return (
          <div key={row} className={classes.join(' ')}>
            <span className="axis shift-label">r{row}</span>
            <div className="shift-viewport">
              <div
                className={`shift-strip ${animating ? 'is-animating' : 'is-static'}`}
                style={
                  animating
                    ? ({ '--slide': `-${anim.offset * 12.5}%` } as CSSProperties)
                    : undefined
                }
                onAnimationEnd={animating ? onAnimationEnd : undefined}
              >
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="shift-cell"
                    onClick={() => onPick(row)}
                    title={done.includes(row) ? '这一行已经移过了' : `点我选中第 ${row} 行`}
                  >
                    {toHex([item.value])}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function rowValues(cells: readonly number[], row: number): number[] {
  return [0, 1, 2, 3].map((column) => cells[row + 4 * column] as number)
}
