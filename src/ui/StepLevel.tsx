import type { ReactNode } from 'react'
import { useState } from 'react'
import type { Machine } from '../core/machine'
import { ASSIST_GUIDED } from '../core/machine'
import { formatAnswer, type StepOp, type StepQuestion, type StepState } from '../core/steps'
import { Callout, Progress, Recap, randomSeed } from './shared'
import { WavePlot } from './WavePlot'

export interface StepLevelMeta {
  readonly id: string
  readonly code: string
  readonly eyebrow: string
  readonly title: string
  readonly intro: string
  readonly machine: Machine<StepState, StepOp, void>
}

/** 通用「步骤题」关卡：PRNG 与信号世界共用 */
export function StepLevel({
  meta,
  onExit,
  extra,
}: {
  meta: StepLevelMeta
  onExit: () => void
  extra?: ReactNode
}) {
  const [seed, setSeed] = useState(`${meta.id}-seed`)
  const [state, setState] = useState<StepState>(() =>
    meta.machine.init(`${meta.id}-seed`, ASSIST_GUIDED),
  )
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<StepQuestion | null>(null)

  const step: StepQuestion | undefined = state.steps[state.index]
  const solved = state.finished
  const isInt = step?.input === 'int'

  function submit(op: Parameters<typeof meta.machine.step>[1], answered: StepQuestion) {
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

  function submitValue(answered: StepQuestion) {
    const trimmed = text.trim()
    if (trimmed.length === 0) return
    const value =
      answered.input === 'int' ? Number.parseInt(trimmed, 10) : Number.parseInt(trimmed, 16)
    if (!Number.isFinite(value)) return
    submit({ kind: 'value', value: answered.input === 'int' ? value : value >>> 0 }, answered)
  }

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(meta.machine.init(nextSeed, ASSIST_GUIDED))
    setPending(null)
    setText('')
    setError(null)
  }

  const ready = isInt ? text.trim().length > 0 : text.length === 8

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">
            {meta.eyebrow} · {meta.code}
          </p>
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
          {pending.plot ? <WavePlot samples={pending.plot} label={pending.plotLabel} /> : null}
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

          {step.plot ? <WavePlot samples={step.plot} label={step.plotLabel} /> : null}

          {step.kind === 'value' ? (
            <div className="word-input">
              <label className="hex-field">
                <span>{isInt ? '答案（整数）' : '32-bit 结果'}</span>
                <input
                  className="hex-input hex-input-wide"
                  value={text}
                  placeholder={isInt ? '0' : '00000000'}
                  spellCheck={false}
                  inputMode={isInt ? 'numeric' : 'text'}
                  onChange={(event) =>
                    setText(
                      isInt
                        ? event.target.value.replace(/[^0-9]/g, '').slice(0, 4)
                        : event.target.value
                            .replace(/[^0-9a-fA-F]/g, '')
                            .slice(0, 8)
                            .toLowerCase(),
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && ready) submitValue(step)
                  }}
                />
              </label>
              <span className="word-preview">
                {isInt ? text || '整数' : text.length === 8 ? `0x${text}` : '要 8 位十六进制'}
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!ready}
                onClick={() => submitValue(step)}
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
          {extra}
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

export { formatAnswer }
