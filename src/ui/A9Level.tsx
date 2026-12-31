import { useState } from 'react'
import { A9_SCHEDULE, type A9State, a9Exam, LAYER_LABEL, LAYER_RULE } from '../chapters/a9-exam'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { Matrix } from './Matrix'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'blind-run'
const ROUNDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const LAYERS = ['sub', 'shift', 'mix', 'ark'] as const

export function A9Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A9State>(() => a9Exam.init(START_SEED, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const step = A9_SCHEDULE[state.index]
  const solved = state.finished
  const round = step?.round ?? 10
  const layer = step?.layer ?? 'ark'
  const clean = text
    .replace(/[^0-9a-fA-F]/g, '')
    .slice(0, 32)
    .toLowerCase()

  function run(op: Parameters<typeof a9Exam.step>[1]) {
    const result = a9Exam.step(state, op)
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
  }

  function delegateRest() {
    const result = a9Exam.step(state, { kind: 'delegateRest' })
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setState(result.state)
    setError(null)
    setText('')
  }

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a9Exam.init(nextSeed, ASSIST_GUIDED))
    setText('')
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A9</p>
          <h2>无提示全加密机</h2>
          <p className="hint">
            完整 AES-128 加密，40 层全部由你逐字节写出 16
            字节输出。没有高亮格、没有提示值、没有选项。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={A9_SCHEDULE.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      <div className="round-strip">
        {ROUNDS.map((value) => {
          const status = solved || value < round ? 'is-done' : value === round ? 'is-current' : ''
          return (
            <span key={value} className={`round-dot ${status}`} title={`第 ${value} 轮`}>
              {value}
            </span>
          )
        })}
      </div>

      <div className="phase-chips">
        {LAYERS.map((item) => (
          <span
            key={item}
            className={`phase-chip${layer === item && !solved ? ' is-active' : ''}${round === 10 && item === 'mix' ? ' is-skipped' : ''}`}
          >
            {LAYER_LABEL[item]}
            {round === 10 && item === 'mix' ? ' · 末轮没有' : ''}
          </span>
        ))}
      </div>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="level-body">
        <div className="stage">
          <Matrix
            cells={state.state}
            caption={solved ? '密文' : `当前状态 · 第 ${state.index + 1} 层`}
          />
        </div>

        <aside className="op-panel">
          <h3>{solved ? '完成' : `${LAYER_LABEL[layer]} · 第 ${round} 轮`}</h3>

          {solved ? <p className="hint">整块加密完成。明文、密钥、密文在下面。</p> : null}

          {!solved ? (
            <>
              <p className="hint">{LAYER_RULE[layer]}</p>
              <div className="word-input">
                <label className="hex-field">
                  <span>16 个输出字节（32 位十六进制）</span>
                  <input
                    className="hex-input hex-input-wide"
                    value={clean}
                    placeholder="00000000000000000000000000000000"
                    spellCheck={false}
                    inputMode="text"
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && clean.length === 32)
                        run({ kind: 'layer', values: parseBytes(clean) })
                    }}
                  />
                </label>
                <span className="word-preview">
                  {clean.length === 32
                    ? (clean.match(/../g) ?? []).join(' ')
                    : `已输入 ${clean.length} / 32 位十六进制`}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => run({ kind: 'layer', values: parseBytes(clean) })}
                  disabled={clean.length !== 32}
                >
                  写入状态
                </button>
              </div>
              <div className="op-row">
                <button type="button" className="btn btn-ghost" onClick={delegateRest}>
                  授权机器代做剩余 {A9_SCHEDULE.length - state.index} 层
                </button>
              </div>
            </>
          ) : null}
        </aside>
      </div>

      {solved ? (
        <section className="word-table">
          <div className="reveal-head">
            <h3>结果</h3>
            <p className="hint">明文、密钥、密文三件套，可以拿去和 FIPS-197 的向量对照。</p>
          </div>
          <div className="round-keys">
            <KeyedRow label="明文" value={toHex(state.plaintext)} />
            <KeyedRow label="密钥" value={toHex(state.key)} />
            <KeyedRow label="密文" value={toHex(state.state)} highlight />
          </div>
        </section>
      ) : null}

      {solved ? (
        <Recap
          rows={[
            { label: '亲手执行', value: `${state.index} 层` },
            { label: '机器代做', value: `${state.delegated} 层` },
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

function KeyedRow({
  label,
  value,
  highlight,
}: {
  label: string
  value: string
  highlight?: boolean
}) {
  return (
    <div className={highlight ? 'round-key-row is-key' : 'round-key-row'}>
      <span className="rk-label">{label}</span>
      <code className="rk-word">{value}</code>
    </div>
  )
}

function parseBytes(clean: string): number[] {
  return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((index) =>
    Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16),
  )
}
