import { useEffect, useState } from 'react'
import { type A4State, a4KeySchedule, preview } from '../chapters/a4-key-schedule'
import { toHex } from '../core/hex'
import { ASSIST_GUIDED } from '../core/machine'
import { Blueprint } from './Blueprint'
import { SboxTable } from './SboxTable'
import { Callout, HexInput, Progress, Recap, randomSeed } from './shared'

const START_SEED = 'schedule-one'
const ROUND_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

const STAGE_WHY: Record<string, string> = {
  rotate:
    '先把上一个字循环左移一个字节，让 4 个字节换个位置。不换位置的话，每个字节永远只影响固定的那一列，扩散会很差。',
  substitute:
    '再过一次 S-box —— 这是整个密钥扩展里唯一的非线性。没有它，密钥扩展就是纯线性的，已知一部分密钥就能反推出全部。',
  rcon: '异或 Rcon，打破轮与轮之间的对称性。Rcon 是 GF(2⁸) 里 2 的幂：01, 02, 04 … 1B, 36，用的正是第 1 层的 xtime。',
  combine:
    '最后和 w[i−4] 异或得到新字。用 w[i−4] 而不是 w[i−1]，是为了不让攻击者从末尾的字倒推回种子密钥。',
  finish: '剩下的 32 个字用同一条规则补齐。你已经亲手走过两遍 g，后面只是重复。',
  done: '44 个字全部到齐，11 组轮密钥可以直接用了。',
}

const STAGE_LABEL: Record<string, string> = {
  rotate: 'RotWord · 循环左移一个字节',
  substitute: 'SubWord · 过 S-box',
  rcon: '加 Rcon · 异或首字节',
  combine: '异或出这一个字',
  finish: '展开剩余的字',
  done: '完成',
}

