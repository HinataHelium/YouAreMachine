/** AES 章共用的 8 位十六进制「一个字」输入框（A4/A6/A7 原先各写一份）。 */

export function WordInput({
  label,
  value,
  onChange,
  onSubmit,
  placeholder = '00000000',
  previewHint = '8 位十六进制',
  ready,
}: {
  readonly label: string
  readonly value: string
  readonly onChange: (next: string) => void
  readonly onSubmit: () => void
  readonly placeholder?: string
  /** 未输入时预览区的占位文案 */
  readonly previewHint?: string
  /** 不传时默认「满 8 位十六进制」才可提交；传了则由调用方决定 */
  readonly ready?: boolean
}) {
  const clean = value
    .replace(/[^0-9a-fA-F]/g, '')
    .slice(0, 8)
    .toLowerCase()
  const groups = clean.match(/../g) ?? []
  return (
    <div className="word-input">
      <label className="hex-field">
        <span>{label}</span>
        <input
          className="hex-input hex-input-wide"
          value={clean}
          placeholder={placeholder}
          spellCheck={false}
          inputMode="text"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onSubmit()
          }}
        />
      </label>
      <span className="word-preview">{groups.length > 0 ? groups.join(' ') : previewHint}</span>
      <button
        type="button"
        className="btn btn-primary"
        onClick={onSubmit}
        disabled={ready === undefined ? clean.length !== 8 : !ready}
      >
        填入
      </button>
    </div>
  )
}
