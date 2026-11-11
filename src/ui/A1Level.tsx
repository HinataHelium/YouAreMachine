import { useMemo, useState } from 'react'
import { type A1State, type A1TaskKind, a1Field, describe } from '../chapters/a1-field'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { bitsOf, MULTIPLICATIVE_ORDER, mulRounds, polyString } from '../domains/aes'
import { BitHeader, BitRow, BitXor } from './BitXor'
import { Blueprint } from './Blueprint'
import { PowerTable } from './PowerTable'
import { Callout, HexInput, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'lab-one'
const LAYER_OF: Record<A1TaskKind, number> = { sum: 0, xtime: 1, mul: 2, inv: 3 }
const LAYER_NAME: Record<number, string> = { 0: '加法', 1: '乘 x', 2: '乘法', 3: '求逆' }

/** 每个任务为什么存在。看不懂题干时先读这一句。 */
const WHY: Record<A1TaskKind, string> = {
  sum: '目标是造一个 256 个元素、能做四则运算的系统。有限域的特征必须是素数，256 = 2⁸ 所以特征只能是 2 —— 于是 a + a = 0，加法被迫退化成逐位异或。不是你选了 XOR，是"每个元素都要有加法逆元"这件事逼出来的。',
  xtime:
    '乘以 x 就是把多项式每一项升一次。最高项 x⁷ 升上去变成 x⁸ 超界，用 m(x) 把 x⁸ 换回 x⁴+x³+x+1（0x1b）。所以"乘 x" = 左移一位 + 条件异或一次。',
  mul: '任意乘数 b 都能拆成 2 的幂之和：b = Σbᵢxⁱ。所以 a ⊗ b 就是若干个 a·xⁱ 的异或和 —— 只要反复做 xtime 再按位累加，八轮就够。',
  inv: 'AES 需要非线性，而域里最自然、最强的非线性就是取逆：a ↦ a⁻¹。由 a²⁵⁵ = 1 得 a⁻¹ = a²⁵⁴；用 3 的幂表则只是一次减法。',
}

export function A1Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A1State>(() => a1Field.init(START_SEED, ASSIST_GUIDED))
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [showBlueprint, setShowBlueprint] = useState(true)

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
            先看蓝图，再动手。你要造的不是一个算法，是一整套算术 —— 从比特开始往上搭。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.index} total={state.tasks.length} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      <Blueprint
        active={task ? LAYER_OF[task.kind] : undefined}
        open={showBlueprint}
        onToggle={() => setShowBlueprint((open) => !open)}
      />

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

              <div className="task-why">
                <span className="layer-chip">
                  第 {LAYER_OF[task.kind]} 层 · {LAYER_NAME[LAYER_OF[task.kind]]}
                </span>
                <p>{WHY[task.kind]}</p>
              </div>

              {task.kind === 'sum' ? (
                <>
                  <p className="hint">
                    多项式写法：<code>{polyString(task.a)}</code> +{' '}
                    <code>{polyString(task.b)}</code>，同类项系数相加 mod 2。
                  </p>
                  <BitHeader />
                  <BitXor a={task.a} b={task.b} guess={guess} />
                  <InputRow value={value} onChange={setValue} onSubmit={submitAnswer} />
                </>
              ) : null}

              {task.kind === 'xtime' ? (
                <>
                  <p className="hint">
                    最高位是 {bitsOf(task.a)[0]}，
                    {(task.a & 0x80) !== 0
                      ? ' 超界了 —— 按 m(x) 折回，⊕ 0x1b。'
                      : ' 没超界，左移即可。'}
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
                    在下面的表里找到 0x{toHex([task.a])}，看它是 3 的几次幂 k；逆元就是 3 的{' '}
                    {MULTIPLICATIVE_ORDER} − k 次幂。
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
      <p className="hint">八轮 shift-and-add。每一轮只看一件事：乘数的最低位是 1 还是 0。</p>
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

/**
 * 代数推导。不列定义，只讲"为什么下一步只能是这样"。
 * 每一步都是被上一步逼出来的 —— 这是这张面板唯一想传达的东西。
 */
function AlgebraPanel() {
  return (
    <>
      <div className="side-block">
        <h3>为什么是这两种运算</h3>
        <p className="hint">按顺序读。每一步都只由前一步决定，没有"随便选的"。</p>
      </div>

      <div className="side-block">
        <details open>
          <summary>0 · 目标：一个能做除法的 256 元系统</summary>
          <p>
            S-box 要靠「取逆元」拿非线性，而「每个非零元都有逆元」只在<b>域</b>里成立。
            所以整章的目标是：在 256 个元素上造一个域。
          </p>
          <p>
            有限域的元素个数必须是素数幂 <code>pⁿ</code>。256 = 2⁸，所以只能是 GF(2⁸)， 特征{' '}
            <code>p = 2</code>。这不是挑的，是算出来的。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details open>
          <summary>1 · 加法为什么只能是异或</summary>
          <p>
            特征为 2 意味着 <code>1 + 1 = 0</code>，于是每个元素都是自己的相反数：
            <code>a + a = 0</code>。加法不可能产生进位，只能是逐位异或。
          </p>
          <p>
            反过来看：如果坚持用整数加法，<code>255 + 1</code> 会溢出，255 就没有加法逆元 ——
            那就不是域，取逆元也无从谈起。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>2 · 为什么不能直接用 0…255 的整数</summary>
          <p>
            模 256 的整数不是域：2 没有逆元，还有零因子（<code>16 × 16 = 0</code>）。
            所以「数」的编码必须换 —— 把字节看成 GF(2) 上的多项式，系数就是它的 8 个比特。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>3 · 乘法为什么是「多项式相乘再取模」</summary>
          <p>
            整数里 ℤ 不是域，模一个<b>素数</b>才得到域 ℤ/p。多项式环 GF(2)[x] 同理： 模一个
            <b>不可约</b>多项式才得到域。
          </p>
          <p>
            AES 取 <code>m(x) = x⁸ + x⁴ + x³ + x + 1</code>（0x11B）。它不可约：
            <code>m(0) = m(1) = 1</code> 排除了 x 与 x+1，再排除所有二次、三次因式即可。
          </p>
          <p>
            取模保证结果次数 &lt; 8，于是乘积仍然是一个字节 —— 封闭性保住了。 若 m
            可约，商环里会冒出零因子，除法当场失效。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>4 · 于是「乘 x」长成了左移 + 条件异或</summary>
          <p>
            乘 x 就是每项升一次：<code>x⁶ → x⁷</code>。最高项 <code>x⁷ · x = x⁸</code> 超界， 按
            m(x) 换回：<code>x⁸ ≡ x⁴ + x³ + x + 1</code>，字节表示就是 <code>0x1b</code>。
          </p>
          <p>合起来一条规则：左移一位，最高位是 1 就异或 0x1b。这就是 xtime。</p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>5 · 任意乘法 = 一串 xtime 的异或</summary>
          <p>
            <code>b = Σ bᵢxⁱ</code>，所以 <code>a ⊗ b = ⊕ᵢ (bᵢ ? a·xⁱ : 0)</code>。 八轮：看 b
            的最低位、决定是否累加、a 升一次、b 右移一位。
          </p>
          <p className="hint">
            每一轮的判断都由 b 的最低位唯一决定 —— 机器没有自由意志，你也不该有。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>6 · 求逆为什么是 S-box 的地基</summary>
          <p>
            域里每个非零元都有唯一逆元，<code>a ↦ a⁻¹</code> 是整个域上非线性最强的映射之一，
            所以拿它当 S-box 的核心。
          </p>
          <p>
            由拉格朗日定理 <code>a²⁵⁵ = 1</code>，故 <code>a⁻¹ = a²⁵⁴</code>；用对数表更快：
            <code>a = 3ᵏ ⇒ a⁻¹ = 3^(255−k)</code> —— 乘法被降维成指数减法。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>7 · 附：为什么对数表的底必须是 0x03</summary>
          <p>
            AES 的 m(x) 不可约但<b>不本原</b>：<code>ord(x) = 51</code>，x 只生成 51 个元素的子群；
            而 <code>ord(x + 1) = 255</code>。所以底数只能取 0x03。
          </p>
          <p className="hint">255 = 3 · 5 · 17，51 = 3 · 17。差一个因子 5，就覆盖不满整个群。</p>
        </details>
      </div>
    </>
  )
}
