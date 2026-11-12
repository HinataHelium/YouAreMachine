import { Fragment, useState } from 'react'
import {
  A8_SCHEDULE,
  type A8BlockStep,
  type A8Mode,
  type A8State,
  a8Modes,
  ctrKeystream,
  distinctBlocks,
  duplicateFlags,
  encryptCtr,
  expectedValues,
  MODE_TITLE,
  modeCipher,
  QUESTIONS,
  SPOT_BYTES,
  sliceBlock,
  TOTAL_BLOCKS,
  xorBytes,
} from '../chapters/a8-modes'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'modes-one'
const COLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
const ROWS = COLS

export function A8Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState(() => a8Modes.init(START_SEED, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const step = A8_SCHEDULE[state.index]
  const solved = state.finished
  const parsed = parseQuad(text)

  function run(op: Parameters<typeof a8Modes.step>[1]) {
    const result = a8Modes.step(state, op)
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
  }

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a8Modes.init(nextSeed, ASSIST_GUIDED))
    setText('')
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A8</p>
          <h2>分组模式</h2>
          <p className="hint">
            分组密码只会加密 16 个字节。三种模式的差别全在 AES <strong>外面</strong> ——
            你先亲手把这一层接三遍，再回答问题。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={A8_SCHEDULE.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      {step?.kind === 'block' ? (
        <BlockPanel
          state={state}
          step={step}
          text={text}
          parsed={parsed}
          onChange={setText}
          onSubmit={() => run({ kind: 'block', values: parsed ?? [] })}
        />
      ) : null}

      {step?.kind === 'reveal' ? (
        <RevealPanel state={state} mode={step.mode} onNext={() => run({ kind: 'reveal' })} />
      ) : null}

      {step?.kind === 'question' ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">
              第 {step.index + 1} 问 / {QUESTIONS.length}
            </span>
            <h3>{QUESTIONS[step.index]?.question}</h3>
          </div>
          <div className="op-row">
            {QUESTIONS[step.index]?.options.map((option, index) => (
              <button
                key={option}
                type="button"
                className="btn"
                onClick={() => run({ kind: 'question', choice: index })}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <ConclusionList state={state} />

      {solved ? (
        <Recap
          rows={[
            { label: '手动接块', value: '3 模式 × 3 块' },
            { label: '错误次数', value: String(state.mistakes) },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => startWith(seed)}
          onNew={() => startWith(randomSeed())}
        />
      ) : null}
    </section>
  )
}

function BlockPanel({
  state,
  step,
  text,
  parsed,
  onChange,
  onSubmit,
}: {
  state: A8State
  step: A8BlockStep
  text: string
  parsed: number[] | null
  onChange: (next: string) => void
  onSubmit: () => void
}) {
  const done = doneBlocks(state, step.mode)
  const plain = sliceBlock(state.image, step.block)
  const expected = expectedValues(state, step)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          {MODE_TITLE[step.mode]} · 第 {step.block} 块
        </span>
        <h3>
          {step.mode === 'ecb'
            ? '外面什么都不做'
            : step.mode === 'cbc'
              ? '入口异或上一块密文'
              : '出口异或密钥流'}
        </h3>
      </div>

      <div className="mode-result">
        <ImageGrid
          bytes={state.image}
          caption="要加密的图（当前这一块高亮）"
          highlight={step.block}
        />
      </div>

      <FlowDiagram mode={step.mode} />

      {step.mode === 'ecb' ? (
        <p className="hint">
          ECB 没有任何连接：这一块原样送进 AES，前一块的密文和它毫无关系。 按一下，把这一块接过去。
        </p>
      ) : null}

      {step.mode === 'cbc' ? (
        <>
          <p className="hint">
            CBC 在进 AES 之前，先把明文和<strong>上一块的密文</strong>异或
            {step.block === 0 ? '（第 0 块的上一块是 IV）' : ''}。填出这个异或结果的前 4 个字节。
          </p>
          <div className="xor-row">
            <ByteChunk label={`明文第 ${step.block} 块`} bytes={pick(plain, SPOT_BYTES)} />
            <span className="xor-sign">⊕</span>
            <ByteChunk
              label={step.block === 0 ? 'IV' : `第 ${step.block - 1} 块密文`}
              bytes={pick(
                step.block === 0 ? state.iv : sliceBlock(modeCipher(state, 'cbc'), step.block - 1),
                SPOT_BYTES,
              )}
            />
            <span className="xor-sign">=</span>
            <span className="xor-answer">?</span>
          </div>
        </>
      ) : null}

      {step.mode === 'ctr' ? (
        <>
          <p className="hint">
            CTR 把 AES 的输出当密钥流，在<strong>出口</strong>和明文异或。 这里的密钥流是 E(nonce ‖
            计数器 {step.block})。填出密文的前 4 个字节。
          </p>
          <div className="xor-row">
            <ByteChunk label={`明文第 ${step.block} 块`} bytes={pick(plain, SPOT_BYTES)} />
            <span className="xor-sign">⊕</span>
            <ByteChunk
              label={`密钥流 ${step.block}`}
              bytes={pick(ctrKeystream(state.key, state.nonce, step.block), SPOT_BYTES)}
            />
            <span className="xor-sign">=</span>
            <span className="xor-answer">?</span>
          </div>
        </>
      ) : null}

      <BlockStrip state={state} mode={step.mode} done={done} />

      {step.mode === 'ecb' ? (
        <div className="op-row">
          <button type="button" className="btn btn-primary" onClick={onSubmit}>
            原样送进 AES
          </button>
        </div>
      ) : (
        <div className="word-input">
          <label className="hex-field">
            <span>前 4 个字节</span>
            <input
              className="hex-input hex-input-wide"
              value={text
                .replace(/[^0-9a-fA-F]/g, '')
                .slice(0, 8)
                .toLowerCase()}
              placeholder="00000000"
              spellCheck={false}
              inputMode="text"
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onSubmit()
              }}
            />
          </label>
          <span className="word-preview">
            {parsed ? parsed.map((byte) => toHex([byte])).join(' ') : '共 8 位十六进制'}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onSubmit}
            disabled={parsed === null || expected.length === 0}
          >
            接入
          </button>
        </div>
      )}
    </div>
  )
}

function RevealPanel({
  state,
  mode,
  onNext,
}: {
  state: A8State
  mode: A8Mode
  onNext: () => void
}) {
  const cipher = modeCipher(state, mode)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">{MODE_TITLE[mode]} · 整张图</span>
        <h3>补齐剩下 13 块</h3>
      </div>

      <div className="mode-result">
        <ImageGrid bytes={state.image} caption="明文" />
        <ImageGrid
          bytes={cipher}
          caption={`${mode.toUpperCase()} 密文`}
          flags={duplicateFlags(cipher)}
        />
      </div>

      <div className="op-row">
        <span className="badge">
          互不相同的密文块：{distinctBlocks(cipher)} / {TOTAL_BLOCKS}
        </span>
        {mode === 'ecb' ? (
          <span className="badge badge-ok">相同的明文块 → 相同的密文块</span>
        ) : (
          <span className="badge badge-ok">16 块全不同</span>
        )}
      </div>

      {mode === 'ecb' ? (
        <Callout tone="ok" title="结论">
          ECB 外面什么都不做，所以图里的结构被原样搬进密文：纯色背景还是一大片相同的块，
          圆的轮廓依然能看出来。
        </Callout>
      ) : null}
      {mode === 'cbc' ? (
        <Callout tone="ok" title="结论">
          每块先和上一块密文异或，相同的明文块在不同位置就得到不同的输入 —— 重复结构被打散。
          代价：必须串行、需要 IV、需要填充。
        </Callout>
      ) : null}
      {mode === 'ctr' ? (
        <Callout tone="ok" title="结论">
          AES 的输出当密钥流，逐个异或。可并行、可随机访问、不用填充。
          但也因此没有扩散：改明文一个比特，只改密文一个比特。
        </Callout>
      ) : null}

      <div className="op-row">
        <button type="button" className="btn btn-primary" onClick={onNext}>
          看问题
        </button>
      </div>
    </div>
  )
}

