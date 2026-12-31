import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLevelNav } from './nav'

/** 短暂高亮一组格子，用于"刚变过"的动画提示 */
export function usePulses(): readonly [readonly number[], (cells: readonly number[]) => void] {
  const [pulses, setPulses] = useState<readonly number[]>([])
  const timer = useRef<number | null>(null)

  const fire = useCallback((cells: readonly number[]) => {
    setPulses(cells)
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setPulses([]), 420)
  }, [])

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  return [pulses, fire] as const
}

export function HexInput({
  value,
  onChange,
  onEnter,
  disabled,
  placeholder,
  autoFocus,
  label,
}: {
  value: string
  onChange: (next: string) => void
  onEnter?: () => void
  disabled?: boolean
  placeholder?: string
  autoFocus?: boolean
  label?: string
}) {
  const ref = useRef<HTMLInputElement>(null)

  // 选中格子后主动把焦点交给输入框，否则还要再点一次
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  return (
    <label className="hex-field">
      {label ? <span>{label}</span> : null}
      <input
        ref={ref}
        className="hex-input"
        value={value}
        disabled={disabled}
        placeholder={placeholder ?? '00'}
        spellCheck={false}
        inputMode="text"
        onChange={(event) => onChange(sanitizeHex(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onEnter?.()
        }}
      />
    </label>
  )
}

export function sanitizeHex(text: string): string {
  return text
    .replace(/[^0-9a-fA-F]/g, '')
    .slice(0, 2)
    .toLowerCase()
}

/** 随机关卡种子。只允许出现在 UI 层，核里一律用 Rng(seed)。 */
export function randomSeed(): string {
  return Math.random().toString(36).slice(2, 8)
}

export function Progress({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100)
  return (
    <div className="progress">
      <div className="progress-bar">
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <span className="progress-text">
        {done}/{total}
      </span>
    </div>
  )
}

export function Callout({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'error' | 'ok'
  title?: string
  children: ReactNode
}) {
  return (
    <div className={`callout callout-${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      {title ? <strong>{title}</strong> : null}
      <span>{children}</span>
    </div>
  )
}

export function Recap({
  rows,
  onReplay,
  onNew,
}: {
  rows: readonly { label: string; value: string }[]
  onReplay: () => void
  onNew: () => void
}) {
  const nav = useLevelNav()
  return (
    <div className="recap">
      <h3>通关</h3>
      <dl>
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="recap-actions">
        <button type="button" className="btn" onClick={onReplay}>
          再走一遍
        </button>
        <button type="button" className="btn" onClick={onNew}>
          换一题
        </button>
        {nav ? (
          <button type="button" className="btn" onClick={nav.home}>
            回主页
          </button>
        ) : null}
        {nav?.next ? (
          <button type="button" className="btn btn-primary" onClick={nav.next}>
            下一关 · {nav.nextLabel}
          </button>
        ) : null}
      </div>
    </div>
  )
}
