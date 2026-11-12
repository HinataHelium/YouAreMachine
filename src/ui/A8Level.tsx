import { Fragment, useState } from 'react'
import {
  type A8State,
  a8Modes,
  BLOCK_SIZE,
  distinctBlocks,
  duplicateFlags,
  EXPERIMENTS,
  encryptCbc,
  encryptCtr,
  encryptEcb,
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
  const [error, setError] = useState<string | null>(null)

  const experiment = EXPERIMENTS[state.index]
  const solved = state.finished

  function run(op: Parameters<typeof a8Modes.step>[1]) {
    const result = a8Modes.step(state, op)
    setState(result.state)
    setError(result.ok ? null : result.misstep.message)
  }

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a8Modes.init(nextSeed, ASSIST_GUIDED))
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A8</p>
          <h2>分组模式</h2>
          <p className="hint">
            分组密码只会加密 16 个字节。把任意长度的东西喂给它，需要一层"模式"。
            这层模式决定了它会泄漏什么。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={EXPERIMENTS.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      {experiment ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">
              实验 {state.index + 1} / {EXPERIMENTS.length}
            </span>
            <h3>{experiment.title}</h3>
          </div>

          <div className="task-why">
            <span className="layer-chip">第 7 层 · 分组模式</span>
            <p>{experiment.question}</p>
          </div>

          {!state.answered ? <ExperimentSetup state={state} id={experiment.id} /> : null}

          {!state.answered ? (
            <div className="op-row">
              {experiment.options.map((option, index) => (
                <button
                  key={option}
                  type="button"
                  className="btn"
                  onClick={() => run({ kind: 'answer', choice: index })}
                >
                  {option}
                </button>
              ))}
            </div>
          ) : (
            <>
              <ExperimentResult state={state} id={experiment.id} />
              <Callout tone="ok" title="结论">
                {experiment.explain}
              </Callout>
              <div className="op-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => run({ kind: 'next' })}
                >
                  {state.index + 1 >= EXPERIMENTS.length ? '完成' : '下一个实验'}
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      <ModeTable />

      {solved ? (
        <Recap
          rows={[
            { label: '实验', value: `${EXPERIMENTS.length} 个全部完成` },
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

/** 答题之前先看图 —— 题目问的就是「这张图」 */
function ExperimentSetup({ state, id }: { state: A8State; id: string }) {
  if (id === 'nonce') {
    return (
      <div className="mode-result">
        <ImageGrid bytes={state.image} caption="消息 A" />
        <ImageGrid bytes={state.imageShifted} caption="消息 B" />
        <p className="hint mode-note">
          两条不同的消息，用同一个 nonce 加密。先想清楚：两个密文异或之后，密钥流还在不在？
        </p>
      </div>
    )
  }

  return (
    <div className="mode-result">
      <ImageGrid bytes={state.image} caption="明文（这就是「这张图」）" />
      <p className="hint mode-note">
        16 × 16 的图，每像素 1 字节。AES 一次吃 16 字节，正好是<strong>一整行</strong> ——
        所以一个块就是一条横条。图里大片纯色背景加上下对称的圆，本来就有很多重复的块。
      </p>
    </div>
  )
}

function ExperimentResult({ state, id }: { state: A8State; id: string }) {
  if (id === 'ecb') {
    const cipher = encryptEcb(state.image, state.key)
    return (
      <div className="mode-result">
        <ImageGrid bytes={state.image} caption="明文" />
        <ImageGrid bytes={cipher} caption="ECB 密文" flags={duplicateFlags(cipher)} />
        <Stat label="互不相同的块" value={`${distinctBlocks(cipher)} / ${TOTAL_BLOCKS}`} />
      </div>
    )
  }

  if (id === 'cbc') {
    const cipher = encryptCbc(state.image, state.key, state.iv)
    return (
      <div className="mode-result">
        <ImageGrid bytes={state.image} caption="明文" />
        <ImageGrid bytes={cipher} caption="CBC 密文" flags={duplicateFlags(cipher)} />
        <Stat label="互不相同的块" value={`${distinctBlocks(cipher)} / ${TOTAL_BLOCKS}`} />
      </div>
    )
  }

  if (id === 'ctr') {
    const flipped = [...state.image]
    flipped[0] = (flipped[0] as number) ^ 0x01
    const original = encryptCtr(state.image, state.key, state.nonce)
    const changed = encryptCtr(flipped, state.key, state.nonce)
    let changedBlocks = 0
    for (let index = 0; index < TOTAL_BLOCKS; index++) {
      const a = original.slice(index * BLOCK_SIZE, index * BLOCK_SIZE + BLOCK_SIZE)
      const b = changed.slice(index * BLOCK_SIZE, index * BLOCK_SIZE + BLOCK_SIZE)
      if (a.join(',') !== b.join(',')) changedBlocks++
    }
    return (
      <div className="mode-result">
        <ImageGrid bytes={original} caption="CTR 密文" />
        <ImageGrid bytes={changed} caption="翻转明文第 1 个比特后" />
        <Stat label="变化的密文块" value={`${changedBlocks} / ${TOTAL_BLOCKS}`} />
        <p className="hint">
          只有第 1 块变了：<code>{toHex(original.slice(0, 4))}</code> →{' '}
          <code>{toHex(changed.slice(0, 4))}</code>
        </p>
      </div>
    )
  }

  const first = encryptCtr(state.image, state.key, state.nonce)
  const second = encryptCtr(state.imageShifted, state.key, state.nonce)
  const cipherXor = xorBytes(first, second)
  const plainXor = xorBytes(state.image, state.imageShifted)
  const equal = cipherXor.join(',') === plainXor.join(',')

  return (
    <div className="mode-result">
      <ImageGrid bytes={cipherXor} caption="C1 ⊕ C2" />
      <ImageGrid bytes={plainXor} caption="P1 ⊕ P2" />
      <div className="op-row">
        <span className={equal ? 'badge badge-ok' : 'badge'}>
          {equal ? '✓ 两个结果逐字节相同' : '不同'}
        </span>
      </div>
      <p className="hint">
        密文的异或直接把明文的异或露了出来 —— 两个圆都清晰可见，密钥流完全没有保护作用。
      </p>
    </div>
  )
}

export function ImageGrid({
  bytes,
  caption,
  flags,
}: {
  bytes: readonly number[]
  caption: string
  flags?: readonly boolean[]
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
                  className="img-pixel"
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="mode-stat">
      <span className="mode-stat-label">{label}</span>
      <code className="mode-stat-value">{value}</code>
    </div>
  )
}

function ModeTable() {
  const rows = [
    { name: 'ECB', parallel: '✓', random: '✓', iv: '不需要', padding: '需要', leak: '泄漏结构' },
    { name: 'CBC', parallel: '✗ 串行', random: '✗', iv: '需要', padding: '需要', leak: '不泄漏' },
    {
      name: 'CTR',
      parallel: '✓',
      random: '✓',
      iv: 'nonce 不可重用',
      padding: '不需要',
      leak: '不泄漏',
    },
  ]

  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>三种模式对照</h3>
        <p className="hint">ECB 的问题是结构泄漏；CBC 用链接换掉它；CTR 干脆把块密码变成流密码。</p>
      </div>
      <table className="mode-table">
        <thead>
          <tr>
            <th>模式</th>
            <th>加密可并行</th>
            <th>随机访问</th>
            <th>初始值</th>
            <th>填充</th>
            <th>结构泄漏</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td>{row.parallel}</td>
              <td>{row.random}</td>
              <td>{row.iv}</td>
              <td>{row.padding}</td>
              <td>{row.leak}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
