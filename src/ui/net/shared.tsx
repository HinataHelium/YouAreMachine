import { useState } from 'react'

export interface HexFieldSpec {
  readonly key: string
  readonly label: string
  readonly digits: number
  readonly placeholder?: string
}

/** 一组固定长度的十六进制输入框；提交时转成数字 */
export function HexForm({
  fields,
  button,
  onSubmit,
}: {
  readonly fields: readonly HexFieldSpec[]
  readonly button: string
  readonly onSubmit: (values: Record<string, number>) => boolean
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = fields.every((field) => (values[field.key] ?? '').length === field.digits)
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        const out: Record<string, number> = {}
        for (const field of fields) {
          out[field.key] = Number.parseInt(values[field.key] ?? '0', 16)
        }
        if (onSubmit(out)) setValues({})
      }}
    >
      {fields.map((field) => (
        <label key={field.key} className="hex-field">
          <span>{field.label}</span>
          <input
            className="hex-input hex-input-wide"
            value={values[field.key] ?? ''}
            placeholder={field.placeholder ?? '0'.repeat(field.digits)}
            spellCheck={false}
            inputMode="text"
            onChange={(event) =>
              setValues((prev) => ({
                ...prev,
                [field.key]: event.target.value
                  .replace(/[^0-9a-fA-F]/g, '')
                  .slice(0, field.digits)
                  .toLowerCase(),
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

export interface IntFieldSpec {
  readonly key: string
  readonly label: string
  readonly placeholder?: string
  readonly min?: number
}

/** 一组整数输入框；允许负数（sanIndex / 断链下标写 -1） */
export function IntForm({
  fields,
  button,
  onSubmit,
}: {
  readonly fields: readonly IntFieldSpec[]
  readonly button: string
  readonly onSubmit: (values: Record<string, number>) => boolean
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = fields.every((field) => /^-?\d+$/.test(values[field.key] ?? ''))
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        const out: Record<string, number> = {}
        for (const field of fields) {
          out[field.key] = Number.parseInt(values[field.key] ?? '0', 10)
        }
        if (onSubmit(out)) setValues({})
      }}
    >
      {fields.map((field) => (
        <label key={field.key} className="hex-field">
          <span>{field.label}</span>
          <input
            className="hex-input hex-input-wide"
            value={values[field.key] ?? ''}
            placeholder={field.placeholder ?? '0'}
            spellCheck={false}
            inputMode="numeric"
            onChange={(event) =>
              setValues((prev) => ({
                ...prev,
                [field.key]: event.target.value.replace(/[^0-9-]/g, '').slice(0, 6),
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
