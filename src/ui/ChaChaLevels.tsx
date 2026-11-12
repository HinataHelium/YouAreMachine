import { useState } from 'react'
import {
  C3_QUESTION,
  C3_SPOTS,
  C4_QUESTIONS,
  c0State,
  c1Quarter,
  c2Double,
  c3Feedforward,
  c4Arx,
} from '../chapters/chacha-levels'
import { ASSIST_GUIDED } from '../core/machine'
import { chachaRounds, DIAGONAL_GROUPS, hex32, quarterSteps } from '../domains/chacha'
import { Callout, Progress, Recap, randomSeed } from './shared'

// ---------------------------------------------------------------------------

function Hex32Field({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (next: string) => void
  label: string
}) {
  return (
    <label className="hex-field">
      <span>{label}</span>
      <input
        className="hex-input hex-input-wide"
        value={value}
        placeholder="00000000"
        spellCheck={false}
        inputMode="text"
        onChange={(event) =>
          onChange(
            event.target.value
              .replace(/[^0-9a-fA-F]/g, '')
              .slice(0, 8)
              .toLowerCase(),
          )
        }
      />
    </label>
  )
}

function ByteRow({ bytes }: { bytes: readonly number[] }) {
  return (
    <div className="xor-row">
      {[0, 1, 2, 3].map((index) => {
        const byte = bytes[index]
        if (byte === undefined) return null
        return (
          <div key={`b-${index}`} className="byte-chunk">
            <span className="byte-chunk-label">b{index}</span>
            <code>0x{byte.toString(16).padStart(2, '0')}</code>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// C0 · 装配状态
// ---------------------------------------------------------------------------

export function C0Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState('chacha-0')
  const [state, setState] = useState(() => c0State.init(seed, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const task = state.tasks[state.index]
  const solved = state.finished

  function run(op: Parameters<typeof c0State.step>[1]) {
    const result = c0State.step(state, op)
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">CHACHA20 · C0</p>
          <h2>装配状态</h2>
          <p className="hint">
            16 个 32-bit 字 = 4 个常量 + 8 个密钥字 + 计数器 + nonce。麻烦的地方只有一个：小端。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={state.tasks.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      {task ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">
              第 {state.index + 1} / {state.tasks.length} 题
            </span>
            <h3>{task.prompt}</h3>
          </div>

          {task.bytes ? <ByteRow bytes={task.bytes} /> : null}

          {task.kind === 'word' ? (
            <div className="word-input">
              <Hex32Field value={text} onChange={setText} label="32-bit 字" />
              <span className="word-preview">
                {text.length === 8 ? `0x${text}` : '要 8 位十六进制'}
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={text.length !== 8}
                onClick={() => run({ kind: 'word', value: Number.parseInt(text, 16) >>> 0 })}
              >
                填入
              </button>
            </div>
          ) : (
            <div className="op-row">
              {task.options?.map((option, index) => (
                <button
                  key={option}
                  type="button"
                  className="btn"
                  onClick={() => run({ kind: 'option', index })}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <KeyBytes bytes={state.key} />

      {solved ? (
        <Recap
          rows={[
            { label: '错误次数', value: String(state.mistakes) },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => setState(c0State.init(seed, ASSIST_GUIDED))}
          onNew={() => {
            const next = randomSeed()
            setSeed(next)
            setState(c0State.init(next, ASSIST_GUIDED))
          }}
        />
      ) : null}
    </section>
  )
}

function KeyBytes({ bytes }: { bytes: readonly number[] }) {
  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>密钥（32 字节）</h3>
        <p className="hint">每 4 个字节装成一个 32-bit 字，一共 8 个字，依次填进 c4–c11。</p>
      </div>
      <div className="round-keys">
        <div className="round-key-row">
          <span className="rk-label">密钥</span>
          <code className="rk-word">
            {bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' ')}
          </code>
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// C1 · Quarter Round
// ---------------------------------------------------------------------------

const TARGET_LABEL: Record<string, string> = { a: 'a', b: 'b', c: 'c', d: 'd' }

export function C1Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState('chacha-1')
  const [state, setState] = useState(() => c1Quarter.init(seed, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const steps = quarterSteps(
    state.start[0] as number,
    state.start[1] as number,
    state.start[2] as number,
    state.start[3] as number,
  ).steps

  const current = {
    a: state.start[0] as number,
    b: state.start[1] as number,
    c: state.start[2] as number,
    d: state.start[3] as number,
  }
  for (let index = 0; index < state.step; index++) {
    const step = steps[index]
    if (step) current[step.target] = step.after
  }

  const step = steps[state.step]
  const solved = state.step >= 12

  function run() {
    if (text.length !== 8) return
    const result = c1Quarter.step(state, { kind: 'value', value: Number.parseInt(text, 16) >>> 0 })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">CHACHA20 · C1</p>
          <h2>Quarter Round</h2>
          <p className="hint">
            12 步，只有三种运算：32 位加法（会进位）、异或、循环左移。这三个字凑起来就是 ARX。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.step} total={12} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="task-card">
        <div className="task-head">
          <span className="task-index">第 {Math.min(state.step + 1, 12)} / 12 步</span>
          <h3>{solved ? '四步做完' : describeStep(step)}</h3>
        </div>

        <div className="word-row">
          {(['a', 'b', 'c', 'd'] as const).map((key) => {
            const active = step?.target === key
            return (
              <div key={key} className={active ? 'word-chip is-target' : 'word-chip'}>
                <span className="word-label">{TARGET_LABEL[key]}</span>
                <code>{hex32(current[key])}</code>
              </div>
            )
          })}
        </div>

        {step ? (
          <div className="xor-row">
            <div className="byte-chunk">
              <span className="byte-chunk-label">当前值</span>
              <code>{hex32(step.before)}</code>
            </div>
            <span className="xor-sign">
              {step.kind === 'add' ? '+' : step.kind === 'xor' ? '⊕' : '≪≪'}
            </span>
            <div className="byte-chunk">
              <span className="byte-chunk-label">操作数</span>
              <code>
                {step.kind === 'rotl'
                  ? step.amount
                  : hex32(
                      step.target === 'a'
                        ? current.b
                        : step.target === 'c'
                          ? current.d
                          : step.target === 'd'
                            ? current.a
                            : current.c,
                    )}
              </code>
            </div>
            <span className="xor-sign">=</span>
            <span className="xor-answer">?</span>
          </div>
        ) : null}

        {!solved ? (
          <div className="word-input">
            <Hex32Field value={text} onChange={setText} label="新的值" />
            <span className="word-preview">
              {step?.kind === 'rotl' ? `循环左移 ${step.amount} 位` : '32 位无符号结果'}
            </span>
            <button
              type="button"
              className="btn btn-primary"
              disabled={text.length !== 8}
              onClick={run}
            >
              填入
            </button>
          </div>
        ) : null}
      </div>

      {solved ? (
        <Recap
          rows={[
            { label: '错误次数', value: String(state.mistakes) },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => setState(c1Quarter.init(seed, ASSIST_GUIDED))}
          onNew={() => {
            const next = randomSeed()
            setSeed(next)
            setState(c1Quarter.init(next, ASSIST_GUIDED))
          }}
        />
      ) : null}
    </section>
  )
}

function describeStep(step: { target: string; kind: string; amount: number } | undefined): string {
  if (!step) return ''
  if (step.kind === 'add') return `${step.target} ← ${step.target} + 另一个字`
  if (step.kind === 'xor') return `${step.target} ← ${step.target} ⊕ 另一个字`
  return `${step.target} ← ${step.target} 循环左移 ${step.amount} 位`
}

// ---------------------------------------------------------------------------
// C2 · 对角轮
// ---------------------------------------------------------------------------

export function C2Level({ onExit }: { onExit: () => void }) {
  const [state, setState] = useState(() => c2Double.init('c2', ASSIST_GUIDED))
  const [picked, setPicked] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)

  const solved = state.groups.length >= 4

  function toggle(index: number) {
    if (solved) return
    setPicked((previous) => {
      if (previous.includes(index)) return previous.filter((value) => value !== index)
      if (previous.length >= 4) return previous
      return [...previous, index]
    })
  }

  function submit() {
    if (picked.length !== 4) return
    const result = c2Double.step(state, { kind: 'group', indices: picked })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setPicked([])
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">CHACHA20 · C2</p>
          <h2>对角轮</h2>
          <p className="hint">
            列轮好理解 —— 竖着四组。对角轮是在同一个 4×4 里沿对角线取四组，你得自己把它们找出来。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.groups.length} total={4} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="task-card">
        <div className="task-head">
          <span className="task-index">第 {Math.min(state.groups.length + 1, 4)} / 4 组</span>
          <h3>{solved ? '四组都对了' : '按顺序点出这一组的 4 个字'}</h3>
        </div>

        <p className="hint">
          列轮已经用掉了竖着的四组（0-4-8-12、1-5-9-13、2-6-10-14、3-7-11-15）。
          现在要取对角线：从第 0 行开始，每次往下走一格、往右走一格，绕回来。
        </p>

        <div className="chacha-grid">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((index) => {
            const order = picked.indexOf(index)
            const classes = ['chacha-cell']
            if (order >= 0) classes.push('is-picked')
            return (
              <button
                key={index}
                type="button"
                className={classes.join(' ')}
                onClick={() => toggle(index)}
              >
                c{index}
                {order >= 0 ? <em>{order + 1}</em> : null}
              </button>
            )
          })}
        </div>

        <div className="op-row">
          <span className="badge">已选：{picked.length ? picked.join(', ') : '无'}</span>
          <button
            type="button"
            className="btn btn-primary"
            disabled={picked.length !== 4}
            onClick={submit}
          >
            提交这一组
          </button>
        </div>

        {solved ? (
          <Callout tone="ok" title="四组">
            {DIAGONAL_GROUPS.map((group) => group.join('-')).join(' · ')}
          </Callout>
        ) : null}
      </div>

      {solved ? (
        <Recap
          rows={[
            { label: '错误次数', value: String(state.mistakes) },
            { label: '四组', value: DIAGONAL_GROUPS.map((group) => group.join('-')).join(' · ') },
          ]}
          onReplay={() => {
            setState(c2Double.init('c2', ASSIST_GUIDED))
            setPicked([])
          }}
          onNew={() => {
            setState(c2Double.init('c2', ASSIST_GUIDED))
            setPicked([])
          }}
        />
      ) : null}
    </section>
  )
}

// ---------------------------------------------------------------------------
// C3 · 加回原状
// ---------------------------------------------------------------------------

export function C3Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState('chacha-3')
  const [state, setState] = useState(() => c3Feedforward.init(seed, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const layers = chachaRounds(state.key, state.counter, state.nonce)
  const spotIndex = state.index
  const at = spotIndex < C3_SPOTS.length ? (C3_SPOTS[spotIndex] as number) : null
  const questionMode = at === null
  const solved = state.finished

  function submitWord() {
    if (text.length !== 8) return
    const result = c3Feedforward.step(state, {
      kind: 'value',
      value: Number.parseInt(text, 16) >>> 0,
    })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
  }

  function submitOption(index: number) {
    const result = c3Feedforward.step(state, { kind: 'option', index })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">CHACHA20 · C3</p>
          <h2>加回原状</h2>
          <p className="hint">
            20 轮跑完之后，还要把结果逐字加回初始状态。这一步是可逆性被打破的地方。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={C3_SPOTS.length + 1} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="task-card">
        {questionMode ? (
          <>
            <div className="task-head">
              <span className="task-index">最后一问</span>
              <h3>{C3_QUESTION.prompt}</h3>
            </div>
            <div className="op-row">
              {C3_QUESTION.options.map((option, index) => (
                <button
                  key={option}
                  type="button"
                  className="btn"
                  onClick={() => submitOption(index)}
                >
                  {option}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="task-head">
              <span className="task-index">
                第 {spotIndex + 1} / {C3_SPOTS.length} 个
              </span>
              <h3>c{at} 加回之后是多少？</h3>
            </div>

            <div className="xor-row">
              <div className="byte-chunk">
                <span className="byte-chunk-label">轮后 (c{at})</span>
                <code>{hex32(layers.afterRounds[at] as number)}</code>
              </div>
              <span className="xor-sign">+</span>
              <div className="byte-chunk">
                <span className="byte-chunk-label">初始 (c{at})</span>
                <code>{hex32(layers.initial[at] as number)}</code>
              </div>
              <span className="xor-sign">=</span>
              <span className="xor-answer">?</span>
            </div>

            <div className="word-input">
              <Hex32Field value={text} onChange={setText} label="32 位和" />
              <span className="word-preview">
                {text.length === 8 ? `0x${text}` : '32 位无符号加法，注意进位'}
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={text.length !== 8}
                onClick={submitWord}
              >
                填入
              </button>
            </div>
          </>
        )}
      </div>

      {solved ? (
        <Recap
          rows={[
            { label: '错误次数', value: String(state.mistakes) },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => setState(c3Feedforward.init(seed, ASSIST_GUIDED))}
          onNew={() => {
            const next = randomSeed()
            setSeed(next)
            setState(c3Feedforward.init(next, ASSIST_GUIDED))
          }}
        />
      ) : null}
    </section>
  )
}

// ---------------------------------------------------------------------------
// C4 · ARX vs S-box
// ---------------------------------------------------------------------------

export function C4Level({ onExit }: { onExit: () => void }) {
  const [state, setState] = useState(() => c4Arx.init('c4', ASSIST_GUIDED))
  const [error, setError] = useState<string | null>(null)
  const question = C4_QUESTIONS[state.index]

  function submit(index: number) {
    const result = c4Arx.step(state, { kind: 'option', index })
    setState(result.state)
    setError(result.ok ? null : result.misstep.message)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">CHACHA20 · C4</p>
          <h2>ARX vs S-box</h2>
          <p className="hint">
            两种分组密码的根本分歧：一个把安全性押在 256 字节的表上，一个押在三条指令上。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={C4_QUESTIONS.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      {question ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">
              第 {state.index + 1} / {C4_QUESTIONS.length} 问
            </span>
            <h3>{question.prompt}</h3>
          </div>
          <div className="op-row">
            {question.options.map((option, index) => (
              <button key={option} type="button" className="btn" onClick={() => submit(index)}>
                {option}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <section className="word-table">
        <div className="reveal-head">
          <h3>两种设计</h3>
        </div>
        <table className="mode-table">
          <thead>
            <tr>
              <th>项目</th>
              <th>AES</th>
              <th>ChaCha20</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>核心运算</td>
              <td>查表（S-box）+ GF 乘法</td>
              <td>加法 / 循环移位 / 异或</td>
            </tr>
            <tr>
              <td>查表次数 / 字节</td>
              <td>有</td>
              <td>零</td>
            </tr>
            <tr>
              <td>缓存时序侧信道</td>
              <td>需要额外防护</td>
              <td>天然没有</td>
            </tr>
            <tr>
              <td>硬件支持</td>
              <td>AES-NI 一条指令</td>
              <td>AVX 上向量化</td>
            </tr>
            <tr>
              <td>结构</td>
              <td>分组密码</td>
              <td>流密码（构造上像分组）</td>
            </tr>
          </tbody>
        </table>
      </section>

      {state.finished ? (
        <Recap
          rows={[{ label: '错误次数', value: String(state.mistakes) }]}
          onReplay={() => setState(c4Arx.init('c4', ASSIST_GUIDED))}
          onNew={() => setState(c4Arx.init('c4', ASSIST_GUIDED))}
        />
      ) : null}
    </section>
  )
}
