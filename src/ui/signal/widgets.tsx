/** 信号关卡共用的小控件：步进器、选项、位开关、量化梯、延迟线、复平面。 */

import { type MouseEvent, useState } from 'react'
import { clamp } from '../../domains/dsp'
import { pointerToBox } from './pointer'

/** 数值输入：玩家自己把结果写出来（整数用 decimal=false，小数用 decimal=true） */
export function NumberField({
  label,
  placeholder,
  button,
  onSubmit,
  disabled = false,
  decimal = false,
}: {
  readonly label: string
  readonly placeholder?: string
  readonly button: string
  readonly onSubmit: (value: number) => void
  readonly disabled?: boolean
  readonly decimal?: boolean
}) {
  const [text, setText] = useState('')
  const parsed = decimal ? Number.parseFloat(text) : Number.parseInt(text, 10)
  const ready = Number.isFinite(parsed)
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready || disabled) return
        onSubmit(parsed)
        setText('')
      }}
    >
      <label className="hex-field">
        <span>{label}</span>
        <input
          className="hex-input hex-input-wide"
          value={text}
          placeholder={placeholder ?? (decimal ? '0.0' : '0')}
          spellCheck={false}
          inputMode={decimal ? 'decimal' : 'numeric'}
          disabled={disabled}
          onChange={(event) =>
            setText(event.target.value.replace(decimal ? /[^0-9.+-]/g : /[^0-9-]/g, ''))
          }
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!ready || disabled}>
        {button}
      </button>
    </form>
  )
}

/** 整数序列输入：空白或逗号分隔，例如位反转顺序「0 2 1 3」 */
export function NumberListField({
  label,
  placeholder,
  button,
  onSubmit,
  disabled = false,
}: {
  readonly label: string
  readonly placeholder?: string
  readonly button: string
  readonly onSubmit: (values: readonly number[]) => void
  readonly disabled?: boolean
}) {
  const [text, setText] = useState('')
  const values = (text.match(/-?\d+/g) ?? []).map((part) => Number.parseInt(part, 10))
  const ready = values.length > 0
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready || disabled) return
        onSubmit(values)
        setText('')
      }}
    >
      <label className="hex-field">
        <span>{label}</span>
        <input
          className="hex-input hex-input-wide"
          value={text}
          placeholder={placeholder}
          spellCheck={false}
          inputMode="text"
          disabled={disabled}
          onChange={(event) => setText(event.target.value.replace(/[^0-9,\s-]/g, ''))}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!ready || disabled}>
        {button}
      </button>
    </form>
  )
}

/** 小数序列输入：空白或逗号分隔，例如对数能量「5.49 6.24 ...」 */
export function FloatListField({
  label,
  placeholder,
  button,
  onSubmit,
  disabled = false,
}: {
  readonly label: string
  readonly placeholder?: string
  readonly button: string
  readonly onSubmit: (values: readonly number[]) => void
  readonly disabled?: boolean
}) {
  const [text, setText] = useState('')
  const values = (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map((part) => Number.parseFloat(part))
  const ready = values.length > 0
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready || disabled) return
        onSubmit(values)
        setText('')
      }}
    >
      <label className="hex-field">
        <span>{label}</span>
        <input
          className="hex-input hex-input-wide"
          value={text}
          placeholder={placeholder}
          spellCheck={false}
          inputMode="decimal"
          disabled={disabled}
          onChange={(event) => setText(event.target.value.replace(/[^0-9.,\s-]/g, ''))}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!ready || disabled}>
        {button}
      </button>
    </form>
  )
}

export function Stepper({
  label,
  value,
  onChange,
  min = -16,
  max = 16,
  step = 1,
  digits = 0,
  disabled = false,
}: {
  readonly label?: string
  readonly value: number
  readonly onChange: (value: number) => void
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly digits?: number
  readonly disabled?: boolean
}) {
  return (
    <div className="sig-stepper">
      {label ? <span className="sig-stepper-label">{label}</span> : null}
      <div className="sig-stepper-body">
        <button
          type="button"
          className="sig-step-btn"
          disabled={disabled || value <= min}
          onClick={() => onChange(clamp(value - step, min, max))}
          aria-label={`${label ?? '值'} 减`}
        >
          −
        </button>
        <span className="sig-stepper-value">{value.toFixed(digits)}</span>
        <button
          type="button"
          className="sig-step-btn"
          disabled={disabled || value >= max}
          onClick={() => onChange(clamp(value + step, min, max))}
          aria-label={`${label ?? '值'} 加`}
        >
          +
        </button>
      </div>
    </div>
  )
}

export interface Choice<T> {
  readonly value: T
  readonly label: string
  readonly hint?: string
}