function FlowDiagram({ mode }: { mode: A8Mode }) {
  if (mode === 'ecb') {
    return (
      <div className="flow">
        <span className="flow-box">P_i</span>
        <span className="flow-arrow">→</span>
        <span className="flow-box is-machine">AES</span>
        <span className="flow-arrow">→</span>
        <span className="flow-box">C_i</span>
        <span className="flow-note">外面什么都没接</span>
      </div>
    )
  }
  if (mode === 'cbc') {
    return (
      <div className="flow">
        <span className="flow-box">P_i</span>
        <span className="flow-op">⊕</span>
        <span className="flow-box is-extra">C_prev</span>
        <span className="flow-arrow">→</span>
        <span className="flow-box is-machine">AES</span>
        <span className="flow-arrow">→</span>
        <span className="flow-box">C_i</span>
        <span className="flow-note">入口多一个异或</span>
      </div>
    )
  }
  return (
    <div className="flow">
      <span className="flow-box">P_i</span>
      <span className="flow-op">⊕</span>
      <span className="flow-box is-machine">E(nonce‖i)</span>
      <span className="flow-arrow">→</span>
      <span className="flow-box">C_i</span>
      <span className="flow-note">出口多一个异或</span>
    </div>
  )
}

/** 已接好的块，一块一行像素 */
function BlockStrip({
  state,
  mode,
  done,
}: {
  state: A8State
  mode: A8Mode
  done: readonly number[]
}) {
  if (done.length === 0) return null
  const cipher = modeCipher(state, mode)
  const rows = done.map((block) => ({ block, bytes: sliceBlock(cipher, block) }))
  const first = rows[0]?.bytes.join(',')
  const seeDuplicate = rows.some((row, index) => index > 0 && row.bytes.join(',') === first)

  return (
    <div className="block-strip">
      {rows.map((row) => (
        <div key={row.block} className="block-line">
          <span className="block-label">块 {row.block}</span>
          <span className="block-pixels">
            {COLS.map((index) => {
              const byte = row.bytes[index] as number
              return (
                <span
                  key={`${row.block}-${index}`}
                  className="block-pixel"
                  style={{ background: `rgb(${byte}, ${byte}, ${byte})` }}
                />
              )
            })}
          </span>
        </div>
      ))}
      {seeDuplicate ? (
        <Callout tone="ok">
          块 0 和块 1 的明文完全一样，密文也<strong>完全一样</strong> —— 这就是 ECB 的泄漏。
        </Callout>
      ) : null}
    </div>
  )
}

