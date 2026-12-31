import { Fragment, useState } from 'react'
import {
  A8_SCHEDULE,
  type A8BlockStep,
  type A8DiffStep,
  type A8Mode,
  type A8State,
  type A8XorStep,
  a8Modes,
  ctrKeystream,
  distinctBlocks,
  duplicateFlags,
  encryptCtr,
  expectedValues,
  MODE_TITLE,
  modeCipher,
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
          <h2>分组模式执行台</h2>
          <p className="hint">
            分组密码只会加密 16 个字节。三种模式的差别全在 AES <strong>外面</strong> ——
            亲手接完三遍，再做两组真实实验把结论跑出来。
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

      {step?.kind === 'xor' ? (
        <XorPanel
          state={state}
          step={step}
          text={text}
          onChange={setText}
          onSubmit={() => {
            const value = Number.parseInt(text, 16)
            if (Number.isInteger(value)) run({ kind: 'xor', value })
          }}
        />
      ) : null}

      {step?.kind === 'diff' ? (
        <DiffPanel
          state={state}
          step={step}
          text={text}
          onChange={setText}
          onSubmit={() => {
            if (text === '-1') run({ kind: 'diff', byte: -1 })
            else {
              const byte = Number.parseInt(text, 10)
              if (Number.isInteger(byte)) run({ kind: 'diff', byte })
            }
          }}
        />
      ) : null}

      <MachineLedger state={state} />

      {solved ? (
        <Recap
          rows={[
            { label: '手动接块', value: '3 模式 × 3 块' },
            { label: '逐字节异或', value: '16 字节' },
            { label: '逐块比对', value: '16 块' },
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
        <p className="hint">ECB 没有任何连接：这一块原样送进 AES，前一块的密文和它毫无关系。</p>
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

      <div className="op-row">
        <button type="button" className="btn btn-primary" onClick={onNext}>
          补齐并进入下一模式
        </button>
      </div>
    </div>
  )
}

/** 同一 nonce 加密两条不同消息：逐字节算出 C1 ⊕ C2 */
function XorPanel({
  state,
  step,
  text,
  onChange,
  onSubmit,
}: {
  state: A8State
  step: A8XorStep
  text: string
  onChange: (next: string) => void
  onSubmit: () => void
}) {
  const at = step.index
  const clean = text
    .replace(/[^0-9a-fA-F]/g, '')
    .slice(0, 2)
    .toLowerCase()
  const plainXor = xorBytes(state.image, state.otherImage)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">实验一 · nonce 重用 · 字节 {at + 1} / 16</span>
        <h3>同一 nonce 加密两条不同消息，逐字节算 C1 ⊕ C2</h3>
      </div>

      <p className="hint">
        两条消息共用同一个 nonce 和密钥。把第 0 块第 {at} 字节的两个密文字节异或，填进结果槽。
      </p>

      <div className="xor-row">
        <ByteChunk label="C1 第 0 块" bytes={state.c1.slice(0, 16)} />
        <span className="xor-sign">⊕</span>
        <ByteChunk label="C2 第 0 块" bytes={state.c2.slice(0, 16)} />
        <span className="xor-sign">=</span>
        <code className="rk-word">{state.xorResult.map((b) => toHex([b])).join(' ')}</code>
      </div>

      <div className="word-input">
        <label className="hex-field">
          <span>第 {at} 字节的异或结果</span>
          <input
            className="hex-input"
            value={clean}
            placeholder="00"
            spellCheck={false}
            inputMode="text"
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSubmit()
            }}
          />
        </label>
        <span className="word-preview">
          对照：P1 ⊕ P2 的第 {at} 字节 = 0x{toHex([plainXor[at] as number])}
        </span>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onSubmit}
          disabled={clean.length !== 2}
        >
          写入结果槽
        </button>
      </div>
    </div>
  )
}

