import { toHex } from '../core/hex'
import { bitsOf } from '../domains/aes'

/**
 * 按位异或面板。
 *
 * 异或是最容易被"心算"糊弄过去的操作，所以这里把两个操作数拆成 8 列比特对齐摆开，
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
  /** 玩家当前输入的值，会实时显示成比特 */
  guess?: number | null
  /** 引导模式下直接给出答案行 */
  reveal?: boolean
}) {
  const aBits = bitsOf(a)
  const bBits = bitsOf(b)
  const result = a ^ b
  const shown = reveal ? result : guess
  const shownBits = shown === null ? null : bitsOf(shown)

  return (
    <div className="bitxor">
      <BitRow label="a" value={a} bits={aBits} />
      <BitRow label="⊕" value={b} bits={bBits} />
      <div className="bitxor-rule" />
      <BitRow
        label="="
        value={shown}
        bits={shownBits}
        tone={reveal ? 'reveal' : 'guess'}
        marks={
          shownBits === null
            ? null
            : aBits.map((bit, index) => (bit ^ (bBits[index] as number)) === 1)
        }
      />
    </div>
  )
}

const BIT_POSITIONS = [0, 1, 2, 3, 4, 5, 6, 7]

export function BitRow({
  label,
  value,
  bits,
  tone,
  marks,
}: {
  label: string
  value: number | null
  bits: number[] | null
  tone?: 'reveal' | 'guess'
  marks?: boolean[] | null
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
          if (marks?.[position] && tone === 'reveal') classes.push('bit-mark')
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

/** 比特权重表头，放在面板上方，帮玩家建立 128→1 的方位感 */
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
