import { useState } from 'react'
import { type A2State, a2Sbox, hex } from '../chapters/a2-sbox'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { Callout, Progress, Recap, randomSeed } from './shared'

const HEX_RANGE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const

export function A2Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState('sbox-machine')
  const [state, setState] = useState<A2State>(() => a2Sbox.init('sbox-machine', ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const micro = state.program[state.pc]
  const solved = state.finished
  const clean = text
    .replace(/[^0-9a-fA-F]/g, '')
    .slice(0, 2)
    .toLowerCase()

  function submit() {
    if (clean.length !== 2) return
    const result = a2Sbox.step(state, { kind: 'value', value: Number.parseInt(clean, 16) })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setText('')
  }

  function delegate() {
    const result = a2Sbox.step(state, { kind: 'delegateRest' })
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
    setState(a2Sbox.init(nextSeed, ASSIST_GUIDED))
    setText('')
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A2</p>
          <h2>S-box 生成流水线</h2>
          <p className="hint">
            256 个输入，每个 6 个微操作：求逆 → 四路循环左移异或 → 异或
            0x63。一格一格把整张表造出来。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.pc} total={state.program.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="level-body">
        <div className="stage">
          <SboxGrid table={state.table} current={micro?.index ?? -1} />
        </div>

        <aside className="op-panel">
          <h3>{solved ? '完成' : micro?.label}</h3>
          {solved ? <p className="hint">256 格全部生成，与 sbox.ts 逐字节一致。</p> : null}

          {!solved && micro ? (
            <>
              <p className="hint">{micro.rule}</p>
              <div className="lab-regs">
                <span>
                  输入 x <b>0x{hex(micro.index)}</b>
                </span>
                <span>
                  逆元寄存器 <b>0x{hex(state.invReg)}</b>
                </span>
                <span>
                  累加器 <b>0x{hex(state.acc)}</b>
                </span>
                <span>
                  已生成 <b>{state.table.length} / 256</b>
                </span>
              </div>
              <div className="word-input">
                <label className="hex-field">
                  <span>写入寄存器（1 字节）</span>
                  <input
                    className="hex-input"
                    value={clean}
                    placeholder="00"
                    spellCheck={false}
                    inputMode="text"
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') submit()
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={submit}
                  disabled={clean.length !== 2}
                >
                  写入
                </button>
              </div>
              <div className="op-row">
                <button type="button" className="btn btn-ghost" onClick={delegate}>
                  授权机器代做剩余 {state.program.length - state.pc} 步
                </button>
              </div>
            </>
          ) : null}
        </aside>
      </div>

      {solved ? (
        <Recap
          rows={[
            { label: '亲手执行', value: `${state.pc} 步` },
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

function SboxGrid({ table, current }: { table: readonly number[]; current: number }) {
  return (
    <div className="sbox-grid built">
      <span className="axis corner">S</span>
      {HEX_RANGE.map((column) => (
        <span key={`h-${column}`} className="axis">
          {column.toString(16)}
        </span>
      ))}
      {HEX_RANGE.map((row) => (
        <Row key={`r-${row}`} row={row} table={table} current={current} />
      ))}
    </div>
  )
}

function Row({ row, table, current }: { row: number; table: readonly number[]; current: number }) {
  return (
    <>
      <span className="axis">{row.toString(16)}</span>
      {HEX_RANGE.map((column) => {
        const index = row * 16 + column
        const value = table[index]
        const state = index === current ? ' is-current' : value !== undefined ? ' is-derived' : ''
        return (
          <span
            key={`c-${index}`}
            className={`sbox-cell built-cell${state}`}
            title={`S[0x${toHex([index])}] = ${value === undefined ? '待生成' : `0x${toHex([value])}`}`}
          >
            {value === undefined ? '··' : toHex([value])}
          </span>
        )
      })}
    </>
  )
}
