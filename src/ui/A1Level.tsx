import { useState } from 'react'
import { type A1State, a1Field, EXP3, hex, taskForPc } from '../chapters/a1-field'
import { ASSIST_GUIDED } from '../core/machine'
import { bitsOf } from '../domains/aes'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'alu-one'
const BIT_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const
const EXP_ROWS = Array.from({ length: 255 }, (_, index) => index)

export function A1Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A1State>(() => a1Field.init(START_SEED, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const micro = state.program[state.pc]
  const solved = state.finished
  const task = state.tasks[taskForPc(state.program, state.pc)] ?? state.tasks.at(-1)
  const isBitOp = micro?.commit.kind === 'setOutBit'
  const clean = text
    .replace(isBitOp ? /[^01]/g : /[^0-9a-fA-F]/g, '')
    .slice(0, isBitOp ? 1 : 2)
    .toLowerCase()

  function run(op: Parameters<typeof a1Field.step>[1]) {
    const result = a1Field.step(state, op)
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
    setState(a1Field.init(nextSeed, ASSIST_GUIDED))
    setText('')
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A1</p>
          <h2>GF(2⁸) 逐位运算单元</h2>
          <p className="hint">
            你不是填答案，而是这台 ALU：逐位开异或门、拨移位时钟、按最低位门控累加、查 3^k 表。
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
          <div className="task-card">
            <div className="task-head">
              <span className="task-index">
                {solved
                  ? '运算结束'
                  : `${micro?.label} · 微操作 ${state.pc + 1} / ${state.program.length}`}
              </span>
              <h3>
                {task
                  ? `${task.kind.toUpperCase()} · ${hex(task.a)}${task.kind === 'sum' || task.kind === 'mul' ? ` ⊗/⊕ ${hex(task.b)}` : ''}`
                  : '完成'}
              </h3>
            </div>
            <p className="hint">{solved ? '六项结果已锁存，逐项与域函数一致。' : micro?.rule}</p>

            <div className="lab-bitlane">
              <div className="lab-regs">
                <span>
                  寄存器 a <b>0x{hex(state.a)}</b>
                </span>
                <span>
                  寄存器 b <b>0x{hex(state.b)}</b>
                </span>
                <span>
                  累加器 acc <b>0x{hex(state.acc)}</b>
                </span>
                <span>
                  输出 out <b>0x{hex(state.out)}</b>
                </span>
                <span>
                  进位 carry <b>{state.carry}</b>
                </span>
                <span>
                  log 指针 <b>{state.logIndex}</b>
                </span>
                <span>
                  exp 指针 <b>{state.expIndex}</b>
                </span>
              </div>
              <div className="bitxor">
                <BitLane label="a" value={state.a} />
                <BitLane label="b" value={state.b} />
                <BitLane label="out" value={state.out} />
              </div>
            </div>

            <div className="op-row">
              <span className="badge">
                已锁存 {state.results.length} / {state.tasks.length} 项
              </span>
              <code className="rk-word">
                {state.results.map((r) => `0x${hex(r)}`).join('  ') || '—'}
              </code>
            </div>
          </div>
        </div>

        <aside className="op-panel">
          <h3>{solved ? '完成' : micro?.label}</h3>

          {!solved && micro ? (
            <>
              <p className="hint">{micro.rule}</p>
              {micro.kind === 'tick' ? (
                <div className="op-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => run({ kind: 'tick' })}
                  >
                    拨时钟 · {micro.label}
                  </button>
                </div>
              ) : (
                <div className="word-input">
                  <label className="hex-field">
                    <span>
                      {isBitOp
                        ? `第 ${micro.commit.kind === 'setOutBit' ? micro.commit.bit : 0} 位（0/1）`
                        : '写入寄存器（1 字节）'}
                    </span>
                    <input
                      className="hex-input"
                      value={clean}
                      placeholder={isBitOp ? '0' : '00'}
                      spellCheck={false}
                      inputMode="text"
                      onChange={(event) => setText(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && clean.length === (isBitOp ? 1 : 2))
                          run({ kind: 'value', value: Number.parseInt(clean, 16) })
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => run({ kind: 'value', value: Number.parseInt(clean, 16) })}
                    disabled={clean.length !== (isBitOp ? 1 : 2)}
                  >
                    写入
                  </button>
                </div>
              )}
              <div className="op-row">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => run({ kind: 'delegateRest' })}
                >
                  授权机器代做剩余 {state.program.length - state.pc} 步
                </button>
              </div>
            </>
          ) : null}
        </aside>
      </div>

      {task?.kind === 'inv' && !solved ? (
        <ExpTable logIndex={state.logIndex} expIndex={state.expIndex} />
      ) : null}

      {solved ? (
        <Recap
          rows={[
            { label: '微操作', value: `${state.pc} 步` },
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

function BitLane({ label, value }: { label: string; value: number }) {
  const bits = bitsOf(value)
  return (
    <div className="bitlane-row">
      <span className="bitlane-label">{label}</span>
      <span className="bitlane-bits">
        {BIT_ROWS.map((index) => (
          <span key={index} className={bits[index] ? 'bit is-one' : 'bit'}>
            {bits[index]}
          </span>
        ))}
      </span>
    </div>
  )
}

/** 3^k 表：玩家按表定位 log 指数与 exp 值 */
function ExpTable({ logIndex, expIndex }: { logIndex: number; expIndex: number }) {
  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>3^k 指数表（255 项）</h3>
        <p className="hint">
          找到值等于 a 的指数 k 写入 log 指针；再算 (255 − k) mod 255 写入 exp 指针，读出该行的值。
        </p>
      </div>
      <div className="lab-word-grid">
        {EXP_ROWS.map((i) => {
          const value = EXP3[i] as number
          const mark = i === logIndex ? ' is-log' : i === expIndex ? ' is-exp' : ''
          return (
            <span key={i} className={`lab-word-cell${mark}`}>
              {i}:{hex(value)}
            </span>
          )
        })}
      </div>
      <div className="op-row">
        <span className="badge">
          log 指针 {logIndex} → 3^{logIndex} = 0x{hex(EXP3[logIndex] ?? 0)}
        </span>
        <span className="badge">
          exp 指针 {expIndex} → 3^{expIndex} = 0x{hex(EXP3[expIndex] ?? 0)}
        </span>
      </div>
    </section>
  )
}