/** 翻转明文第 0 块一个比特：逐块定位前后 CTR 密文的首个差异字节 */
function DiffPanel({
  state,
  step,
  text,
  onChange,
  onSubmit,
}: {
  state: A8State
  step: A8DiffStep
  text: string
  onChange: (next: string) => void
  onSubmit: () => void
}) {
  const at = step.index
  const before = encryptCtr(state.image, state.key, state.nonce)
  const b0 = sliceBlock(before, at)
  const b1 = sliceBlock(state.flippedCipher, at)
  const clean = text.replace(/[^-0-9]/g, '').slice(0, 2)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          实验二 · 明文单比特翻转 · 块 {at + 1} / {TOTAL_BLOCKS}
        </span>
        <h3>逐块定位前后 CTR 密文的首个差异字节</h3>
      </div>

      <p className="hint">
        明文第 0 块第 0 字节的最高位被翻转，其余字节未动。逐字节比对第 {at}{' '}
        块的前后密文，填出第一个不同的字节下标（0..15）；若全相同填 -1。
      </p>

      <div className="xor-row">
        <ByteChunk label="翻转前密文" bytes={b0} />
        <ByteChunk label="翻转后密文" bytes={b1} />
      </div>

      <div className="word-input">
        <label className="hex-field">
          <span>首个差异字节下标</span>
          <input
            className="hex-input"
            value={clean}
            placeholder="-1"
            spellCheck={false}
            inputMode="numeric"
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSubmit()
            }}
          />
        </label>
        <span className="word-preview">
          {state.diffIndices.length > 0
            ? `已定位 ${state.diffIndices.length} 块：${state.diffIndices.join(' ')}`
            : '0..15 表示差异字节位置，-1 表示整块相同'}
        </span>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onSubmit}
          disabled={clean === '' || clean === '-'}
        >
          写入账本
        </button>
      </div>
    </div>
  )
}

/** 状态账本：结论由机器跑出来，不是选择题的答案 */
function MachineLedger({ state }: { state: A8State }) {
  const xorDone = state.xorResult.length === 16
  const p1xorP2 = xorBytes(state.image, state.otherImage)
  const xorEqual = xorDone && state.xorResult.every((b, i) => b === p1xorP2[i])
  const diffDone = state.diffIndices.length === TOTAL_BLOCKS
  const changedBlocks = state.diffIndices.map((at, i) => (at >= 0 ? i : -1)).filter((i) => i >= 0)

  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>状态账本</h3>
        <p className="hint">实验结论逐项摊在这里，由玩家亲手核对出来。</p>
      </div>
      <div className="round-keys">
        <div className="round-key-row">
          <span className="rk-label">C1 ⊕ C2</span>
          <code className="rk-word">
            {state.xorResult.length > 0
              ? state.xorResult.map((b) => toHex([b])).join(' ')
              : '待逐字节计算'}
          </code>
        </div>
        <div className="round-key-row">
          <span className="rk-label">P1 ⊕ P2</span>
          <code className="rk-word">{p1xorP2.map((b) => toHex([b])).join(' ')}</code>
        </div>
        {xorDone ? (
          <Callout tone="ok" title={xorEqual ? '逐字节相同' : '不一致'}>
            {xorEqual
              ? '密钥流被整个消掉：C1 ⊕ C2 = P1 ⊕ P2。同一个 nonce 绝不能复用。'
              : '请复核逐字节异或结果。'}
          </Callout>
        ) : null}
        <div className="round-key-row">
          <span className="rk-label">变化块</span>
          <code className="rk-word">
            {diffDone
              ? `${changedBlocks.length} / ${TOTAL_BLOCKS}（${changedBlocks.join(', ')}）`
              : `已核对 ${state.diffIndices.length} / ${TOTAL_BLOCKS}`}
          </code>
        </div>
        {diffDone ? (
          <Callout tone="ok" title="CTR 扩散">
            只改动明文第 0 块的一个比特，只有第 0 块密文变化，其余 15 块不变。
          </Callout>
        ) : null}
      </div>
    </section>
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
