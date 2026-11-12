import { useState } from 'react'
import { PRNG_LEVELS, type PrngState, type PrngStep } from '../chapters/prng-steps'
import { ASSIST_GUIDED } from '../core/machine'
import { hex32 } from '../domains/prng'
import { Callout, Progress, Recap, randomSeed } from './shared'

interface Meta {
  readonly id: string
  readonly code: string
  readonly title: string
  readonly intro: string
  readonly machine: (typeof PRNG_LEVELS)[number]['machine']
}

function Level({ meta, onExit }: { meta: Meta; onExit: () => void }) {
  const [seed, setSeed] = useState(`${meta.id}-seed`)
  const [state, setState] = useState<PrngState>(() =>
    meta.machine.init(`${meta.id}-seed`, ASSIST_GUIDED),
  )
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<PrngStep | null>(null)

  const step: PrngStep | undefined = state.steps[state.index]
  const solved = state.finished

  function submit(op: Parameters<typeof meta.machine.step>[1], answered: PrngStep) {
    const result = meta.machine.step(state, op)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
    setState(result.state)
    setPending(answered)
  }

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(meta.machine.init(nextSeed, ASSIST_GUIDED))
    setPending(null)
    setText('')
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">PRNG · {meta.code}</p>
          <h2>{meta.title}</h2>
          <p className="hint">{meta.intro}</p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={state.steps.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      {pending ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">答对了</span>
            <h3>{pending.prompt}</h3>
          </div>
          <Callout tone="ok" title="为什么">
            {pending.explain}
          </Callout>
          <div className="op-row">
            <button type="button" className="btn btn-primary" onClick={() => setPending(null)}>
              {state.finished ? '看复盘' : '下一步'}
            </button>
          </div>
        </div>
      ) : null}

      {!pending && step ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">
              第 {state.index + 1} / {state.steps.length} 步
            </span>
            <h3>{step.prompt}</h3>
          </div>

          {step.kind === 'value' ? (
            <div className="word-input">
              <label className="hex-field">
                <span>32-bit 结果</span>
                <input
                  className="hex-input hex-input-wide"
                  value={text}
                  placeholder="00000000"
                  spellCheck={false}
                  inputMode="text"
                  onChange={(event) =>
                    setText(
                      event.target.value
                        .replace(/[^0-9a-fA-F]/g, '')
                        .slice(0, 8)
                        .toLowerCase(),
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && text.length === 8) {
                      submit({ kind: 'value', value: Number.parseInt(text, 16) >>> 0 }, step)
                    }
                  }}
                />
              </label>
              <span className="word-preview">
                {text.length === 8 ? `0x${text}` : '要 8 位十六进制'}
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={text.length !== 8}
                onClick={() =>
                  submit({ kind: 'value', value: Number.parseInt(text, 16) >>> 0 }, step)
                }
              >
                填入
              </button>
            </div>
          ) : (
            <div className="op-row">
              {step.options?.map((option, index) => (
                <button
                  key={option}
                  type="button"
                  className="btn"
                  onClick={() => submit({ kind: 'option', index }, step)}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {solved && !pending ? (
        <>
          <PredictionTable id={meta.id} />
          <Recap
            rows={[
              { label: '步数', value: String(state.steps.length) },
              { label: '错误次数', value: String(state.mistakes) },
              { label: 'seed', value: seed },
            ]}
            onReplay={() => startWith(seed)}
            onNew={() => startWith(randomSeed())}
          />
        </>
      ) : null}
    </section>
  )
}

/** 最后一关通关后给一张"谁可预测"的对照 */
function PredictionTable({ id }: { id: string }) {
  if (id !== 'p4') return null
  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>四个发生器对照</h3>
        <p className="hint">周期、状态大小、可预测性 —— 三者不是同一件事。</p>
      </div>
      <table className="mode-table">
        <thead>
          <tr>
            <th>发生器</th>
            <th>状态</th>
            <th>周期上限</th>
            <th>输出够多能否反解状态</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>LCG</td>
            <td>1 个字</td>
            <td>2³²</td>
            <td>两个输出就能解出 a 与 c</td>
          </tr>
          <tr>
            <td>Xorshift</td>
            <td>1 个字</td>
            <td>2³² − 1</td>
            <td>能（逆运算直接求）</td>
          </tr>
          <tr>
            <td>PCG</td>
            <td>1 个字</td>
            <td>2⁶⁴ / 2¹²⁸</td>
            <td>能（但输出函数让恢复更难直接利用）</td>
          </tr>
          <tr>
            <td>MT19937</td>
            <td>624 个字</td>
            <td>2¹⁹⁹³⁷ − 1</td>
            <td>能 —— 624 个输出就是 624 个方程</td>
          </tr>
          <tr>
            <td>ChaCha20</td>
            <td>密钥 + 计数器</td>
            <td>——</td>
            <td>不能（除非拿到密钥）</td>
          </tr>
        </tbody>
      </table>
    </section>
  )
}

export function P0Level({ onExit }: { onExit: () => void }) {
  return <Level meta={PRNG_LEVELS[0] as Meta} onExit={onExit} />
}
export function P1Level({ onExit }: { onExit: () => void }) {
  return <Level meta={PRNG_LEVELS[1] as Meta} onExit={onExit} />
}
export function P2Level({ onExit }: { onExit: () => void }) {
  return <Level meta={PRNG_LEVELS[2] as Meta} onExit={onExit} />
}
export function P3Level({ onExit }: { onExit: () => void }) {
  return <Level meta={PRNG_LEVELS[3] as Meta} onExit={onExit} />
}
export function P4Level({ onExit }: { onExit: () => void }) {
  return <Level meta={PRNG_LEVELS[4] as Meta} onExit={onExit} />
}

export { hex32 }