export function ChoiceButtons<T>({
  label,
  choices,
  value,
  onPick,
  disabled = false,
}: {
  readonly label?: string
  readonly choices: readonly Choice<T>[]
  readonly value?: T | null
  readonly onPick: (value: T) => void
  readonly disabled?: boolean
}) {
  return (
    <div className="sig-choice">
      {label ? <span className="sig-choice-label">{label}</span> : null}
      <div className="sig-choice-row">
        {choices.map((choice) => (
          <button
            key={String(choice.value)}
            type="button"
            className={value === choice.value ? 'btn is-active' : 'btn'}
            onClick={() => onPick(choice.value)}
            disabled={disabled}
            title={choice.hint}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export interface BitCell {
  readonly id: string
  readonly value: boolean
}

export function BitToggles({
  bits,
  onToggle,
  disabled = false,
}: {
  readonly bits: readonly BitCell[]
  readonly onToggle: (id: string) => void
  readonly disabled?: boolean
}) {
  return (
    <div className="sig-bits">
      {bits.map((bit) => (
        <button
          key={bit.id}
          type="button"
          className={bit.value ? 'sig-bit is-on' : 'sig-bit'}
          onClick={() => onToggle(bit.id)}
          disabled={disabled}
          aria-label={`${bit.id}，当前 ${bit.value ? 1 : 0}`}
        >
          {bit.value ? '1' : '0'}
        </button>
      ))}
    </div>
  )
}

export function LevelLadder({
  bits,
  selected,
  onPick,
  disabled = false,
}: {
  readonly bits: number
  readonly selected: number | null
  readonly onPick: (code: number) => void
  readonly disabled?: boolean
}) {
  const levels = 2 ** bits
  const size = 1 / levels
  const codes = Array.from({ length: levels }, (_, index) => levels - 1 - index)
  return (
    <div className="sig-ladder" style={{ height: 260 }}>
      {codes.map((code) => (
        <button
          key={`level-${code}`}
          type="button"
          className={selected === code ? 'sig-level is-picked' : 'sig-level'}
          onClick={() => onPick(code)}
          disabled={disabled}
          title={`第 ${code} 档：${(code * size).toFixed(3)} – ${((code + 1) * size).toFixed(3)}`}
        >
          <span className="sig-level-code">{code}</span>
          <span className="sig-level-range">
            {(code * size).toFixed(2)}–{((code + 1) * size).toFixed(2)}
          </span>
        </button>
      ))}
    </div>
  )
}

export interface DelayCell {
  readonly id: string
  readonly label: string
  readonly value: number
  readonly coefficient: number
  readonly product: number | null
  readonly tapped: boolean
}

export function DelayLine({
  cells,
  onTap,
  sum,
  caption,
}: {
  readonly cells: readonly DelayCell[]
  readonly onTap?: (id: string) => void
  readonly sum?: number | null
  readonly caption?: string
}) {
  return (
    <div className="sig-delay">
      <div className="sig-delay-cells">
        {cells.map((cell) => {
          const body = (
            <>
              <span className="sig-delay-label">{cell.label}</span>
              <span className="sig-delay-value">{formatNumber(cell.value)}</span>
              <span className="sig-delay-coeff">×{formatNumber(cell.coefficient)}</span>
              <span className="sig-delay-product">
                {cell.product === null ? '?' : `= ${formatNumber(cell.product)}`}
              </span>
            </>
          )
          if (!onTap) {
            return (
              <div
                key={cell.id}
                className={cell.tapped ? 'sig-delay-cell is-tapped' : 'sig-delay-cell'}
              >
                {body}
              </div>
            )
          }
          return (
            <button
              key={cell.id}
              type="button"
              className={cell.tapped ? 'sig-delay-cell is-tapped' : 'sig-delay-cell'}
              onClick={() => onTap(cell.id)}
              disabled={cell.tapped}
            >
              {body}
            </button>
          )
        })}
        <div className="sig-delay-sum">
          <span className="sig-delay-label">Σ</span>
          <span className="sig-delay-value">
            {sum === undefined || sum === null ? '你算' : formatNumber(sum)}
          </span>
        </div>
      </div>
      {caption ? <p className="sig-delay-caption">{caption}</p> : null}
    </div>
  )
}

export interface PlanePoint {
  readonly re: number
  readonly im: number
  readonly label?: string
  readonly tone?: string
}

export function ComplexPlane({
  points,
  vectors = [],
  range = 12,
  onPick,
  snap = 1,
  height = 320,
  caption,
  ariaLabel,
}: {
  readonly points: readonly PlanePoint[]
  readonly vectors?: readonly PlanePoint[]
  readonly range?: number
  readonly onPick?: (re: number, im: number) => void
  readonly snap?: number
  readonly height?: number
  readonly caption?: string
  readonly ariaLabel?: string
}) {
  const width = height
  const pad = 22
  const inner = width - pad * 2
  const sx = (re: number) => pad + ((re + range) / (range * 2)) * inner
  const sy = (im: number) => pad + ((range - im) / (range * 2)) * inner
  const gridStep = range > 8 ? 2 : 1
  const ticks: number[] = []
  for (let tick = -range; tick <= range; tick += gridStep) {
    if (Math.abs(tick) <= range) ticks.push(tick)
  }

  function handlePick(event: MouseEvent<HTMLButtonElement>) {
    if (!onPick) return
    const rect = event.currentTarget.getBoundingClientRect()
    const { u, v } = pointerToBox(event.clientX, event.clientY, rect, width, width, {
      left: pad,
      top: pad,
      right: pad,
      bottom: pad,
    })
    let re = -range + u * range * 2
    let im = range - v * range * 2
    re = Math.round(re / snap) * snap
    im = Math.round(im / snap) * snap
    onPick(clamp(re, -range, range), clamp(im, -range, range))
  }

  const content = (
    <>
      {ticks.map((tick) => (
        <line
          key={`cx-${tick}`}
          x1={sx(tick)}
          x2={sx(tick)}
          y1={pad}
          y2={width - pad}
          className="sig-grid"
        />
      ))}
      {ticks.map((tick) => (
        <line
          key={`cy-${tick}`}
          x1={pad}
          x2={width - pad}
          y1={sy(tick)}
          y2={sy(tick)}
          className="sig-grid"
        />
      ))}
      <circle cx={sx(0)} cy={sy(0)} r={inner / (2 * range)} className="sig-unit-circle" />
      <line x1={pad} x2={width - pad} y1={sy(0)} y2={sy(0)} className="sig-axis" />
      <line x1={sx(0)} x2={sx(0)} y1={pad} y2={width - pad} className="sig-axis" />
      <text x={width - pad} y={sy(0) - 6} className="sig-axis-title">
        Re
      </text>
      <text x={sx(0) + 6} y={pad + 10} className="sig-axis-title">
        Im
      </text>

      {vectors.map((vector) => (
        <g
          key={`vector-${vector.label ?? ''}-${vector.re}-${vector.im}`}
          className={`sig-vector is-${vector.tone ?? 'main'}`}
        >
          <line x1={sx(0)} y1={sy(0)} x2={sx(vector.re)} y2={sy(vector.im)} />
          <circle cx={sx(vector.re)} cy={sy(vector.im)} r={3} />
          {vector.label ? (
            <text x={sx(vector.re) + 5} y={sy(vector.im) - 5} className="sig-marker-label">
              {vector.label}
            </text>
          ) : null}
        </g>
      ))}

      {points.map((point) => (
        <g
          key={`point-${point.label ?? ''}-${point.re}-${point.im}`}
          className={`sig-plane-point is-${point.tone ?? 'main'}`}
        >
          <circle cx={sx(point.re)} cy={sy(point.im)} r={4.2} />
          {point.label ? (
            <text x={sx(point.re) + 6} y={sy(point.im) - 6} className="sig-marker-label">
              {point.label}
            </text>
          ) : null}
        </g>
      ))}
    </>
  )

  if (onPick) {
    return (
      <div className="sig-plane">
        <button
          type="button"
          className="sig-plane-button"
          onClick={handlePick}
          aria-label={ariaLabel ?? '可点击的复平面'}
        >
          <svg viewBox={`0 0 ${width} ${width}`} style={{ width: height, height }} role="img">
            <title>{ariaLabel ?? '可点击的复平面'}</title>
            {content}
          </svg>
        </button>
        {caption ? <p className="sig-scope-caption">{caption}</p> : null}
      </div>
    )
  }

  return (
    <figure className="sig-plane">
      <svg
        viewBox={`0 0 ${width} ${width}`}
        style={{ width: height, height }}
        role="img"
        aria-label={ariaLabel ?? '复平面'}
      >
        <title>{ariaLabel ?? '复平面'}</title>
        {content}
      </svg>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  )
}

export function ComplexStepper({
  label,
  re,
  im,
  onChange,
  min = -16,
  max = 16,
}: {
  readonly label: string
  readonly re: number
  readonly im: number
  readonly onChange: (re: number, im: number) => void
  readonly min?: number
  readonly max?: number
}) {
  return (
    <div className="sig-complex">
      <span className="sig-complex-label">{label}</span>
      <div className="sig-complex-body">
        <Stepper
          label="实部"
          value={re}
          onChange={(value) => onChange(value, im)}
          min={min}
          max={max}
        />
        <Stepper
          label="虚部"
          value={im}
          onChange={(value) => onChange(re, value)}
          min={min}
          max={max}
        />
      </div>
    </div>
  )
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '—'
  const rounded = Number(value.toFixed(2))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}
