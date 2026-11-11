import { useEffect, useState } from 'react'
import {
  type A5Op,
  type A5Phase,
  type A5State,
  a5Round,
  mixColumnBreakdown,
} from '../chapters/a5-round'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED, runToEnd } from '../core/machine'
import { BitHeader, BitXor } from './BitXor'
import { Matrix } from './Matrix'
import { SboxTable } from './SboxTable'
import { type ShiftAnim, ShiftBoard } from './ShiftBoard'
import { Callout, HexInput, Progress, Recap, randomSeed, usePulses } from './shared'

const START_SEED = 'round-one'
const TOTAL_STEPS = 40

const PHASE_ORDER: readonly A5Phase[] = ['sub', 'shift', 'mix', 'ark']

const PHASE_META: Record<A5Phase, { label: string; detail: string }> = {
  sub: { label: 'SubBytes', detail: '每个字节查一次 S-box' },
  shift: { label: 'ShiftRows', detail: '第 r 行循环左移 r 字节' },
  mix: { label: 'MixColumns', detail: '每列在 GF(2⁸) 上乘固定矩阵' },
  ark: { label: 'AddRoundKey', detail: '与本轮密钥逐字节异或' },
  done: { label: '完成', detail: '这一轮的四步都走完了' },
}

const PHASE_WEIGHT = [16, 4, 4, 16]

