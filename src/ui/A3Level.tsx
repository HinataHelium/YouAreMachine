import { useState } from 'react'
import { A3_BLOCKS, type A3State, a3Lookup } from '../chapters/a3-lookup'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { SboxTable } from './SboxTable'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'lookup-run'

export function A3Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A3State>(() => a3Lookup.init(START_SEED, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const block = state.blocks[state.blockIndex]
  const input = block?.[state.cursor]
  const solved = state.finished
  const clean = text
    .replace(/[^0-9a-fA-F]/g, '')
    .slice(0, 2)
    .toLowerCase()
  const doneSteps = state.blockIndex * 16 * 2 + state.cursor * 2 + (state.selected ? 1 : 0)

  function run(op: Parameters<typeof a3Lookup.step>[1]) {
    const result = a3Lookup.step(state, op)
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
    setState(a3Lookup.init(nextSeed, ASSIST_GUIDED))
    setText('')
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A3</p>
          <h2>SubBytes 查表执行器</h2>
          <p className="hint">
            两个 16 字节状态块逐字节过表：高 4 位译码成行、低 4 位译码成列，读出的值写入输出缓冲。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={doneSteps} total={A3_BLOCKS * 16 * 2} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="lab-regs">
        <span>
          块{' '}
          <b>
            {state.blockIndex} / {A3_BLOCKS}
          </b>
        </span>
        <span>
          字节游标 <b>{state.cursor} / 16</b>
        </span>
        <span>
          当前输入 <b>{input === undefined ? '—' : `0x${toHex([input])}`}</b>
        </span>
        <span>
          地址锁存{' '}
          <b>{state.selected ? `行 ${state.selected.row} · 列 ${state.selected.col}` : '未译码'}</b>
        </span>
      </div>

      {!solved && input !== undefined ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">字节 {state.cursor} / 16</span>
            <h3>
              {state.selected
                ? `地址已锁存：行 ${state.selected.row} · 列 ${state.selected.col} —— 读数据并写入输出缓冲`
                : `把 0x${toHex([input])} 译码成行/列，在 S-box 表里点中那一格`}
            </h3>
          </div>

          {state.selected ? (
            <div className="word-input">
              <label className="hex-field">
                <span>写入输出缓冲（1 字节）</span>
                <input
                  className="hex-input"
                  value={clean}
                  placeholder="00"
                  spellCheck={false}
                  inputMode="text"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && clean.length === 2)
                      run({ kind: 'write', value: Number.parseInt(clean, 16) })
                  }}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => run({ kind: 'write', value: Number.parseInt(clean, 16) })}
                disabled={clean.length !== 2}
              >
                写入
              </button>
            </div>
          ) : null}

          <div className="op-row">
            <span className="badge">
              已输出 {state.outputs.reduce((sum, row) => sum + row.length, 0)} / 32 字节
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => run({ kind: 'delegateRest' })}
            >
              授权机器代做剩余
            </button>
          </div>
        </div>
      ) : null}

      {!solved ? (
        <SboxTable
          input={null}
          onPick={(_value, cell) => run({ kind: 'address', row: cell >> 4, col: cell & 0x0f })}
          disabled={state.selected !== null}
        />
      ) : null}

      <section className="word-table">
        <div className="reveal-head">
          <h3>输出缓冲</h3>
          <p className="hint">每块 16 字节，逐字节由地址译码后读出。</p>
        </div>
        <div className="round-keys">
          {state.blocks.map((src, index) => (
            <div key={toHex(src)} className="round-key-row">
              <span className="rk-label">块 {index}</span>
              <code className="rk-word">
                输入 {toHex(src)} → 输出{' '}
                {state.outputs[index]?.length ? toHex(state.outputs[index] as number[]) : '待生成'}
              </code>
            </div>
          ))}
        </div>
      </section>

      {solved ? (
        <Recap
          rows={[
            { label: '查表字节', value: '32 字节' },
            { label: '机器代做', value: `${state.delegated} 步` },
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
