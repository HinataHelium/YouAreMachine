import { toHex } from '../core/hex'
import { bitsOf } from '../domains/aes'

const BIT_POSITIONS = [0, 1, 2, 3, 4, 5, 6, 7]

export interface BitOperand {
  readonly label: string
  readonly value: number
}

/**
 * 按位异或面板。
 *
 * 异或是最容易被"心算"糊弄过去的操作，所以这里把操作数拆成 8 列比特对齐摆开，
 * 让"逐位、不进位"这件事变成可以看见的。
 */
export function BitXor({
  a,
  b,
  guess = null,
  reveal = false,
}: {
  a: number
  b: number
  guess?: number | null
  reveal?: boolean
}) {
  return (
    <BitStack
      rows={[
        { label: 'a', value: a },
        { label: '⊕', value: b },
      ]}
      guess={guess}
      reveal={reveal}
    />
  )
}

/** 任意多个操作数的逐位异或，用于 S-box 的仿射变换（6 个操作数） */
export function BitStack({
  rows,
  guess = null,
  reveal = false,
  showCounts = false,
}: {
  rows: readonly BitOperand[]
  guess?: number | null
  reveal?: boolean
  /** 显示每列 1 的个数：奇数为 1，偶数为 0，比逐行口算省力 */
  showCounts?: boolean
}) {
  const result = rows.reduce((acc, row) => acc ^ row.value, 0)
  const shown = reveal ? result : guess

  return (
    <div className="bitxor">
      {rows.map((row) => (
        <BitRow key={row.label} label={row.label} value={row.value} bits={bitsOf(row.value)} />
      ))}
      {showCounts ? <CountRow rows={rows} /> : null}
      <div className="bitxor-rule" />
      <BitRow
        label="="
        value={shown}
        bits={shown === null ? null : bitsOf(shown)}
        tone={reveal ? 'reveal' : 'guess'}
      />
    </div>
  )
}

function CountRow({ rows }: { rows: readonly BitOperand[] }) {
  return (
    <div className="bitxor-row">
      <span className="bitxor-label">1 的个数</span>
      <code className="bitxor-hex" />
      <span className="bitxor-bits">
        {BIT_POSITIONS.map((position) => {
          const count = rows.reduce((sum, row) => sum + ((row.value >> (7 - position)) & 1), 0)
          return (
            <span
              key={position}
              className={count % 2 === 1 ? 'bit bit-on bit-count' : 'bit bit-count'}
            >
              {count}
            </span>
          )
        })}
      </span>
    </div>
  )
}

export function BitRow({
  label,
  value,
  bits,
  tone,
}: {
  label: string
  value: number | null
  bits: number[] | null
  tone?: 'reveal' | 'guess'
}) {
  return (
    <div className="bitxor-row">
      <span className="bitxor-label">{label}</span>
      <code className="bitxor-hex">{value === null ? '??' : toHex([value])}</code>
      <span className="bitxor-bits">
        {BIT_POSITIONS.map((position) => {
          const bit = bits ? (bits[position] as number) : null
          const classes = ['bit']
          if (bit === 1) classes.push('bit-on')
          if (bit === null) classes.push('bit-unknown')
          if (tone === 'reveal' && bit === 1) classes.push('bit-mark')
          return (
            <span key={position} className={classes.join(' ')}>
              {bit === null ? '?' : bit}
            </span>
          )
        })}
      </span>
    </div>
  )
}

/** 比特权重表头，帮玩家建立 128→1 的方位感 */
export function BitHeader() {
  return (
    <div className="bitxor-row bitxor-head">
      <span className="bitxor-label" />
      <code className="bitxor-hex">hex</code>
      <span className="bitxor-bits">
        {[7, 6, 5, 4, 3, 2, 1, 0].map((position) => (
          <span key={position} className="bit bit-weight">
            {position}
          </span>
        ))}
      </span>
    </div>
  )
}