export function A4Level({ onExit }: { onExit: () => void }) {
  const [seed, setSeed] = useState(START_SEED)
  const [state, setState] = useState<A4State>(() => a4KeySchedule.init(START_SEED, ASSIST_GUIDED))
  const [wordText, setWordText] = useState('')
  const [rconText, setRconText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [showBlueprint, setShowBlueprint] = useState(true)

  const view = preview(state)
  const solved = state.stage === 'done'

  // 换阶段就把输入清干净
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只应在阶段变化时清理
  useEffect(() => {
    setWordText('')
    setRconText('')
  }, [state.stage, state.words.length])

  function startWith(nextSeed: string) {
    setSeed(nextSeed)
    setState(a4KeySchedule.init(nextSeed, ASSIST_GUIDED))
    setWordText('')
    setRconText('')
    setError(null)
  }

  function run(op: Parameters<typeof a4KeySchedule.step>[1]) {
    const result = a4KeySchedule.step(state, op)
    setState(result.state)
    if (!result.ok) {
      setError(result.misstep.message)
      return
    }
    setError(null)
    setWordText('')
    setRconText('')
  }

  function submitWord(kind: 'substitute' | 'combine') {
    const bytes = parseWord(wordText)
    if (!bytes) return
    run({ kind, values: bytes })
  }

  function submitRcon() {
    if (rconText.length !== 2) return
    run({ kind: 'rcon', value: Number.parseInt(rconText, 16) })
  }

  return (
    <section className="level">
      <header className="level-head">
        <div>
          <p className="eyebrow">AES · A4</p>
          <h2>密钥扩展</h2>
          <p className="hint">
            4 个种子字长出 44 个轮密钥字。每轮密钥都不能由别的轮推出来 —— 这就是那条链存在的理由。
          </p>
        </div>
        <div className="level-head-right">
          <Progress done={state.words.length} total={44} />
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            返回
          </button>
        </div>
      </header>

      <Blueprint
        active={5}
        open={showBlueprint}
        onToggle={() => setShowBlueprint((open) => !open)}
      />

      {error ? <Callout tone="error">{error}</Callout> : null}

      <div className="level-body">
        <div className="task-card">
          <div className="task-head">
            <span className="task-index">第 {state.words.length} / 44 个字</span>
            <h3>
              {STAGE_LABEL[state.stage]}
              {solved ? '' : ` · w${view.index}`}
            </h3>
          </div>

          <div className="task-why">
            <span className="layer-chip">第 5 层 · 密钥扩展</span>
            <p>{STAGE_WHY[state.stage]}</p>
          </div>

          {state.stage === 'rotate' && view.prev ? (
            <>
              <div className="word-row">
                <WordChip label={`w${view.index - 1}`} word={view.prev} />
                <span className="word-arrow">→</span>
                <WordChip label="RotWord 后" word={rotatePreview(view.prev)} tone="target" />
              </div>
              <div className="op-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => run({ kind: 'rotate' })}
                >
                  RotWord：字节左移一位
                </button>
              </div>
            </>
          ) : null}

          {state.stage === 'substitute' && view.rotated ? (
            <>
              <p className="hint">
                对 4 个字节分别查 S-box：
                {view.rotated.map((byte) => ` S[${toHex([byte])}]`).join(' ·')}
              </p>
              <div className="word-row">
                <WordChip label="RotWord 后" word={view.rotated} />
                <span className="word-arrow">→</span>
                <span className="word-arrow">SubWord</span>
              </div>
              <SboxTable />
              <WordInput
                label="SubWord 结果"
                value={wordText}
                onChange={setWordText}
                onSubmit={() => submitWord('substitute')}
              />
            </>
          ) : null}

          {state.stage === 'rcon' && view.substituted ? (
            <>
              <p className="hint">
                把首字节和 Rcon = 0x{toHex([view.rcon as number])} 异或，其余三个字节不变。
              </p>
              <div className="word-row">
                <WordChip label="SubWord 后" word={view.substituted} />
                <span className="word-arrow">⊕ Rcon</span>
                <WordChip label="Rcon" word={[view.rcon as number, 0, 0, 0]} tone="muted" />
              </div>
              <div className="op-row">
                <HexInput
                  value={rconText}
                  onChange={setRconText}
                  onEnter={submitRcon}
                  autoFocus
                  label="新的首字节 ="
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={submitRcon}
                  disabled={rconText.length !== 2}
                >
                  填入
                </button>
              </div>
            </>
          ) : null}

          {state.stage === 'combine' && view.base && view.expected ? (
            <>
              <p className="hint">
                {state.words.length % 4 === 0
                  ? '现在是 g 函数的结果和 w[i−4] 异或。'
                  : '这一次没有 g：直接和上一个字、以及 w[i−4] 异或。'}
              </p>
              <div className="word-row">
                <WordChip label={`w${view.index - 4}`} word={view.base} />
                <span className="word-arrow">⊕</span>
                <WordChip
                  label={state.words.length % 4 === 0 ? 'g 结果' : `w${view.index - 1}`}
                  word={tempWord(state)}
                />
              </div>
              <WordInput
                label={`w${view.index} =`}
                value={wordText}
                onChange={setWordText}
                onSubmit={() => submitWord('combine')}
              />
            </>
          ) : null}

          {state.stage === 'finish' ? (
            <>
              <p className="hint">
                你已经亲手做了 w4–w11，包括两遍完整的 g。剩下的 32 个字用同一条式子补齐 ——
                现在按下它，等于你授权机器代做，复盘里会单独记一笔。
              </p>
              <div className="op-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => run({ kind: 'finish' })}
                >
                  展开剩余 32 个字
                </button>
              </div>
            </>
          ) : null}

          {solved ? (
            <p className="hint">
              44 个字齐了。下面是 11 组轮密钥，每一组 16 字节直接喂给一轮的 AddRoundKey。
            </p>
          ) : null}
        </div>

        <aside className="side">
          <WhyPanel />
        </aside>
      </div>

      <WordTable words={state.words} />

      {solved ? (
        <Recap
          rows={[
            { label: '亲手算的字', value: 'w4 – w11（8 个）' },
            { label: '机器代做', value: '32 个字' },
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

function rotatePreview(word: readonly number[]): number[] {
  return [word[1] as number, word[2] as number, word[3] as number, word[0] as number]
}

function tempWord(state: A4State): number[] {
  const view = preview(state)
  const index = state.words.length
  if (index % 4 !== 0) return [...(state.words[index - 1] as readonly number[])]
  const rotated = view.rotated as readonly number[]
  const substituted = view.substituted as readonly number[]
  const withRcon = [...substituted]
  withRcon[0] = (substituted[0] as number) ^ (view.rcon as number)
  return rotated.length === 4 ? withRcon : []
}

function parseWord(text: string): number[] | null {
  const clean = text.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length !== 8) return null
  return [0, 1, 2, 3].map((index) => Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16))
}

function WordChip({
  label,
  word,
  tone,
}: {
  label: string
  word: readonly number[]
  tone?: 'target' | 'muted'
}) {
  return (
    <div className={`word-chip${tone ? ` is-${tone}` : ''}`}>
      <span className="word-label">{label}</span>
      <code>{toHex(word)}</code>
    </div>
  )
}

function WordInput({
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
      <span className="word-preview">{groups.length > 0 ? groups.join(' ') : '8 位十六进制'}</span>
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

function WordTable({ words }: { words: readonly (readonly number[])[] }) {
  if (words.length <= 4) return null
  const complete = words.length >= 44
  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>{complete ? '11 组轮密钥' : '已经算出的字'}</h3>
        <p className="hint">
          {complete
            ? '每组 4 个字拼成 16 字节，就是该轮的轮密钥。'
            : '每 4 个字拼成一组轮密钥；w0–w3 就是原始密钥本身。'}
        </p>
      </div>
      <div className="round-keys">
        {ROUND_INDEXES.map((round) => {
          const group = words.slice(round * 4, round * 4 + 4)
          if (group.length === 0) return null
          return (
            <div key={round} className={round === 0 ? 'round-key-row is-key' : 'round-key-row'}>
              <span className="rk-label">{round === 0 ? '种子' : `轮密钥 ${round}`}</span>
              {[0, 1, 2, 3].map((column) => {
                const word = group[column]
                if (!word) return null
                return (
                  <code key={`${round}-${column}`} className="rk-word">
                    {toHex(word)}
                  </code>
                )
              })}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function WhyPanel() {
  return (
    <>
      <div className="side-block">
        <h3>为什么密钥扩展长这样</h3>
        <p className="hint">四个字的一个小函数，每个零件都在堵一条攻击路径。</p>
      </div>

      <div className="side-block">
        <details open>
          <summary>1 · 为什么每轮密钥必须不同</summary>
          <p>
            如果十轮都用同一个密钥，轮与轮之间就没有区别，攻击者可以做滑动攻击：
            把密文错开一轮去比对。轮密钥必须每轮都不一样，而且不能由别的轮推出来。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>2 · RotWord 在干什么</summary>
          <p>
            把 4 个字节循环左移一位。它保证同一个位置的字节不会永远影响同一个位置 ——
            少了它，密钥扩展会呈现明显的列独立性。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>3 · SubWord 是唯一的非线性</summary>
          <p>
            密钥扩展其余部分全是异或（线性）。只有 SubWord 引入了非线性。
            没有它，整条扩展就是一个线性变换，已知一部分轮密钥就能反解出种子。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>4 · Rcon 是 GF(2⁸) 的 2 的幂</summary>
          <p>
            01, 02, 04, 08, 10, 20, 40, 80, 1B, 36 —— 这就是第 1 层的 xtime 序列。 它的作用是让每轮
            g 的输入都不同，打破周期性。
          </p>
          <p className="hint">
            注意 0x80 之后不是 0x100，而是折回 0x1B：这就是 m(x) 取模在起作用。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>5 · 为什么依赖 w[i−4]</summary>
          <p>
            新字同时依赖 w[i−1] 和 w[i−4]。前者保证链式扩散，后者把四个字一组绑在一起 ——
            否则攻击者可以从末尾倒推，整个扩展就退化成一个可以反解的链。
          </p>
        </details>
      </div>

      <div className="side-block">
        <details>
          <summary>6 · AES-192 / 256 的两处差异</summary>
          <p>
            Nk 从 4 变成 6 或 8，轮数变成 12 / 14，g 的触发条件从 <code>i mod 4</code> 变成{' '}
            <code>i mod 6</code> / <code>i mod 8</code>。
          </p>
          <p>
            更隐蔽的一条：<b>AES-256 里 i mod 8 == 4 的那个字还要多做一次 SubWord</b>。
            这一行是密钥扩展实现里最经典的漏写点 —— 漏了它，AES-128 一切正常， AES-256 全错。
          </p>
        </details>
      </div>
    </>
  )
}
