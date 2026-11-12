import { useState } from 'react'
import { A6_ROUNDS, A6_SCHEDULE, a6Cipher, spotCells } from '../chapters/a6-cipher'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED, runToEnd } from '../core/machine'
import { Matrix } from './Matrix'
import { SboxTable } from './SboxTable'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'ten-rounds'
const PHASES = ['sub', 'shift', 'mix', 'ark'] as const
const ROUNDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const MIX_ROWS = [
  [2, 3, 1, 1],
  [1, 2, 3, 1],
  [1, 1, 2, 3],
  [3, 1, 1, 2],
] as const

const PHASE_LABEL: Record<string, string> = {
  sub: 'SubBytes',
  shift: 'ShiftRows',
  mix: 'MixColumns',
  ark: 'AddRoundKey',
  choose: '末轮：要不要列混合？',
}

export function A6Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState(() => a6Cipher.init(START_SEED, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const step = A6_SCHEDULE[state.index]
  const solved = !step
  const round = step?.round ?? A6_ROUNDS
  const phase = step?.phase ?? 'ark'
  const spots = spotCells(phase)
  const roundKey = state.roundKeys[round] ?? []
  const parsed = parseQuad(text)

  function run(op: Parameters<typeof a6Cipher.step>[1]) {
    const result = a6Cipher.step(state, op)
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
  }

  function submitLayer() {
    if (!parsed) return
    run({ kind: 'layer', values: parsed })
  }

  function trustRest() {
    const result = runToEnd(a6Cipher, state)
    const final = result.states.at(-1)
    if (final) setState(final)
    setError(null)
    setText('')
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A6</p>
          <h2>十轮</h2>
          <p className="hint">
            完整加密。一层一个操作，每层抽查 4 格 —— MixColumns 抽的是每列 1
            格，因为算一列必须用上整列。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={A6_SCHEDULE.length} />
          <div className="btn-row">
            <button type="button" className="btn" onClick={trustRest} disabled={solved}>
              信任剩余
            </button>
            <button type="button" className="btn btn-ghost" onClick={onExit}>
              返回
            </button>
          </div>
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
        {PHASES.map((item) => {
          const skipped = round === 10 && item === 'mix'
          return (
            <span
              key={item}
              className={`phase-chip${phase === item ? ' is-active' : ''}${skipped ? ' is-skipped' : ''}`}
            >
              {PHASE_LABEL[item]}
              {skipped ? ' · 末轮没有' : ''}
            </span>
          )
        })}
      </div>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="level-body">
        <div className="stage">
          <Matrix
            cells={state.state}
            caption={solved ? '密文' : `当前状态 · 第 ${round} 轮`}
            marked={spots}
          />
          {phase === 'ark' ? (
            <Matrix cells={roundKey} caption={`轮密钥 ${round}`} compact accent />
          ) : null}
        </div>

        <aside className="op-panel">
          <h3>{solved ? '完成' : PHASE_LABEL[phase]}</h3>

          {solved ? <p className="hint">十轮走完了。上面就是最终的密文。</p> : null}

          {phase === 'sub' ? (
            <>
              <p className="hint">对下面 4 格分别查 S-box，按格子的顺序填 4 个字节。</p>
              <SpotGrid state={state.state} spots={spots} kind="sub" />
              <QuadInput label="4 个结果" value={text} onChange={setText} onSubmit={submitLayer} />
            </>
          ) : null}

          {phase === 'ark' ? (
            <>
              <p className="hint">把当前状态和轮密钥 {round} 逐字节异或，填下面 4 格。</p>
              <SpotGrid state={state.state} spots={spots} kind="ark" roundKey={roundKey} />
              <QuadInput label="4 个结果" value={text} onChange={setText} onSubmit={submitLayer} />
            </>
          ) : null}

          {phase === 'mix' ? (
            <>
              <p className="hint">每列在 GF(2⁸) 上乘固定矩阵。下面 4 格各来自不同的一列。</p>
              <SpotGrid state={state.state} spots={spots} kind="mix" />
              <QuadInput label="4 个结果" value={text} onChange={setText} onSubmit={submitLayer} />
            </>
          ) : null}

          {phase === 'shift' ? (
            <>
              <p className="hint">第 r 行循环左移 r 字节。四行的位移量分别是 0、1、2、3。</p>
              <div className="op-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => run({ kind: 'shift', offsets: [0, 1, 2, 3] })}
                >
                  执行 ShiftRows
                </button>
              </div>
            </>
          ) : null}

          {phase === 'choose' ? (
            <>
              <p className="hint">最后一轮了。SubBytes 和 ShiftRows 都做完了 —— 下一步是什么？</p>
              <div className="op-row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => run({ kind: 'choose', phase: 'mix' })}
                >
                  再做一次 MixColumns
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => run({ kind: 'choose', phase: 'ark' })}
                >
                  直接 AddRoundKey
                </button>
              </div>
            </>
          ) : null}
        </aside>
      </div>

      {phase === 'sub' ? <SboxTable /> : null}

      {solved ? <RoundRecap state={state} /> : null}

      {solved ? (
        <Recap
          rows={[
            { label: '步数', value: `${A6_SCHEDULE.length} 步走完` },
            { label: '抽查格子', value: '120 格（4 格 × 30 层）' },
            { label: '错误次数', value: String(state.mistakes) },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => {
            setSeed(seed)
            setState(a6Cipher.init(seed, ASSIST_GUIDED))
            setText('')
            setError(null)
          }}
          onNew={() => {
            const next = randomSeed()
            setSeed(next)
            setState(a6Cipher.init(next, ASSIST_GUIDED))
            setText('')
            setError(null)
          }}
        />
      ) : null}
    </section>
  )
}

function SpotGrid({
  state,
  spots,
  kind,
  roundKey = [],
}: {
  state: readonly number[]
  spots: readonly number[]
  kind: 'sub' | 'ark' | 'mix'
  roundKey?: readonly number[]
}) {
  return (
    <div className="spot-grid">
      {spots.map((cell) => {
        const input = state[cell] as number
        return (
          <div key={cell} className="spot-item">
            <span className="spot-label">
              r{cell % 4}c{Math.floor(cell / 4)}
            </span>
            {kind === 'sub' ? (
              <span className="spot-formula">
                S[<b>0x{toHex([input])}</b>]
              </span>
            ) : null}
            {kind === 'ark' ? (
              <span className="spot-formula">
                0x{toHex([input])} ⊕ <b>0x{toHex([roundKey[cell] as number])}</b>
              </span>
            ) : null}
            {kind === 'mix' ? <MixFormula state={state} cell={cell} /> : null}
          </div>
        )
      })}
    </div>
  )
}

function MixFormula({ state, cell }: { state: readonly number[]; cell: number }) {
  const column = Math.floor(cell / 4)
  const row = cell % 4
  const coefficients = MIX_ROWS[row] as readonly number[]
  const inputs = [0, 1, 2, 3].map((r) => state[r + 4 * column] as number)

  return (
    <span className="spot-formula spot-mix">
      {[0, 1, 2, 3].map((index) => (
        <span key={`${cell}-${index}`}>
          {index > 0 ? ' ⊕ ' : ''}
          {toHex([coefficients[index] as number])}·{toHex([inputs[index] as number])}
        </span>
      ))}
      <span className="spot-note">（先算每项乘积，再把 4 个结果异或）</span>
    </span>
  )
}

function QuadInput({
  label,
  value,
  onChange,
  onSubmit,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  onSubmit: () => void
}) {
  const clean = value
    .replace(/[^0-9a-fA-F]/g, '')
    .slice(0, 8)
    .toLowerCase()
  const groups = clean.match(/../g) ?? []
  return (
    <div className="word-input">
      <label className="hex-field">
        <span>{label}</span>
        <input
          className="hex-input hex-input-wide"
          value={clean}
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
        {groups.length > 0 ? groups.join(' ') : '按格子顺序，共 8 位十六进制'}
      </span>
      <button
        type="button"
        className="btn btn-primary"
        onClick={onSubmit}
        disabled={clean.length !== 8}
      >
        填入
      </button>
    </div>
  )
}

function RoundRecap({ state }: { state: ReturnType<typeof a6Cipher.init> }) {
  return (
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

function parseQuad(text: string): number[] | null {
  const clean = text.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length !== 8) return null
  return [0, 1, 2, 3].map((index) => Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16))
}
