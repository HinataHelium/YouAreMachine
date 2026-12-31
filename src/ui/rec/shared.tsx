import { useState } from 'react'

export interface FloatFieldSpec {
  readonly key: string
  readonly label: string
  readonly placeholder?: string
}

/** 一组小数输入框；提交时解析成 number（误差由关卡机器判定） */
export function FloatForm({
  fields,
  button,
  onSubmit,
}: {
  readonly fields: readonly FloatFieldSpec[]
  readonly button: string
  readonly onSubmit: (values: Record<string, number>) => boolean
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = fields.every((field) => Number.isFinite(Number.parseFloat(values[field.key] ?? '')))
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        const out: Record<string, number> = {}
        for (const field of fields) {
          out[field.key] = Number.parseFloat(values[field.key] ?? '0')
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
            placeholder={field.placeholder ?? '0.0'}
            spellCheck={false}
            inputMode="decimal"
            onChange={(event) =>
              setValues((prev) => ({
                ...prev,
                [field.key]: event.target.value.replace(/[^0-9.+-]/g, ''),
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

export function RatingTable({
  ratings,
  highlightRow,
  highlightCol,
}: {
  readonly ratings: readonly (readonly number[])[]
  readonly highlightRow: number
  readonly highlightCol: number
}) {
  const columns = indexed(ratings[0] ?? [])
  return (
    <table className="sig-table">
      <thead>
        <tr>
          <th>用户 \ 物品</th>
          {columns.map((column) => (
            <th key={`col-${column.key}`}>i{column.at}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ratings.map((row) => {
          const u = ratings.indexOf(row)
          return (
            <tr key={`row-${row.join('-')}`}>
              <td>{u === highlightRow ? `u${u}（目标）` : `u${u}`}</td>
              {indexed(row).map((cell) => (
                <td key={`cell-${cell.key}`}>
                  {u === highlightRow && cell.at === highlightCol ? (
                    <strong>?</strong>
                  ) : cell.value === 0 ? (
                    '·'
                  ) : (
                    cell.value
                  )}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function indexed<T>(
  values: readonly T[],
): readonly { readonly key: string; readonly at: number; readonly value: T }[] {
  return values.map((value, at) => ({ key: `${at}:${String(value)}`, at, value }))
}