function ByteChunk({ label, bytes }: { label: string; bytes: readonly number[] }) {
  return (
    <div className="byte-chunk">
      <span className="byte-chunk-label">{label}</span>
      <code>{bytes.map((byte) => toHex([byte])).join(' ')}</code>
    </div>
  )
}

export function ImageGrid({
  bytes,
  caption,
  flags,
  highlight = null,
}: {
  bytes: readonly number[]
  caption: string
  flags?: readonly boolean[]
  highlight?: number | null
}) {
  return (
    <figure className="img-figure">
      <figcaption>{caption}</figcaption>
      <div className="img-grid">
        {ROWS.map((row) => (
          <Fragment key={`row-${row}`}>
            <span className={flags?.[row] ? 'img-mark is-dup' : 'img-mark'}>=</span>
            {COLS.map((col) => {
              const value = bytes[row * 16 + col] ?? 0
              return (
                <span
                  key={`p-${row}-${col}`}
                  className={highlight === row ? 'img-pixel is-current' : 'img-pixel'}
                  style={{ background: `rgb(${value}, ${value}, ${value})` }}
                />
              )
            })}
          </Fragment>
        ))}
      </div>
    </figure>
  )
}

function ConclusionList({ state }: { state: A8State }) {
  const answered = QUESTIONS.map((question, index) => ({ question, index })).filter((entry) => {
    const stepIndex = A8_SCHEDULE.findIndex(
      (step) => step.kind === 'question' && step.index === entry.index,
    )
    return stepIndex >= 0 && state.index > stepIndex
  })

  if (answered.length === 0) return null

  return (
    <div className="conclusions">
      {answered.map((entry) => (
        <div key={entry.question.id} className="conclusion-item">
          <Callout tone="ok" title={`第 ${entry.index + 1} 问的结论`}>
            {entry.question.explain}
          </Callout>
          <QuestionDemo state={state} index={entry.index} />
        </div>
      ))}
    </div>
  )
}

/** 答完题之后立刻给证据，而不是只给一句话 */
function QuestionDemo({ state, index }: { state: A8State; index: number }) {
  if (index === 2) {
    const flipped = [...state.image]
    flipped[0] = (flipped[0] as number) ^ 0x01
    const before = encryptCtr(state.image, state.key, state.nonce)
    const after = encryptCtr(flipped, state.key, state.nonce)
    let changed = 0
    for (let block = 0; block < TOTAL_BLOCKS; block++) {
      if (sliceBlock(before, block).join(',') !== sliceBlock(after, block).join(',')) changed++
    }
    return (
      <div className="mode-result">
        <ImageGrid bytes={before} caption="CTR 密文" />
        <ImageGrid bytes={after} caption="翻转明文第 1 个比特后" />
        <span className="badge">
          变化的密文块：{changed} / {TOTAL_BLOCKS}
        </span>
      </div>
    )
  }

  if (index === 3) {
    const other = [...state.image.slice(16), ...state.image.slice(0, 16)]
    const first = encryptCtr(state.image, state.key, state.nonce)
    const second = encryptCtr(other, state.key, state.nonce)
    const cipherXor = xorBytes(first, second)
    const plainXor = xorBytes(state.image, other)
    const equal = cipherXor.join(',') === plainXor.join(',')
    return (
      <div className="mode-result">
        <ImageGrid bytes={cipherXor} caption="C1 ⊕ C2" />
        <ImageGrid bytes={plainXor} caption="P1 ⊕ P2" />
        <span className={equal ? 'badge badge-ok' : 'badge'}>
          {equal ? '✓ 逐字节相同' : '不同'}
        </span>
      </div>
    )
  }

  return null
}

function doneBlocks(state: A8State, mode: A8Mode): number[] {
  return A8_SCHEDULE.slice(0, state.index)
    .filter((step): step is A8BlockStep => step.kind === 'block' && step.mode === mode)
    .map((step) => step.block)
}

function pick(bytes: readonly number[], at: readonly number[]): number[] {
  return at.map((index) => bytes[index] as number)
}

function parseQuad(text: string): number[] | null {
  const clean = text.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length !== 8) return null
  return [0, 1, 2, 3].map((index) => Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16))
}
