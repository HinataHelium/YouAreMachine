import { useState } from 'react'
import { type A0State, a0Bytes } from '../chapters/a0-bytes'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { Matrix } from './Matrix'
import { Callout, Progress, Recap, randomSeed, usePulses } from './shared'

const START_SEED = 'first-byte'

export function A0Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A0State>(() => a0Bytes.init(START_SEED, ASSIST_GUIDED))
  const [error, setError] = useState<string | null>(null)
  const [wrongCell, setWrongCell] = useState<number | null>(null)
  const [hintOn, setHintOn] = useState(false)
  const [pulses, firePulses] = usePulses()

  const solved = a0Bytes.status(state) === 'solved'
  const expected = a0Bytes.expected(state)
  const hintCell = hintOn && expected ? expected.row + 4 * expected.column : null
  const current = state.placed < 16 ? (state.bytes[state.placed] as number) : null

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a0Bytes.init(nextSeed, ASSIST_GUIDED))
    setError(null)
    setWrongCell(null)
  }

  function handlePick(index: number) {
    if (solved) return
    const row = index % 4
    const column = Math.floor(index / 4)
    const result = a0Bytes.step(state, { kind: 'place', row, column })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      setWrongCell(index)
      return
    }
    setError(null)
    setWrongCell(null)
    firePulses([index])
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A0</p>
          <h2>成为字节</h2>
          <p className="hint">
            16 个字节按<strong>列</strong>往下走，不是按行走。第 i 个字节落在 r = i%4、c = i/4。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.placed} total={16} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      <div className="buffer">
        {state.bytes.map((byte, index) => {
          const placed = index < state.placed
          const active = index === state.placed
          // 定长按位置排列的字节条，下标就是身份
          const id = `byte-${index}-${byte}`
          return (
            <span
              key={id}
              className={['buffer-byte', placed ? 'is-placed' : '', active ? 'is-active' : '']
                .filter(Boolean)
                .join(' ')}
            >
              {toHex([byte])}
            </span>
          )
        })}
      </div>

      {current !== null ? (
        <Callout title={`第 ${state.placed} 个字节：0x${toHex([current])}`}>
          它应该落在哪一格？
        </Callout>
      ) : null}

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="level-body">
        <Matrix
          cells={state.cells}
          caption="状态矩阵（列主序）"
          done={Array.from({ length: state.placed }, (_, index) => {
            const row = index % 4
            const column = Math.floor(index / 4)
            return row + 4 * column
          })}
          wrong={wrongCell === null ? [] : [wrongCell]}
          hint={hintCell}
          pulses={pulses}
          onPick={solved ? undefined : handlePick}
        />

        <aside className="side">
          <div className="side-block">
            <h3>为什么是列主序</h3>
            <p>
              AES 把 128 位明文分成 4 组、每组 4 字节。第 0 组是 in[0..3]，它填的是矩阵的
              <strong>第 0 列</strong>， 从上到下。所以你会看到第 1 个字节往下走，而不是往右走。
            </p>
            <p className="hint">写错这一层，后面十轮全错。</p>
          </div>
          <div className="side-block">
            <h3>提示</h3>
            <label className="toggle">
              <input
                type="checkbox"
                checked={hintOn}
                onChange={(event) => setHintOn(event.target.checked)}
              />
              <span>高亮正确格子</span>
            </label>
            <p className="hint">默认是关的：列主序 i%4 / i/4 自己算。实在卡住再勾开对照。</p>
          </div>
          <div className="side-block">
            <h3>本关</h3>
            <p className="hint">
              seed <code>{seed}</code>
            </p>
            <button type="button" className="btn" onClick={() => startWith(randomSeed())}>
              换一题
            </button>
          </div>
        </aside>
      </div>

      {solved ? (
        <Recap
          rows={[
            { label: '错误次数', value: String(state.mistakes) },
            { label: '放置字节', value: '16 / 16' },
            {
              label: '得到的矩阵',
              value: Array.from({ length: 4 }, (_, row) =>
                Array.from({ length: 4 }, (_, column) =>
                  toHex([state.cells[row + 4 * column] as number]),
                ).join(' '),
              ).join('  /  '),
            },
          ]}
          onReplay={() => startWith(seed)}
          onNew={() => startWith(randomSeed())}
        />
      ) : null}
    </section>
  )
}