export function A5Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A5State>(() => a5Round.init(START_SEED, ASSIST_GUIDED))
  const [selected, setSelected] = useState<number | null>(null)
  const [value, setValue] = useState('')
  const [mixValues, setMixValues] = useState<string[]>(['', '', '', ''])
  const [error, setError] = useState<string | null>(null)
  const [wrongCells, setWrongCells] = useState<readonly number[]>([])
  const [ops, setOps] = useState(0)
  const [auto, setAuto] = useState(0)
  const [pulses, firePulses] = usePulses()
  const [shiftAnim, setShiftAnim] = useState<ShiftAnim | null>(null)

  const phase = state.phase
  const solved = phase === 'done'

  // 换阶段就把选中和输入清干净，避免上一阶段的上下文残留。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只应在阶段变化时清理，body 里全是稳定的 setter
  useEffect(() => {
    setSelected(null)
    setValue('')
    setMixValues(['', '', '', ''])
  }, [phase])

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a5Round.init(nextSeed, ASSIST_GUIDED))
    setSelected(null)
    setValue('')
    setMixValues(['', '', '', ''])
    setError(null)
    setWrongCells([])
    setOps(0)
    setAuto(0)
  }

  function dispatch(op: A5Op): boolean {
    const result = a5Round.step(state, op)
    setState(result.state)

    if (!result.ok) {
      setError(result.misstep.message)
      setWrongCells(cellsOf(op))
      return false
    }

    setError(null)
    setWrongCells([])
    setOps((count) => count + 1)
    firePulses(cellsOf(op))
    setSelected(null)
    setValue('')
    setMixValues(['', '', '', ''])
    return true
  }

  function handlePick(index: number) {
    if (solved) return
    const row = index % 4
    const column = Math.floor(index / 4)

    if (phase === 'sub' || phase === 'ark') {
      if (state.flags[index]) return
      setSelected(index)
      setValue('')
      return
    }
    if (phase === 'shift') {
      if (state.flags[row]) return
      setSelected(row)
      return
    }
    if (phase === 'mix') {
      if (state.flags[column]) return
      setSelected(column)
      setMixValues(['', '', '', ''])
    }
  }

  function submitCell(kind: 'sub' | 'ark') {
    if (selected === null || value.length !== 2) return
    dispatch({ kind, cell: selected, value: Number.parseInt(value, 16) })
  }

  function submitMix() {
    if (selected === null || mixValues.some((entry) => entry.length !== 2)) return
    dispatch({
      kind: 'mix',
      column: selected,
      values: mixValues.map((entry) => Number.parseInt(entry, 16)),
    })
  }

  function pickRow(row: number) {
    if (solved || phase !== 'shift') return
    if (state.flags[row]) return
    setSelected(row)
  }

  /**
   * 先落状态，再放动画：动画渲染的是"位移前"的那 4 个字节，
   * 滑到位之后画面正好等于新状态，动画结束时切回静态渲染不会有跳变。
   */
  function applyShift(offset: number) {
    if (selected === null) return
    const from = [0, 1, 2, 3].map((column) => state.state[selected + 4 * column] as number)
    const ok = dispatch({ kind: 'shift', row: selected, offset })
    if (ok) setShiftAnim({ row: selected, offset, from })
  }

  function trustRest() {
    const run = runToEnd(a5Round, state)
    const final = run.states.at(-1)
    if (final) setState(final)
    setAuto((count) => count + run.ops.length)
    setSelected(null)
    setValue('')
    setMixValues(['', '', '', ''])
    setError(null)
    setWrongCells([])
  }

  const phaseIndex = solved ? PHASE_ORDER.length : PHASE_ORDER.indexOf(phase)
  const mixInput =
    phase === 'mix' && selected !== null
      ? [0, 1, 2, 3].map((row) => state.phaseInput[row + 4 * selected] as number)
      : null
  const breakdown = mixInput ? mixColumnBreakdown(mixInput) : null

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A5</p>
          <h2>一轮</h2>
          <p className="hint">
            SubBytes → ShiftRows → MixColumns → AddRoundKey，一步都不能跳。起点是「明文 ⊕ 轮密钥
            0」。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={overallProgress(state)} total={TOTAL_STEPS} />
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

      <ol className="phase-steps">
        {PHASE_ORDER.map((item, index) => {
          const status = index < phaseIndex ? 'done' : index === phaseIndex ? 'active' : 'todo'
          return (
            <li key={item} className={`phase-step phase-${status}`}>
              <span className="phase-index">{index + 1}</span>
              <span className="phase-label">{PHASE_META[item].label}</span>
              <span className="phase-detail">{PHASE_META[item].detail}</span>
            </li>
          )
        })}
      </ol>

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="level-body">
        <div className="stage">
          {phase === 'shift' ? (
            <ShiftBoard
              cells={state.state}
              selected={selected}
              done={state.flags.flatMap((flag, row) => (flag ? [row] : []))}
              anim={shiftAnim}
              onPick={pickRow}
              onAnimationEnd={() => setShiftAnim(null)}
            />
          ) : (
            <Matrix
              cells={state.state}
              caption="当前状态"
              selected={phase === 'sub' || phase === 'ark' ? selected : null}
              marked={phase === 'mix' && selected !== null ? columnCells(selected) : []}
              done={doneCells(state)}
              wrong={wrongCells}
              pulses={pulses}
              onPick={solved ? undefined : handlePick}
            />
          )}
          {phase === 'ark' ? (
            <Matrix cells={state.roundKey1} caption="轮密钥 1" compact accent />
          ) : null}
        </div>

        <aside className="op-panel">
          <h3>{PHASE_META[phase].label}</h3>

          {solved ? <p className="hint">这一轮走完了。上面就是进入第 2 轮之前的状态。</p> : null}

          {phase === 'sub' ? (
            selected === null ? (
              <p className="hint">
                点矩阵里一个还没处理的格子，然后用键盘输入两位十六进制，或直接点下方 S-box
                表里的表项。
              </p>
            ) : (
              <>
                <p className="hint">
                  r{selected % 4}c{Math.floor(selected / 4)} · 输入字节 0x
                  {toHex([state.phaseInput[selected] as number])}
                </p>
                <div className="op-row">
                  <HexInput
                    key={selected}
                    value={value}
                    onChange={setValue}
                    onEnter={() => submitCell('sub')}
                    autoFocus
                    label="S[ ] ="
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => submitCell('sub')}
                    disabled={value.length !== 2}
                  >
                    填入
                  </button>
                </div>
                <p className="hint">引导模式：下表里发光的那一格就是答案，直接点它也行。</p>
              </>
            )
          ) : null}

          {phase === 'shift' ? (
            selected === null ? (
              <p className="hint">点上面任意一行，选中它，然后决定左移几位。</p>
            ) : (
              <>
                <p className="hint">第 {selected} 行应该循环左移几个字节？</p>
                <div className="op-row">
                  {[0, 1, 2, 3].map((offset) => (
                    <button
                      key={offset}
                      type="button"
                      className="btn"
                      onClick={() => applyShift(offset)}
                    >
                      左移 {offset}
                    </button>
                  ))}
                </div>
                <p className="hint">滑出去的那几格会从右端接回来 —— 这就是"循环"位移。</p>
              </>
            )
          ) : null}

          {phase === 'mix' ? (
            selected === null ? (
              <p className="hint">点矩阵里任意格子，会选中它所在的整列。</p>
            ) : (
              <>
                <p className="hint">
                  第 {selected} 列：每行做一次 GF(2⁸) 上的线性组合，再逐字节异或。
                </p>
                {breakdown ? (
                  <div className="mix-breakdown">
                    {breakdown.map((out, row) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 四行输出是定长按行排列的，行号即身份
                      <div key={`out-${row}`} className="mix-row">
                        <span className="mix-formula">
                          {out.terms.map((term, index) => (
                            <span key={`term-${term.coefficient}-${term.input}`}>
                              {index > 0 ? ' ⊕ ' : ''}
                              {toHex([term.coefficient])}·{toHex([term.input])}
                            </span>
                          ))}
                        </span>
                        <span className="mix-result">= {toHex([out.result])}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="op-row">
                  {[0, 1, 2, 3].map((row) => (
                    <HexInput
                      key={row}
                      label={`r${row}`}
                      value={mixValues[row] as string}
                      onChange={(next) =>
                        setMixValues((previous) =>
                          previous.map((entry, index) => (index === row ? next : entry)),
                        )
                      }
                      onEnter={row === 3 ? submitMix : undefined}
                    />
                  ))}
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={submitMix}
                    disabled={mixValues.some((entry) => entry.length !== 2)}
                  >
                    填入
                  </button>
                </div>
              </>
            )
          ) : null}

          {phase === 'ark' ? (
            selected === null ? (
              <p className="hint">
                点一个格子，把它和轮密钥逐位异或。右边已经列出比特，照着看就行。
              </p>
            ) : (
              <>
                <BitHeader />
                <BitXor
                  a={state.phaseInput[selected] as number}
                  b={state.roundKey1[selected] as number}
                  guess={value.length === 2 ? Number.parseInt(value, 16) : null}
                />
                <p className="hint">异或就是逐位比较：不同得 1，相同得 0，不进位。</p>
                <div className="op-row">
                  <HexInput
                    key={selected}
                    value={value}
                    onChange={setValue}
                    onEnter={() => submitCell('ark')}
                    autoFocus
                    label="结果 ="
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => submitCell('ark')}
                    disabled={value.length !== 2}
                  >
                    填入
                  </button>
                </div>
              </>
            )
          ) : null}
        </aside>
      </div>

      {phase === 'sub' ? (
        <SboxTable
          input={selected === null ? null : (state.phaseInput[selected] as number)}
          onPick={(picked) => {
            if (selected === null) return
            dispatch({ kind: 'sub', cell: selected, value: picked })
          }}
          disabled={selected === null}
        />
      ) : null}

      <details className="origin">
        <summary>起点是从哪来的</summary>
        <div className="origin-grid">
          <Matrix cells={state.plaintext} caption="明文" compact />
          <Matrix cells={state.roundKey0} caption="轮密钥 0" compact />
          <Matrix cells={state.initial} caption="起点 = 明文 ⊕ 轮密钥 0" compact accent />
        </div>
        <p className="hint">
          真实加密每轮开始前都要异或轮密钥。这一步只是 16 次按位异或，所以直接给你了。
        </p>
      </details>

      {solved ? (
        <Recap
          rows={[
            { label: '亲手操作', value: `${ops} / ${TOTAL_STEPS}` },
            { label: '机器代做', value: String(auto) },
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

function overallProgress(state: A5State): number {
  if (state.phase === 'done') return TOTAL_STEPS
  const index = PHASE_ORDER.indexOf(state.phase)
  let done = 0
  for (let i = 0; i < index; i++) done += PHASE_WEIGHT[i] as number
  return done + state.flags.filter(Boolean).length
}

function doneCells(state: A5State): number[] {
  if (state.phase === 'done') return Array.from({ length: 16 }, (_, index) => index)
  if (state.phase === 'sub' || state.phase === 'ark') {
    const cells: number[] = []
    state.flags.forEach((flag, index) => {
      if (flag) cells.push(index)
    })
    return cells
  }
  const cells: number[] = []
  state.flags.forEach((flag, target) => {
    if (!flag) return
    for (let k = 0; k < 4; k++) {
      cells.push(state.phase === 'shift' ? target + 4 * k : k + 4 * target)
    }
  })
  return cells
}

function cellsOf(op: A5Op): number[] {
  switch (op.kind) {
    case 'sub':
    case 'ark':
      return [op.cell]
    case 'shift':
      return [0, 1, 2, 3].map((k) => op.row + 4 * k)
    default:
      return [0, 1, 2, 3].map((k) => k + 4 * op.column)
  }
}

function columnCells(column: number): number[] {
  return [0, 1, 2, 3].map((k) => k + 4 * column)
}
