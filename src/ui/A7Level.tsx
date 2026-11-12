import { useState } from 'react'
import {
  A7_SPOT,
  type A7OpId,
  a7Decrypt,
  DECRYPT_STEPS,
  type DecryptStep,
  OP_LABEL,
  ORDER_ANSWER,
} from '../chapters/a7-decrypt'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { Matrix } from './Matrix'
import { SboxTable } from './SboxTable'
import { Callout, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'undo-one'
const SLOTS = [0, 1, 2, 3]
const ENCRYPT_ORDER = ['SubBytes', 'ShiftRows', 'MixColumns', 'AddRoundKey']
const PALETTE: readonly A7OpId[] = ['invsub', 'invshift', 'invmix', 'ark']
const INV_MIX_ROWS = [
  [0x0e, 0x0b, 0x0d, 0x09],
  [0x09, 0x0e, 0x0b, 0x0d],
  [0x0d, 0x09, 0x0e, 0x0b],
  [0x0b, 0x0d, 0x09, 0x0e],
] as const

const STEP_HINT: Record<string, string> = {
  ark: 'AddRoundKey 是自逆的：再异或一次同样的轮密钥就还原了。',
  invshift: '第 r 行在加密时左移了 r 字节，解密就右移 r 字节。这一步没有取值，确认即可。',
  invsub: '在 S-box 表里找「值等于输入」的那一格，读它的行和列 —— 那就是逆 S-box 的答案。',
  invmix: '逆列混合乘的是 [0e 0b 0d 09; 09 0e 0b 0d; 0d 09 0e 0b; 0b 0d 09 0e]。',
}

export function A7Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState(() => a7Decrypt.init(START_SEED, ASSIST_GUIDED))
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const orderDone = state.order.length === ORDER_ANSWER.length
  const step: DecryptStep | undefined = DECRYPT_STEPS[state.stepIndex]
  const solved = state.finished
  const parsed = parseQuad(text)

  function run(op: Parameters<typeof a7Decrypt.step>[1]) {
    const result = a7Decrypt.step(state, op)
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
    setState(a7Decrypt.init(nextSeed, ASSIST_GUIDED))
    setText('')
    setError(null)
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A7</p>
          <h2>解密</h2>
          <p className="hint">不是"把加密倒着播一遍"这么简单 —— 要先想清楚每一层被谁包着。</p>
        </div>
        <div className="level-head-right">
          <Progress
            done={state.order.length + state.stepIndex}
            total={ORDER_ANSWER.length + DECRYPT_STEPS.length}
          />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      {error ? <Callout tone="error">{error}</Callout> : null}

      {!orderDone ? (
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">第一步 · 排出解密顺序</span>
            <h3>从 X_r 还原 X_{'{r-1}'}，四步该怎么排？</h3>
          </div>
          <div className="task-why">
            <span className="layer-chip">第 6 层 · 轮函数</span>
            <p>
              加密一轮是下面这四层，一层包着一层。解密要从最外面那层开始剥， 每剥一层都要取逆 ——
              所以顺序整体倒过来。
            </p>
          </div>

          <div className="order-row">
            {ENCRYPT_ORDER.map((name, index) => (
              <span key={name} className="order-chip">
                {index > 0 ? <span className="order-arrow">→</span> : null}
                {name}
              </span>
            ))}
          </div>

          <div className="order-row">
            {SLOTS.map((slot) => {
              const filled = state.order[slot]
              return (
                <span key={slot} className={filled ? 'order-slot is-filled' : 'order-slot'}>
                  {filled ? OP_LABEL[filled] : '？'}
                </span>
              )
            })}
          </div>

          <div className="order-palette">
            {PALETTE.map((id) => (
              <button
                key={id}
                type="button"
                className="btn"
                onClick={() => run({ kind: 'order', op: id })}
              >
                {OP_LABEL[id]}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {orderDone ? (
        <div className="level-body">
          <div className="stage">
            <Matrix
              cells={state.state}
              caption={solved ? '明文' : `当前状态 · 解密第 ${state.stepIndex + 1} 步`}
              marked={
                step && step.kind !== 'invshift' ? (A7_SPOT[step.kind] as readonly number[]) : []
              }
            />
            {step?.kind === 'ark' ? (
              <Matrix
                cells={state.roundKeys[step.round] ?? []}
                caption={`轮密钥 ${step.round}`}
                compact
                accent
              />
            ) : null}
          </div>

          <aside className="op-panel">
            <h3>{solved ? '完成' : step ? OP_LABEL[step.kind] : '收尾'}</h3>

            {solved ? <p className="hint">明文回来了。三件套在下面。</p> : null}

            {!solved && step ? (
              <>
                <p className="hint">{STEP_HINT[step.kind]}</p>
                {step.kind === 'invshift' ? (
                  <div className="op-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => run({ kind: 'step', values: [] })}
                    >
                      执行 InvShiftRows
                    </button>
                  </div>
                ) : (
                  <>
                    <SpotGrid
                      state={state.state}
                      kind={step.kind}
                      roundKey={state.roundKeys[step.round] ?? []}
                    />
                    <QuadInput
                      label="4 个结果"
                      value={text}
                      onChange={setText}
                      onSubmit={() => {
                        if (!parsed) return
                        run({ kind: 'step', values: parsed })
                      }}
                      ready={parsed !== null}
                    />
                  </>
                )}
              </>
            ) : null}

            {!solved && !step ? (
              <>
                <p className="hint">
                  剩下的 8 轮用同一条规则剥完。按下它，等于授权机器代做，复盘里会记一笔。
                </p>
                <div className="op-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => run({ kind: 'finish' })}
                  >
                    解完剩余 8 轮
                  </button>
                </div>
              </>
            ) : null}
          </aside>
        </div>
      ) : null}

      {orderDone && step?.kind === 'invsub' ? <SboxTable /> : null}

      {solved ? (
        <section className="word-table">
          <div className="reveal-head">
            <h3>结果</h3>
            <p className="hint">密文解回明文，逐字节一致才算过。</p>
          </div>
          <div className="round-keys">
            <KeyRow label="密文" value={toHex(state.ciphertext)} />
            <KeyRow label="密钥" value={toHex(state.key)} />
            <KeyRow label="明文" value={toHex(state.state)} highlight />
            <KeyRow label="原始明文" value={toHex(state.plaintext)} />
          </div>
        </section>
      ) : null}

      {solved ? (
        <Recap
          rows={[
            { label: '手工解密', value: '最后一轮 + 第 9 轮' },
            { label: '机器代做', value: '剩余 8 轮' },
            { label: '错误次数', value: String(state.mistakes) },
            { label: 'seed', value: seed },
          ]}
          onReplay={() => startWith(seed)}
          onNew={() => startWith(randomSeed())}
        />
      ) : null}

      <WhyPanel />
    </section>
  )
}

function SpotGrid({
  state,
  kind,
  roundKey,
}: {
  state: readonly number[]
  kind: 'ark' | 'invsub' | 'invmix'
  roundKey: readonly number[]
}) {
  const spots = A7_SPOT[kind]
  return (
    <div className="spot-grid">
      {spots.map((cell) => {
        const input = state[cell] as number
        return (
          <div key={cell} className="spot-item">
            <span className="spot-label">
              r{cell % 4}c{Math.floor(cell / 4)}
            </span>
            {kind === 'ark' ? (
              <span className="spot-formula">
                0x{toHex([input])} ⊕ <b>0x{toHex([roundKey[cell] as number])}</b>
              </span>
            ) : null}
            {kind === 'invsub' ? (
              <span className="spot-formula">
                S⁻¹[<b>0x{toHex([input])}</b>]
              </span>
            ) : null}
            {kind === 'invmix' ? <InvMixFormula state={state} cell={cell} /> : null}
          </div>
        )
      })}
    </div>
  )
}

function InvMixFormula({ state, cell }: { state: readonly number[]; cell: number }) {
  const column = Math.floor(cell / 4)
  const row = cell % 4
  const coefficients = INV_MIX_ROWS[row] as readonly number[]
  const inputs = [0, 1, 2, 3].map((r) => state[r + 4 * column] as number)

  return (
    <span className="spot-formula spot-mix">
      {SLOTS.map((index) => (
        <span key={`${cell}-${index}`}>
          {index > 0 ? ' ⊕ ' : ''}
          {toHex([coefficients[index] as number])}·{toHex([inputs[index] as number])}
        </span>
      ))}
    </span>
  )
}

function QuadInput({
  label,
  value,
  onChange,
  onSubmit,
  ready,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  onSubmit: () => void
  ready: boolean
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
      <button type="button" className="btn btn-primary" onClick={onSubmit} disabled={!ready}>
        填入
      </button>
    </div>
  )
}

function KeyRow({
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

function WhyPanel() {
  return (
    <div className="level-body">
      <div className="side">
        <div className="side-block">
          <h3>顺序为什么必须反过来</h3>
          <details open>
            <summary>1 · 每一层都被上一层包着</summary>
            <p>
              加密一轮写成函数复合是 <code>X_r = ARK_r(MC(SR(SB(X_{'{r-1}'}))))</code>。 最外层是
              AddRoundKey，最内层是 SubBytes。要打开它，只能从最外层开始 ——
              所以解密的顺序和加密正好相反。
            </p>
          </details>
        </div>

        <div className="side-block">
          <details>
            <summary>2 · 每个操作怎么取逆</summary>
            <p>
              InvSubBytes 查逆 S-box；InvShiftRows 右移 r 字节；InvMixColumns 乘另一组系数；
              AddRoundKey 异或两次就还原 —— 它是唯一"自己就是自己的逆"的那一步。
            </p>
          </details>
        </div>

        <div className="side-block">
          <details>
            <summary>3 · 那标准里的 InvCipher 为什么不一样</summary>
            <p>
              FIPS 的 InvCipher 每轮写的是{' '}
              <code>InvShiftRows → InvSubBytes → AddRoundKey → InvMixColumns</code>，
              看起来完全不对。原因是它不从 <code>X_r</code> 出发，而是从
              <code>SR(SB(X_r))</code> 出发 —— 上一轮已经把外两层剥掉了。
            </p>
            <p>
              这就是为什么每轮的开头是 InvShiftRows 和 InvSubBytes：它顺手把上一轮残留的两层做掉，
              于是最后一轮的那两步可以复用同一段代码。
            </p>
            <p className="hint">
              同一组操作，不同的切分点。理解了这一层，才不会被标准的写法绕进去。
            </p>
          </details>
        </div>

        <div className="side-block">
          <details>
            <summary>4 · 等价逆密码：连顺序都能改成一样的</summary>
            <p>
              如果先把第 1…Nr−1 轮的轮密钥各自做一次 InvMixColumns，那么解密就能写成
              <code>InvSubBytes → InvShiftRows → InvMixColumns → AddRoundKey</code> ——
              与加密完全同序。
            </p>
            <p>
              代价是提前算好并多存 9 组轮密钥。硬件上这么做可以让加解密共用同一套数据通路，
              所以真实实现里很常见。
            </p>
          </details>
        </div>
      </div>
    </div>
  )
}

function parseQuad(text: string): number[] | null {
  const clean = text.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length !== 8) return null
  return [0, 1, 2, 3].map((index) => Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16))
}
