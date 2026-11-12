/** 一段采样序列的波形图。y 轴自动缩放，零线在跨零时画出来。 */
export function WavePlot({
  samples,
  label,
  height = 96,
}: {
  readonly samples?: readonly number[]
  readonly label?: string
  readonly height?: number
}) {
  if (!samples || samples.length < 2) return null

  const width = 360
  const pad = 6
  const min = Math.min(...samples)
  const max = Math.max(...samples)
  const span = max - min || 1

  const points = samples
    .map((value, index) => {
      const x = pad + (index / (samples.length - 1)) * (width - 2 * pad)
      const y = height - pad - ((value - min) / span) * (height - 2 * pad)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  const zeroY = height - pad - ((0 - min) / span) * (height - 2 * pad)
  const showZero = min < 0 && max > 0

  return (
    <figure className="wave">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={label ?? '波形'}
        style={{ height }}
      >
        {showZero ? (
          <line x1={pad} x2={width - pad} y1={zeroY} y2={zeroY} className="wave-zero" />
        ) : null}
        <polyline points={points} className="wave-line" />
      </svg>
      {label ? <figcaption>{label}</figcaption> : null}
    </figure>
  )
}
