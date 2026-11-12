import { useMemo, useState } from 'react'
import { BOARDS, type BoardId, LEVELS, levelsOfBoard } from '../chapters/registry'
import { parseHex, toHex } from '../core/hex'
import { encryptTraced } from '../domains/aes'
import { Matrix } from './Matrix'
import { Notice } from './Notice'

const FIPS_B = {
  key: '2b7e151628aed2a6abf7158809cf4f3c',
  plaintext: '3243f6a8885a308d313198a2e0370734',
  ciphertext: '3925841d02dc09fbdc118597196a0b32',
}

type Demo =
  | { ok: true; traced: ReturnType<typeof encryptTraced>; ciphertext: string; matches: boolean }
  | { ok: false; error: string }

export function Home({ onOpen }: { onOpen: (id: string) => void }) {
  const [keyText, setKeyText] = useState(FIPS_B.key)
  const [plainText, setPlainText] = useState(FIPS_B.plaintext)

  const ready = LEVELS.filter((level) => level.ready)
  const planned = LEVELS.filter((level) => !level.ready)

  const demo = useMemo<Demo>(() => {
    try {
      const key = parseHex(keyText)
      const plaintext = parseHex(plainText)
      if (plaintext.length !== 16) throw new Error('明文必须是 16 字节（32 个十六进制字符）')
      const traced = encryptTraced(plaintext, key)
      const ciphertext = toHex(traced.ciphertext)
      const matches =
        keyText.replace(/[\s:]/g, '').toLowerCase() === FIPS_B.key &&
        ciphertext === FIPS_B.ciphertext
      return { ok: true, traced, ciphertext, matches }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }, [keyText, plainText])

  return (
    <>
      <header className="hero">
        <p className="eyebrow">YOU ARE MACHINE · 0.10.0</p>
        <h1>你不是在操作机器，你就是机器。</h1>
        <p className="lede">
          查表、进位、同余、流水线冒险 —— 全部按真实原理走，只简化操作粒度。
          第一次带你走一遍，之后可以跳过，但你跳过的每一步都会被记下来。
        </p>
      </header>

      <Notice />

      <section className="boards">
        {BOARDS.map((board) => {
          const levels = levelsOfBoard(board.id)
          const done = levels.filter((level) => level.ready).length
          return (
            <article key={board.id} className={done > 0 ? 'card card-hot' : 'card'}>
              <h2>{board.name}</h2>
              <p>{board.detail}</p>
              <span className="tag">
                {done > 0 ? `${done} / ${levels.length} 可玩` : `${levels.length} 关规划中`}
              </span>
            </article>
          )
        })}
      </section>

      <section>
        <div className="section-head">
          <h2>现在能玩</h2>
          <p className="hint">
            {ready.length} 关 · 全部是逐层推进的"你是机器"，没有一道选择题混在里面
          </p>
        </div>
        <div className="levels">
          {ready.map((level) => (
            <button
              key={level.id}
              type="button"
              className="level-card level-card-ready"
              onClick={() => onOpen(level.id)}
            >
              <span className="level-code">
                {level.code} · {boardName(level.board)}
              </span>
              <span className="level-title">{level.title}</span>
              <span className="level-tagline">{level.tagline}</span>
              <span className="level-meta">约 {level.minutes} 分钟</span>
            </button>
          ))}
        </div>
      </section>

      <details className="planned">
        <summary>规划中的 {planned.length} 关（点开看坑位）</summary>
        <div className="planned-body">
          {BOARDS.map((board) => {
            const levels = levelsOfBoard(board.id).filter((level) => !level.ready)
            if (levels.length === 0) return null
            return (
              <div key={board.id} className="planned-group">
                <span className="planned-board">{board.name}</span>
                <div className="planned-chips">
                  {levels.map((level) => (
                    <span key={level.id} className="planned-chip" title={level.tagline}>
                      <b>{level.code}</b>
                      {level.title}
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </details>

      <section className="panel">
        <div className="panel-head">
          <h2>AES 内核 · 实时运算</h2>
          <p className="hint">
            纯逻辑核在浏览器里现算，
            {demo.ok ? `${demo.traced.params.nr} 轮，每一步都保留中间状态` : '等待合法输入'}。
          </p>
        </div>

        <div className="inputs">
          <label>
            <span>密钥（十六进制，16 / 24 / 32 字节）</span>
            <input
              value={keyText}
              onChange={(event) => setKeyText(event.target.value)}
              spellCheck={false}
            />
          </label>
          <label>
            <span>明文（16 字节）</span>
            <input
              value={plainText}
              onChange={(event) => setPlainText(event.target.value)}
              spellCheck={false}
            />
          </label>
        </div>

        {demo.ok ? (
          <>
            <div className="result">
              <div>
                <span className="result-label">密文</span>
                <code className="result-value">{demo.ciphertext}</code>
              </div>
              <span className={demo.matches ? 'badge badge-ok' : 'badge'}>
                {demo.matches
                  ? '✓ 与 FIPS-197 附录 B 一致'
                  : `AES-${
                      demo.traced.params.nr === 10 ? 128 : demo.traced.params.nr === 12 ? 192 : 256
                    }`}
              </span>
            </div>

            <div className="strip">
              <Matrix cells={Array.from(parseHex(plainText))} caption="明文" compact />
              <Matrix
                cells={Array.from(demo.traced.afterInitialAddRoundKey)}
                caption="⊕ 轮密钥 0"
                compact
              />
              {demo.traced.rounds[0] ? (
                <>
                  <Matrix
                    cells={Array.from(demo.traced.rounds[0].afterSubBytes)}
                    caption="① SubBytes"
                    compact
                  />
                  <Matrix
                    cells={Array.from(demo.traced.rounds[0].afterShiftRows)}
                    caption="② ShiftRows"
                    compact
                  />
                  {demo.traced.rounds[0].afterMixColumns ? (
                    <Matrix
                      cells={Array.from(demo.traced.rounds[0].afterMixColumns)}
                      caption="③ MixColumns"
                      compact
                    />
                  ) : null}
                  <Matrix
                    cells={Array.from(demo.traced.rounds[0].afterAddRoundKey)}
                    caption="④ ⊕ 轮密钥 1"
                    compact
                    accent
                  />
                </>
              ) : null}
            </div>

            <div className="rounds">
              <div className="rounds-head">
                <span>各轮末状态</span>
                <span className="hint">第 {demo.traced.params.nr} 轮没有 MixColumns</span>
              </div>
              <div className="rounds-grid">
                {demo.traced.rounds.map((round) => (
                  <Matrix
                    key={round.round}
                    cells={Array.from(round.afterAddRoundKey)}
                    caption={`R${round.round}`}
                    compact
                  />
                ))}
              </div>
            </div>
          </>
        ) : (
          <p className="error">{demo.error}</p>
        )}
      </section>

      <footer className="foot">
        <span>核心不碰 DOM、不碰时钟、不碰 Math.random —— 同 seed 同轨迹。</span>
        <span>测试真源：FIPS-197 Appendix B / C</span>
      </footer>
    </>
  )
}

function boardName(id: BoardId): string {
  return BOARDS.find((board) => board.id === id)?.name ?? id
}
