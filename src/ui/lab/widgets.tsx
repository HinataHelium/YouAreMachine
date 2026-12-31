/**
 * C / P 章共用的机器仪表部件：32 位字矩阵、寄存器、位线、十六进制输入。
 * 全部是受控组件，只吃 props，不持有游戏状态。
 */

import { useEffect, useRef, useState } from 'react'
import { CONSTANTS, hex32 } from '../../domains/chacha'

/** 16 个 32-bit 字的来源标签 */
export function wordOrigin(index: number): string {
  if (index < 4) return '常量'
  if (index < 12) return '密钥'
  if (index === 12) return 'counter'
  return 'nonce'
}

export function WordGrid({
  words,
  active = [],
  changed = [],
  filled,
  onPick,
}: {
  readonly words: readonly (number | null)[]
  readonly active?: readonly number[]
  readonly changed?: readonly number[]
  readonly filled?: readonly boolean[]
  readonly onPick?: (index: number) => void
}) {
  return (
    <div className="lab-word-grid">
      {[0, 1, 2, 3].map((col) => (
        <div key={`col-${col}`} className="lab-word-col">
          <span className="lab-word-col-label">列 {col}</span>
          {[0, 1, 2, 3].map((row) => {
            const index = row * 4 + col
            const value = words[index] ?? null
            const isActive = active.includes(index)
            const isChanged = changed.includes(index)
            const isFilled = filled ? (filled[index] ?? false) : value !== null
            const className = [
              'lab-word-cell',
              isActive ? 'is-active' : '',
              isChanged ? 'is-changed' : '',
              isFilled ? 'is-filled' : 'is-empty',
            ]
              .filter(Boolean)
              .join(' ')
            const content = (
              <>
                <span className="lab-word-index">c{index}</span>
                <code>{value === null ? '────────' : hex32(value)}</code>
                <span className="lab-word-origin">{wordOrigin(index)}</span>
              </>
            )
            return onPick ? (
              <button
                key={`c-${index}`}
                type="button"
                className={className}
                onClick={() => onPick(index)}
              >
                {content}
              </button>
            ) : (
              <div key={`c-${index}`} className={className}>
                {content}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** 4 个 32 位寄存器 + 进位提示 */
export function RegisterFile({
  regs,
  active,
  carries,
}: {
  readonly regs: readonly { readonly name: string; readonly value: number }[]
  readonly active?: readonly string[]
  readonly carries?: readonly string[]
}) {
  return (
    <div className="lab-regs">
      {regs.map((reg) => (
        <div key={reg.name} className={`lab-reg ${active?.includes(reg.name) ? 'is-active' : ''}`}>
          <span className="lab-reg-name">{reg.name}</span>
          <code>{hex32(reg.value)}</code>
          {carries?.includes(reg.name) ? <span className="lab-reg-flag">进位</span> : null}
        </div>
      ))}
    </div>
  )
}

/** 32 条位线：高亮相对上一值翻转的位 */
export function BitLane({
  value,
  previous,
  mask,
  onPick,
}: {
  readonly value: number
  readonly previous?: number
  readonly mask?: number
  readonly onPick?: (bit: number) => void
}) {
  const v = value >>> 0
  const prev = previous
  const bits = [
    31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7,
    6, 5, 4, 3, 2, 1, 0,
  ]
  return (
    <div className="lab-bitlane">
      {bits.map((bit) => {
        const one = ((v >>> bit) & 1) === 1
        const flipped = prev !== undefined && (((v ^ prev) >>> bit) & 1) === 1
        const masked = mask !== undefined && ((mask >>> bit) & 1) === 1
        const className = [
          'lab-bit',
          one ? 'is-one' : 'is-zero',
          flipped ? 'is-flipped' : '',
          masked ? 'is-masked' : '',
        ]
          .filter(Boolean)
          .join(' ')
        const content = (
          <>
            <span className="lab-bit-index">{bit}</span>
            <b>{one ? 1 : 0}</b>
          </>
        )
        return onPick ? (
          <button
            key={`bit-${bit}`}
            type="button"
            className={className}
            onClick={() => onPick(bit)}
          >
            {content}
          </button>
        ) : (
          <div key={`bit-${bit}`} className={className}>
            {content}
          </div>
        )
      })}
    </div>
  )
}

/** 4 字节来源带，显示小端权重 */
export function ByteRibbon({
  bytes,
  label,
}: {
  readonly bytes: readonly number[]
  readonly label?: string
}) {
  return (
    <div className="lab-byte-ribbon">
      {label ? <span className="lab-byte-label">{label}</span> : null}
      {[0, 1, 2, 3].map((index) => {
        const byte = bytes[index]
        if (byte === undefined) return null
        return (
          <div key={`b-${index}`} className="lab-byte">
            <span>b{index}</span>
            <code>{(byte as number).toString(16).padStart(2, '0')}</code>
            <small>≪ {index * 8}</small>
          </div>
        )
      })}
    </div>
  )
}

/** 整数序列输入：空格整理成下标序列，回车即提交（C2 一组 4 个下标用） */
export function NumberListInput({
  onSubmit,
  label,
  placeholder = '四个 0–15 的整数',
  disabled = false,
  autoFocus = false,
}: {
  readonly onSubmit: (values: readonly number[]) => void
  readonly label: string
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly autoFocus?: boolean
}) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])
  const values = (text.match(/-?\d+/g) ?? []).map((part) => Number.parseInt(part, 10))
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (values.length === 0 || disabled) return
        onSubmit(values)
        setText('')
      }}
    >
      <label className="hex-field">
        <span>{label}</span>
        <input
          ref={ref}
          className="hex-input hex-input-wide"
          value={text}
          placeholder={placeholder}
          spellCheck={false}
          inputMode="text"
          disabled={disabled}
          onChange={(event) => setText(event.target.value.replace(/[^0-9,\s-]/g, ''))}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={values.length === 0 || disabled}>
        写入这一组
      </button>
    </form>
  )
}

/** 8 位十六进制输入，回车即提交 */
export function Hex32Input({
  onSubmit,
  label,
  placeholder = '00000000',
  disabled = false,
  autoFocus = false,
}: {
  readonly onSubmit: (value: number) => void
  readonly label: string
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly autoFocus?: boolean
}) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  const ready = text.length === 8
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready || disabled) return
        onSubmit(Number.parseInt(text, 16) >>> 0)
        setText('')
      }}
    >
      <label className="hex-field">
        <span>{label}</span>
        <input
          ref={ref}
          className="hex-input hex-input-wide"
          value={text}
          placeholder={placeholder}
          spellCheck={false}
          inputMode="text"
          disabled={disabled}
          onChange={(event) =>
            setText(
              event.target.value
                .replace(/[^0-9a-fA-F]/g, '')
                .slice(0, 8)
                .toLowerCase(),
            )
          }
        />
      </label>
      <span className="word-preview">{ready ? `0x${text}` : '8 位十六进制'}</span>
      <button type="submit" className="btn btn-primary" disabled={!ready || disabled}>
        写入
      </button>
    </form>
  )
}

/** 常量四字来源（C0 装配台用） */
export function constantSource(slot: number): { readonly label: string; readonly bytes: number[] } {
  const text = 'expand 32-byte k'
  const offset = slot * 4
  const bytes = Array.from({ length: 4 }, (_, i) => text.charCodeAt(offset + i))
  return { label: `"${text.slice(offset, offset + 4)}"`, bytes }
}

export { CONSTANTS }
