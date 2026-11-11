import { useMemo, useState } from 'react'
import { type A1State, a1Field, describe } from '../chapters/a1-field'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { bitsOf, MULTIPLICATIVE_ORDER, mulRounds, polyString, powerCycle } from '../domains/aes'
import { BitHeader, BitRow, BitXor } from './BitXor'
import { Callout, HexInput, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'lab-one'
const NIBBLE_RANGE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

export function A1Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A1State>(() => a1Field.init(START_SEED, ASSIST_GUIDED))
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const task = state.tasks[state.index]
  const solved = !task
  const guess = value.length === 2 ? Number.parseInt(value, 16) : null

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a1Field.init(nextSeed, ASSIST_GUIDED))
    setValue('')
    setError(null)
  }

  function submitAnswer() {
    if (value.length !== 2) return
    const result = a1Field.step(state, { kind: 'answer', value: Number.parseInt(value, 16) })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setValue('')
  }

  function decide(take: boolean) {
    const result = a1Field.step(state, { kind: 'round', take })
    setState(result.state)
    setError(result.ok ? null : result.misstep.message)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A1</p>
          <h2>GF(2⁸) 实验室</h2>
          <p className="hint">
            把字节当成 GF(2) 上的多项式算，而不是当成整数。加、乘、乘 x、求逆，各来一遍。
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

      <div className="level-body">
        <div className="task-card">
          {task ? (
            <>
              <div className="task-head">
                <span className="task-index">
                  第 {state.index + 1} / {state.tasks.length} 题
                </span>
                <h3>{describe(task)}</h3>
              </div>

              {task.kind === 'sum' ? (
                <>
                  <p className="hint">
                    域加法就是逐位异或：同类项系数相加 mod 2，永不进位。多项式写法：
                    <code> {polyString(task.a)} </code>+<code> {polyString(task.b)} </code>
                  </p>
                  <BitHeader />
                  <BitXor a={task.a} b={task.b} guess={guess} />
                  <InputRow value={value} onChange={setValue} onSubmit={submitAnswer} />
                </>
              ) : null}

              {task.kind === 'xtime' ? (
                <>
                  <p className="hint">
                    乘 x 就是整体左移一位。最高位是 {bitsOf(task.a)[0]}，
                    {(task.a & 0x80) !== 0
                      ? ' 溢出 —— 要按 m(x) 折回，也就是 ⊕ 0x1b。'
                      : ' 没有溢出，左移即可。'}
                  </p>
                  <div className="bitxor">
                    <BitRow label="a" value={task.a} bits={bitsOf(task.a)} />
                    <BitRow
                      label="a<<1"
                      value={(task.a << 1) & 0xff}
                      bits={bitsOf((task.a << 1) & 0xff)}
                    />
                    {(task.a & 0x80) !== 0 ? (
                      <>
                        <div className="bitxor-rule" />
                        <BitRow label="⊕1b" value={0x1b} bits={bitsOf(0x1b)} />
                      </>
                    ) : null}
                  </div>
                  <InputRow value={value} onChange={setValue} onSubmit={submitAnswer} />
                </>
              ) : null}

              {task.kind === 'mul' ? <MulLab state={state} onDecide={decide} /> : null}

              {task.kind === 'inv' ? (
                <>
                  <p className="hint">
                    在下面的 3<sup>k</sup> 表里找到 0x{toHex([task.a])}，看它是 3 的几次幂；
                    逆元就是 3 的 {MULTIPLICATIVE_ORDER} 减去该次数 次幂（因为 a<sup>255</sup> =
                    1）。
                  </p>
                  <PowerTable />
                  <InputRow value={value} onChange={setValue} onSubmit={submitAnswer} />
                </>
              ) : null}
            </>
          ) : (
            <p className="hint">这一组题做完了。</p>
          )}
        </div>

        <aside className="side">
          <AlgebraPanel />
        </aside>
      </div>

      {solved ? (
        <Recap
          rows={[
            { label: '题目', value: `${state.tasks.length} 题全部完成` },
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

function InputRow({
  value,
  onChange,
  onSubmit,
}: {
  value: string
  onChange: (next: string) => void
  onSubmit: () => void
}) {
  return (
    <div className="op-row">
      <HexInput
        value={value}
        onChange={onChange}
        onEnter={onSubmit}
        autoFocus
        label="结果 ="
        placeholder="00"
      />
      <button
        type="button"
        className="btn btn-primary"
        onClick={onSubmit}
        disabled={value.length !== 2}
      >
        填入
      </button>
    </div>
  )
}

function MulLab({ state, onDecide }: { state: A1State; onDecide: (take: boolean) => void }) {
  const cursor = state.cursor
  const task = state.tasks[state.index]
  const rounds = useMemo(
    () => (task && task.kind === 'mul' ? mulRounds(task.a, task.b) : []),
    [task],
  )

  if (!task || task.kind !== 'mul') return null

  return (
    <>
      <p className="hint">
        8 轮 shift-and-add：每一轮看乘数的最低位，是 1 就异或累加；然后把被乘数乘 x、乘数右移一位。
      </p>
      <table className="mul-table">
        <thead>
          <tr>
            <th>轮</th>
            <th>被乘数</th>
            <th>乘数</th>
            <th>b0</th>
            <th>累加器</th>
          </tr>
        </thead>
        <tbody>
          {rounds.map((row, index) => {
            const current = cursor?.round === index
            const past = cursor ? index < cursor.round : true

            // 还没走到的轮次一律遮住，否则答案直接摊在桌上
            if (!past && !current) {
              return (
                <tr key={row.round} className="is-future">
                  <td>{row.round + 1}</td>
                  <td colSpan={4}>—</td>
                </tr>
              )
            }

            const multiplicand = current ? (cursor?.a as number) : row.multiplicand
            const multiplier = current ? (cursor?.b as number) : row.multiplier
            const accumulator = current ? (cursor?.acc as number) : row.nextAccumulator

            return (
              <tr key={row.round} className={current ? 'is-current' : 'is-past'}>
                <td>{row.round + 1}</td>
                <td>
                  0x{toHex([multiplicand])}
                  <span className="mul-poly">{polyString(multiplicand)}</span>
                </td>
                <td>0x{toHex([multiplier])}</td>
                <td>{current ? '?' : row.take ? 1 : 0}</td>
                <td>0x{toHex([accumulator])}</td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {cursor ? (
        <div className="mul-decision">
          <div className="mul-state">
            <span>
              被乘数 <code>0x{toHex([cursor.a])}</code>
            </span>
            <span>
              乘数 <code>0x{toHex([cursor.b])}</code> = {bitsOf(cursor.b).join('')}
            </span>
            <span>
              累加器 <code>0x{toHex([cursor.acc])}</code>
            </span>
          </div>
          <p className="hint">这一轮要不要把被乘数异或进累加器？</p>
          <div className="op-row">
            <button type="button" className="btn" onClick={() => onDecide(false)}>
              不异或（b0 = 0）
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onDecide(true)}>
              异或（b0 = 1）
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}

function PowerTable() {
  const cycle = useMemo(() => powerCycle(0x03), [])
  return (
    <div className="power-table">
      <div className="power-head">
        3<sup>k</sup> 表 · k = 0 … 254 · 3 = x + 1（生成元）
      </div>
      <div className="power-grid">
        {NIBBLE_RANGE.map((row) => (
          <PowerRow key={`row-${row}`} row={row} cycle={cycle} />
        ))}
      </div>
    </div>
  )
}

function PowerRow({ row, cycle }: { row: number; cycle: readonly number[] }) {
  return (
    <>
      <span className="power-index">{row * 16}</span>
      {NIBBLE_RANGE.map((column) => {
        const exponent = row * 16 + column
        const value = cycle[exponent]
        if (value === undefined) return <span key={`k-${exponent}`} className="power-cell" />
        return (
          <span
            key={`k-${exponent}`}
            className="power-cell"
            title={`3^${exponent} = 0x${toHex([value])}`}
          >
            {toHex([value])}
          </span>
        )
      })}
    </>
  )
}

function AlgebraPanel() {
  return (
    <>
      <div className="side-block">
        <h3>代数结构</h3>
        <details open>
          <summary>1. GF(2) 与「特征 2」</summary>
          <p>
            GF(2) = {'{'}0, 1{'}'}，加法是异或、乘法是与。它是个域，而且 <code>1 + 1 = 0</code>。
            这个"特征 2"导致所有加法都不进位，也导致 <code>a = -a</code>。
          </p>
          <p>一个字节就是 GF(2) 上一个 8 次以下的多项式，系数是它的 8 个比特。</p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>2. 为什么要模一个不可约多项式</summary>
          <p>
            GF(2)[x] 只是多项式环，除法不封闭。模掉 <code>m(x)</code> 得到商环
            GF(2)[x]/(m)，当且仅当 m 不可约时，这个商环才是域。
          </p>
          <p>
            AES 取 <code>m(x) = x⁸ + x⁴ + x³ + x + 1</code>（0x11B）。它在 GF(2) 上不可约：
            <code>m(0) = m(1) = 1</code> 排除了 x 与 x+1，再排除所有二次、三次因式即可。
          </p>
          <p className="hint">反例：模 x⁸ 的话，x 没有逆元，整个结构塌成一个环而不是域。</p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>3. 乘法群是循环群（这里有个坑）</summary>
          <p>
            非零元素在乘法下构成 {MULTIPLICATIVE_ORDER} 阶群，{MULTIPLICATIVE_ORDER} = 3 · 5 · 17，
            而且是循环群。
          </p>
          <p>
            <strong>但 x 不是生成元。</strong> AES 的 m(x) 不可约却不本原：<code>ord(x) = 51</code>
            ， x 只生成 51 个元素的子群。所以做对数表必须拿 <code>x + 1 = 0x03</code>{' '}
            当底，它的阶才是 255。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>4. 逆元与对数表</summary>
          <p>
            由拉格朗日定理 <code>a²⁵⁵ = 1</code>，所以 <code>a⁻¹ = a²⁵⁴</code>。这是最直接的算法。
          </p>
          <p>
            更快的是对数表：若 <code>a = 3ᵏ</code>，则 <code>a⁻¹ = 3^(255-k)</code>。
            乘法被降维成指数加法 —— 这就是"群同构"的实用价值。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>5. 顺带一提：弗罗贝尼乌斯</summary>
          <p>
            <code>φ(a) = a²</code> 是 GF(2⁸) 的域自同构，且是 GF(2)-线性的：
            <code>(a+b)² = a² + b²</code>。
          </p>
          <p className="hint">
            S-box 那个"先求逆、再仿射"的结构给了它极强的非线性，但也正因为代数结构太干净，
            才被插值攻击和代数攻击长期盯上 —— AES 靠轮数和密钥扩展把它救回来。
          </p>
        </details>
      </div>
    </>
  )
}
