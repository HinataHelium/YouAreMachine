import { useEffect, useState } from 'react'
import { A3_ROUNDS, type A3State, a3Lookup } from '../chapters/a3-lookup'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { SboxTable } from './SboxTable'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'drill-one'

export function A3Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A3State>(() => a3Lookup.init(START_SEED, ASSIST_GUIDED))
  const [error, setError] = useState<string | null>(null)
  const [missHere, setMissHere] = useState(0)
  const [startAt, setStartAt] = useState(() => Date.now())
  const [elapsed, setElapsed] = useState(0)

  const running = a3Lookup.status(state) === 'running'
  const input = state.queue[state.index]

  // 计时只在 UI 层做 —— 核里不允许碰时钟
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setElapsed(Date.now() - startAt), 200)
    return () => window.clearInterval(id)
  }, [running, startAt])

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a3Lookup.init(nextSeed, ASSIST_GUIDED))
    setError(null)
    setMissHere(0)
    setStartAt(Date.now())
    setElapsed(0)
  }

  function pick(cell: number) {
    const result = a3Lookup.step(state, { kind: 'pick', cell })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      setMissHere((count) => count + 1)
      return
    }
    setError(null)
    setMissHere(0)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A3</p>
          <h2>查表训练</h2>
          <p className="hint">
            高 4 位定位行、低 4 位定位列。练的不是"值是多少"，而是"你在多快之内找准那一格"。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={A3_ROUNDS} />
          <div className="btn-row">
            <span className="timer">{(elapsed / 1000).toFixed(1)}s</span>
            <button type="button" className="btn btn-ghost" onClick={onExit}>
              返回
            </button>
          </div>
        </div>
      </header>

      {input !== undefined ? (
        <div className="prompt">
          <span className="prompt-label">S[ ] 的输入</span>
          <span className="prompt-value">0x{toHex([input])}</span>
          <span className="prompt-meta">
            {missHere === 0
              ? '在表里点中它所在的格子'
              : missHere === 1
                ? '高 4 位 = 行，低 4 位 = 列'
                : `第 ${input >> 4} 行，第 ${input & 0x0f} 列`}
          </span>
        </div>
      ) : null}

      {error ? <Callout tone="error">{error}</Callout> : null}

      <SboxTable input={null} onPick={(_value, cell) => pick(cell)} disabled={!running} />

      {running ? (
        <p className="hint">连错两次会给出行列提示。十题一轮，中途不换题。</p>
      ) : (
        <Recap
          rows={[
            { label: '总用时', value: `${(elapsed / 1000).toFixed(1)} s` },
            { label: '平均每题', value: `${(elapsed / 1000 / A3_ROUNDS).toFixed(2)} s` },
            { label: '错误次数', value: String(state.mistakes) },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => startWith(seed)}
          onNew={() => startWith(randomSeed())}
        />
      )}
    </section>
  )
}
