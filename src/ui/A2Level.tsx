import { useState } from 'react'
import { type A2State, a2Sbox } from '../chapters/a2-sbox'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { inv, rotl8, SBOX } from '../domains/aes'
import { BitHeader, type BitOperand, BitStack } from './BitXor'
import { Blueprint } from './Blueprint'
import { PowerTable } from './PowerTable'
import { Callout, HexInput, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'derive-one'
const HEX_RANGE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

const WHY = {
  inverse:
    'S-box 的非线性全部来自这一步。域里每个非零元都有唯一逆元，a ↦ a⁻¹ 是个双射，但它和任何线性映射都差得极远 —— 这正是分组密码需要的东西。',
  affine:
    '光有逆元还不够：a ↦ a⁻¹ 的代数结构太干净，能被插值描述。仿射变换是 GF(2)-线性的，把逆元的位模式打散，同时保证整体仍是双射。',
} as const

export function A2Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A2State>(() => a2Sbox.init(START_SEED, ASSIST_GUIDED))
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [showBlueprint, setShowBlueprint] = useState(true)

  const task = state.tasks[state.index]
  const solved = !task
  const guess = value.length === 2 ? Number.parseInt(value, 16) : null

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a2Sbox.init(nextSeed, ASSIST_GUIDED))
    setValue('')
    setError(null)
  }

  function submit() {
    if (value.length !== 2) return
    const result = a2Sbox.step(state, { kind: 'answer', value: Number.parseInt(value, 16) })
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setValue('')
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A2</p>
          <h2>从零推导 S-box</h2>
          <p className="hint">
            这张表不是抄来的。它只有两步：求逆，再做一次仿射变换。四个字节，亲手走一遍。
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
        active={4}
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
                <h3>
                  {task.stage === 'inverse' ? '求逆元' : '仿射变换'} · 0x{toHex([task.input])}
                </h3>
              </div>

              <div className="task-why">
                <span className="layer-chip">第 4 层 · S-box</span>
                <p>{WHY[task.stage]}</p>
              </div>

              {task.stage === 'inverse' ? (
                <>
                  <p className="hint">
                    在 3<sup>k</sup> 表里找到 0x{toHex([task.input])}，记下指数 k； 逆元就是 3 的
                    255 − k 次幂那一格。
                  </p>
                  <PowerTable />
                  <SubmitRow value={value} onChange={setValue} onSubmit={submit} />
                </>
              ) : (
                <>
                  <p className="hint">
                    你刚求出 b = 0x{toHex([inv(task.input)])}。现在做六路异或： b ⊕ b≪1 ⊕ b≪2 ⊕ b≪3
                    ⊕ b≪4 ⊕ 0x63，其中 ≪n 是<b>循环</b>左移 n 位。
                  </p>
                  <BitHeader />
                  <BitStack rows={affineRows(inv(task.input))} guess={guess} showCounts />
                  <p className="hint">
                    「1 的个数」那一行是每列的奇偶：奇数个 1 得 1，偶数个得
                    0。这就是六路异或的捷径。
                  </p>
                  <SubmitRow value={value} onChange={setValue} onSubmit={submit} />
                </>
              )}
            </>
          ) : (
            <p className="hint">四个字节全部推完。</p>
          )}
        </div>

        <aside className="side">
          <WhyPanel />
        </aside>
      </div>

      {solved ? <SboxReveal derived={state.derived} /> : null}

      {solved ? (
        <Recap
          rows={[
            { label: '亲手推导', value: `${state.derived.length} / 256 格` },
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

function SubmitRow({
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

function affineRows(b: number): BitOperand[] {
  return [
    { label: 'b', value: b },
    { label: 'r1', value: rotl8(b, 1) },
    { label: 'r2', value: rotl8(b, 2) },
    { label: 'r3', value: rotl8(b, 3) },
    { label: 'r4', value: rotl8(b, 4) },
    { label: '63', value: 0x63 },
  ]
}

/** 通关后把整张表算出来，逐格淡入 */
function SboxReveal({ derived }: { derived: readonly number[] }) {
  const derivedSet = new Set(derived)
  return (
    <section className="sbox-reveal">
      <div className="reveal-head">
        <h3>整张表</h3>
        <p className="hint">
          256 个值全部来自同一条式子：S(a) = 仿射(a⁻¹)。没有一个例外，也没有一个魔法常量。
        </p>
      </div>
      <div className="sbox-grid built">
        <span className="axis corner">S</span>
        {HEX_RANGE.map((column) => (
          <span key={`h-${column}`} className="axis">
            {column.toString(16)}
          </span>
        ))}
        {HEX_RANGE.map((row) => (
          <Row key={`r-${row}`} row={row} derivedSet={derivedSet} />
        ))}
      </div>
      <p className="hint">
        高亮的是你亲手推的那 {derived.length} 格。其余 252 格用了同一条式子 —— 这就是 S-box
        的全部秘密。
      </p>
    </section>
  )
}

function Row({ row, derivedSet }: { row: number; derivedSet: Set<number> }) {
  return (
    <>
      <span className="axis">{row.toString(16)}</span>
      {HEX_RANGE.map((column) => {
        const index = row * 16 + column
        const value = SBOX[index] as number
        const isDerived = derivedSet.has(index)
        return (
          <span
            key={`c-${index}`}
            className={isDerived ? 'sbox-cell built-cell is-derived' : 'sbox-cell built-cell'}
            style={{ animationDelay: `${index * 1.5}ms` }}
            title={`S[0x${toHex([index])}] = 0x${toHex([value])}`}
          >
            {toHex([value])}
          </span>
        )
      })}
    </>
  )
}

function WhyPanel() {
  return (
    <>
      <div className="side-block">
        <h3>为什么是「求逆 + 仿射」</h3>
        <p className="hint">S-box 要同时满足：双射、非线性足够强、实现足够简单。</p>
      </div>

      <div className="side-block">
        <details open>
          <summary>1 · 为什么要一个双射</summary>
          <p>
            SubBytes 必须可逆，否则解密无从下手。所以 S-box 必须是 256 个字节上的一个置换 ——
            每个输入映到唯一输出，不重不漏。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details open>
          <summary>2 · 为什么要非线性</summary>
          <p>
            如果 S-box 是线性的（或仿射的），那么整个 AES 就退化成一堆可解的线性方程 ——
            几组明文密文对就能解出密钥。非线性是分组密码的命根子。
          </p>
          <p>
            在域里，最自然又有强非线性的映射就是取逆：<code>a ↦ a⁻¹</code>。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>3 · 那为什么还要再加一层仿射</summary>
          <p>
            因为单纯的逆映射代数结构太干净：它就是一个单项式 <code>a ↦ a²⁵⁴</code>，
            可以用插值多项式精确描述，给了代数攻击可乘之机。
          </p>
          <p>
            再复合一个 GF(2)-线性的仿射变换，把位模式打散；因为是线性双射复合双射，
            整体仍然是双射，但非线性度更高。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>4 · 0x63 这个常数在补什么</summary>
          <p>
            加上 0x63 之后，S-box 没有不动点（<code>S(a) ≠ a</code>），也没有反不动点 （
            <code>S(a) ≠ ¬a</code>）。这堵掉了几类最省事的结构关系。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>5 · 代价：结构太干净也不是好事</summary>
          <p className="hint">
            正因为 S-box 有精确的代数描述，它长期是代数攻击和插值攻击的靶子。 AES
            靠轮数、密钥扩展和列混合把这条捷径堵回去 —— 但这也是为什么 「AES 的 S-box
            有代数结构」至今仍是一个被反复讨论的话题。
          </p>
        </details>
      </div>
    </>
  )
}
