/**
 * 频谱柱状图。
 *
 * 线性幅度适合看"有几根谱线"，dB 适合看"旁瓣压到多低"。
 * 两种都用同一组真实 FFT 数据，不做归一化以外的修饰。
 */

export interface SpectrumProps {
  readonly magnitudes: readonly number[]
  readonly binHz?: number
  readonly highlight?: number | null
  readonly onPick?: (bin: number) => void
  readonly caption?: string
  readonly height?: number
  readonly db?: boolean
}

export function Spectrum({
  magnitudes,
  binHz,
  highlight = null,
  onPick,
  caption,
  height = 160,
  db = false,
}: SpectrumProps) {
  const peak = Math.max(...magnitudes.map((value) => Math.abs(value)), 1e-9)
  const rows = magnitudes.map((value, bin) => {
    let ratio: number
    if (!db) {
      ratio = Math.abs(value) / peak
    } else {
      const relative = Math.max(Math.abs(value) / peak, 1e-4)
      ratio = Math.max(0, (20 * Math.log10(relative) + 60) / 60)
    }
    return {
      id: `bin-${bin}`,
      bin,
      value,
      ratio,
      title: `${bin}${binHz ? ` (${(bin * binHz).toFixed(2)} Hz)` : ''}: ${value.toFixed(3)}`,
      style: { height: `${Math.max(ratio * 100, 1)}%` },
    }
  })
  const lastBin = magnitudes.length - 1

  return (
    <div className="sig-spectrum">
      <div className="sig-spectrum-bars" style={{ height }}>
        {rows.map((row) => {
          if (onPick) {
            return (
              <button
                key={row.id}
                type="button"
                className={highlight === row.bin ? 'sig-bar is-picked' : 'sig-bar'}
                style={row.style}
                title={row.title}
                aria-label={row.title}
                onClick={() => onPick(row.bin)}
              />
            )
          }
          return (
            <span
              key={row.id}
              className={highlight === row.bin ? 'sig-bar is-picked' : 'sig-bar'}
              style={row.style}
              title={row.title}
            />
          )
        })}
      </div>
      <div className="sig-spectrum-axis">
        <span>0</span>
        <span>
          {binHz ? `${(binHz * (lastBin / 2)).toFixed(0)} Hz` : `bin ${Math.round(lastBin / 2)}`}
        </span>
        <span>{binHz ? `${(binHz * lastBin).toFixed(0)} Hz` : `bin ${lastBin}`}</span>
      </div>
      {caption ? <p className="sig-spectrum-caption">{caption}</p> : null}
    </div>
  )
}
