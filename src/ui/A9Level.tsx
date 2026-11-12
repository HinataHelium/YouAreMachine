import { useEffect, useState } from 'react'
import {
  type A9State,
  type A9Task,
  a9Exam,
  DIMENSIONS,
  hex,
  scoreByDimension,
} from '../chapters/a9-exam'
import { ASSIST_GUIDED } from '../core/machine'
import { rconSequence } from '../domains/aes'
import { PowerTable } from './PowerTable'
import { SboxTable } from './SboxTable'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'exam-one'

interface Pending {
  readonly task: A9Task
  readonly correct: boolean
}

export function A9Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A9State>(() => a9Exam.init(START_SEED, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)

  const [startAt, setStartAt] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  const [endAt, setEndAt] = useState<number | null>(null)

  const task = state.tasks[state.index]
  const finished = state.finished

  useEffect(() => {
    if (endAt !== null) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [endAt])

  useEffect(() => {
    if (finished && endAt === null) setEndAt(Date.now())
  }, [finished, endAt])

  const elapsed = ((endAt ?? now) - startAt) / 1000

  function submit(op: Parameters<typeof a9Exam.step>[1]) {
    if (!task) return
    const result = a9Exam.step(state, op)
    if (!result.ok) return
    const graded = result.events[0]
    setState(result.state)
    setPending({ task, correct: graded?.correct ?? false })
    setText('')
  }

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a9Exam.init(nextSeed, ASSIST_GUIDED))
    setPending(null)
    setText('')
    setStartAt(Date.now())
    setNow(Date.now())
    setEndAt(null)
  }

  const correct = state.results.filter(Boolean).length

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A9</p>
          <h2>考试</h2>
          <p className="hint">
            八道题，六个维度，全部要真算。不给蓝图、不高亮答案 —— 但参考资料可以查。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={state.tasks.length} />
          <div className="btn-row">
            <span className="timer">{elapsed.toFixed(1)}s</span>
            <button type="button" className="btn btn-ghost" onClick={onExit}>
              返回
            </button>
          </div>
        </div>
      </header>

      {pending ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">
              {DIMENSIONS[pending.task.dimension].label} · 第 {state.index} 题
            </span>
            <h3>{pending.task.prompt}</h3>
          </div>
          {pending.task.inputs ? <InputBytes bytes={pending.task.inputs} /> : null}

          <Callout
            tone={pending.correct ? 'ok' : 'error'}
            title={pending.correct ? '答对' : '答错'}
          >
            正确答案：
            <code>
              {pending.task.kind === 'byte'
                ? `0x${hex(pending.task.answer)}`
                : (pending.task.options?.[pending.task.answer] ?? '')}
            </code>
            <br />
            {pending.task.explain}
          </Callout>

          <div className="op-row">
            <button type="button" className="btn btn-primary" onClick={() => setPending(null)}>
              {finished ? '看成绩' : '下一题'}
            </button>
          </div>
        </div>
      ) : null}

      {!pending && task ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">
              {DIMENSIONS[task.dimension].label} · 第 {state.index + 1} / {state.tasks.length} 题
            </span>
            <h3>{task.prompt}</h3>
          </div>

          {task.inputs ? <InputBytes bytes={task.inputs} /> : null}

          {task.kind === 'byte' ? (
            <div className="word-input">
              <label className="hex-field">
                <span>答案（1 字节）</span>
                <input
                  className="hex-input"
                  value={text}
                  placeholder="00"
                  spellCheck={false}
                  inputMode="text"
                  onChange={(event) =>
                    setText(
                      event.target.value
                        .replace(/[^0-9a-fA-F]/g, '')
                        .slice(0, 2)
                        .toLowerCase(),
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && text.length === 2) {
                      submit({ kind: 'byte', value: Number.parseInt(text, 16) })
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={text.length !== 2}
                onClick={() => submit({ kind: 'byte', value: Number.parseInt(text, 16) })}
              >
                交卷
              </button>
            </div>
          ) : (
            <div className="op-row">
              {task.options?.map((option, index) => (
                <button
                  key={option}
                  type="button"
                  className="btn"
                  onClick={() => submit({ kind: 'option', index })}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {!pending && finished ? (
        <ExamReport state={state} elapsed={elapsed} correct={correct} />
      ) : null}

      {!pending && finished ? (
        <Recap
          rows={[
            { label: '得分', value: `${correct} / ${state.tasks.length}` },
            { label: '用时', value: `${elapsed.toFixed(1)} 秒` },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => startWith(seed)}
          onNew={() => startWith(randomSeed())}
        />
      ) : null}

      <details className="planned" open={false}>
        <summary>参考资料（考场可查：S-box、3^k 表、Rcon）</summary>
        <div className="planned-body">
          <SboxTable />
          <PowerTable />
          <p className="hint">
            Rcon 序列：
            {rconSequence(10)
              .map((value) => hex(value))
              .join(' ')}
          </p>
        </div>
      </details>
    </section>
  )
}

function InputBytes({ bytes }: { bytes: readonly number[] }) {
  return (
    <div className="xor-row">
      {[0, 1, 2, 3].map((index) => {
        const byte = bytes[index]
        if (byte === undefined) return null
        return (
          <div key={`byte-${index}`} className="byte-chunk">
            <span className="byte-chunk-label">a{index}</span>
            <code>0x{hex(byte)}</code>
          </div>
        )
      })}
    </div>
  )
}

function ExamReport({
  state,
  elapsed,
  correct,
}: {
  state: A9State
  elapsed: number
  correct: number
}) {
  const scores = scoreByDimension(state)
  const weak = scores.filter((entry) => entry.correct < entry.total)

  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>成绩单</h3>
        <p className="hint">
          {correct} / {state.tasks.length} 题正确 · 用时 {elapsed.toFixed(1)} 秒
        </p>
      </div>

      <div className="round-keys">
        {scores.map((entry) => (
          <div key={entry.dimension} className="round-key-row">
            <span className="rk-label">{DIMENSIONS[entry.dimension].label}</span>
            <code className="rk-word">
              {entry.correct} / {entry.total}
            </code>
            <span className="hint">
              {entry.correct === entry.total ? '✓' : `重看 ${DIMENSIONS[entry.dimension].review}`}
            </span>
          </div>
        ))}
      </div>

      {weak.length > 0 ? (
        <Callout tone="error" title="建议">
          这些维度没过：{weak.map((entry) => DIMENSIONS[entry.dimension].label).join('、')}。
          按上面的提示回去重看对应关卡，再换一套题来。
        </Callout>
      ) : (
        <Callout tone="ok" title="满分">
          六个维度全过。AES 这一章可以毕业了 —— 去玩 ChaCha20 吧。
        </Callout>
      )}
    </section>
  )
}
