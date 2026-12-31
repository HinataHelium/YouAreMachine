import { useEffect, useRef, useState } from 'react'

export interface ListFieldSpec {
  readonly key: string
  readonly label: string
  readonly placeholder?: string
}

function parseInts(text: string): number[] {
  return (text.match(/\d+/g) ?? []).map((part) => Number.parseInt(part, 10))
}

/** 一组「整数列表」输入框（空格/逗号分隔）；提交时解析成 number[] */
export function ListForm({
  fields,
  button,
  onSubmit,
}: {
  readonly fields: readonly ListFieldSpec[]
  readonly button: string
  readonly onSubmit: (values: Record<string, number[]>) => boolean
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = fields.every((field) => parseInts(values[field.key] ?? '').length > 0)
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        const out: Record<string, number[]> = {}
        for (const field of fields) out[field.key] = parseInts(values[field.key] ?? '')
        if (onSubmit(out)) setValues({})
      }}
    >
      {fields.map((field) => (
        <label key={field.key} className="hex-field">
          <span>{field.label}</span>
          <input
            className="hex-input hex-input-wide"
            value={values[field.key] ?? ''}
            placeholder={field.placeholder ?? '例如 0 2 5'}
            spellCheck={false}
            inputMode="text"
            onChange={(event) =>
              setValues((prev) => ({
                ...prev,
                [field.key]: event.target.value.replace(/[^0-9,\s]/g, ''),
              }))
            }
          />
        </label>
      ))}
      <button type="submit" className="btn btn-primary" disabled={!ready}>
        {button}
      </button>
    </form>
  )
}

export function ListInput({
  label,
  placeholder,
  button = '写入',
  onSubmit,
  autoFocus = false,
}: {
  readonly label: string
  readonly placeholder?: string
  readonly button?: string
  readonly onSubmit: (values: readonly number[]) => void
  readonly autoFocus?: boolean
}) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])
  const values = parseInts(text)
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (values.length === 0) return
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
          placeholder={placeholder ?? '空格或逗号分隔'}
          spellCheck={false}
          inputMode="text"
          onChange={(event) => setText(event.target.value.replace(/[^0-9,\s]/g, ''))}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={values.length === 0}>
        {button}
      </button>
    </form>
  )
}

/** 自由文本输入（token 流 / RPN / 栈值共用），charset 限定可输入字符 */
export function TokenForm({
  label,
  placeholder,
  button,
  charset,
  onSubmit,
  autoFocus = false,
}: {
  readonly label: string
  readonly placeholder?: string
  readonly button: string
  /** 允许保留的字符正则（如 [0-9+\-()*\s] 或 [0-9,\s]） */
  readonly charset: string
  readonly onSubmit: (text: string) => boolean
  readonly autoFocus?: boolean
}) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])
  const re = new RegExp(charset, 'g')
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim().length === 0) return
        if (onSubmit(text)) setText('')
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
          onChange={(event) => setText(event.target.value.match(re)?.join('') ?? '')}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={text.trim().length === 0}>
        {button}
      </button>
    </form>
  )
}

export function indexed<T>(
  values: readonly T[],
): readonly { readonly key: string; readonly at: number; readonly value: T }[] {
  return values.map((value, at) => ({ key: `${at}:${String(value)}`, at, value }))
}
