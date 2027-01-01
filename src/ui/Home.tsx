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
  const [activeBoard, setActiveBoard] = useState<BoardId>('crypto')
  const [showAll, setShowAll] = useState(false)

  const ready = LEVELS.filter((level) => level.ready)
  const planned = LEVELS.filter((level) => !level.ready)
  const active = BOARDS.find((board) => board.id === activeBoard) ?? BOARDS[0]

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

  function pickBoard(id: BoardId) {
    setActiveBoard(id)
    setShowAll(false)
  }

  return (
    <>
      <header className="hero">
        <p className="eyebrow">YOU ARE MACHINE · 1.0.0</p>
        <h1>你不是在操作机器，你就是机器。</h1>
        <p className="lede">
          查表、进位、同余、流水线冒险 —— 全部按真实原理走，只简化操作粒度。
          每一关都要你亲手填出机器本来要算的中间值；机器规模的那部分，必须由你授权代做，并记进账本。
        </p>
        <div className="hero-stats">
          <span className="hero-stat">
            <strong>{BOARDS.length}</strong> 个板块
          </span>
          <span className="hero-stat">
            <strong>{ready.length}</strong> 关全部可玩
          </span>
          <span className="hero-stat">
            <strong>0</strong> 道选择题
          </span>
        </div>
      </header>

      <Notice />

      <div className="section-head boards-head">
        <div>
          <p className="eyebrow">选板块</p>
          <h2>{showAll ? '关卡全览' : `点一个板块，看它的关卡 · ${active.name}`}</h2>
        </div>
        <button
          type="button"
          className={showAll ? 'btn btn-primary' : 'btn'}
          onClick={() => setShowAll((value) => !value)}
        >
          {showAll ? '收起，回到板块视图' : '关卡全览'}
        </button>
      </div>

      <section className="boards">
        {BOARDS.map((board) => {
          const levels = levelsOfBoard(board.id)
          const done = levels.filter((level) => level.ready).length
          const selected = !showAll && board.id === activeBoard
          return (
            <button
              key={board.id}
              type="button"
              className={[
                'card',
                'card-pick',
                done > 0 ? 'card-hot' : '',
                selected ? 'is-picked' : '',
                board.parent ? 'card-child' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              data-board={board.id}
              aria-pressed={selected}
              onClick={() => pickBoard(board.id)}
            >
              <h2>{board.name}</h2>
              <p>{board.detail}</p>
              <span className="tag">
                {done > 0 ? `${done} / ${levels.length} 可玩` : `${levels.length} 关规划中`}
              </span>
            </button>
          )
        })}
      </section>

      {showAll ? (
        <>
          <section>
            <div className="section-head">
              <h2>现在能玩</h2>
              <p className="hint">
                {ready.length} 关 · 全部是逐层推进的"你是机器"，没有一道选择题混在里面
              </p>
            </div>
            <div className="levels">
              {ready.map((level) => (
                <LevelCard key={level.id} level={level} onOpen={onOpen} />
              ))}
            </div>
          </section>

          {planned.length > 0 ? (
            <details className="planned" open>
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
          ) : (
            <p className="hint">所有板块都已开放，没有坑位。</p>
          )}
        </>
      ) : (
        <BoardPanel board={active} onOpen={onOpen} />
      )}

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
        <span>
          {BOARDS.length} 个板块 · {ready.length} 关 · 核心不碰 DOM、不碰时钟、不碰 Math.random ——
          同 seed 同轨迹。
        </span>
        <span>测试真源：FIPS-197 Appendix B / C、RFC 8439、FIPS-180 等官方向量</span>
      </footer>
    </>
  )
}

/** 单个板块的关卡面板：可玩的直接点开，规划中的以坑位列出 */
function BoardPanel({
  board,
  onOpen,
}: {
  board: { readonly id: BoardId; readonly name: string; readonly detail: string }
  onOpen: (id: string) => void
}) {
  const levels = levelsOfBoard(board.id)
  const ready = levels.filter((level) => level.ready)
  const planned = levels.filter((level) => !level.ready)
  const children = BOARDS.filter((entry) => entry.parent === board.id)
  return (
    <section className="board-panel">
      <div className="section-head">
        <div>
          <p className="eyebrow">板块</p>
          <h2>{board.name}</h2>
          <p className="hint">{board.detail}</p>
        </div>
      </div>
      {children.length > 0 ? (
        <p className="hint">子板块：{children.map((child) => child.name).join(' · ')}</p>
      ) : null}
      {ready.length > 0 ? (
        <div className="levels">
          {ready.map((level) => (
            <LevelCard key={level.id} level={level} onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <p className="hint">这一块还没有可玩的关卡，下面是把它们做出来之前的坑位。</p>
      )}
      {planned.length > 0 ? (
        <div className="planned-chips board-planned">
          {planned.map((level) => (
            <span key={level.id} className="planned-chip" title={level.tagline}>
              <b>{level.code}</b>
              {level.title}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  )
}

/** 带封面的关卡按钮：封面颜色/主题表明属于哪个板块 */
function LevelCard({
  level,
  onOpen,
}: {
  level: (typeof LEVELS)[number]
  onOpen: (id: string) => void
}) {
  const board = BOARDS.find((entry) => entry.id === level.board)
  return (
    <button
      type="button"
      className="level-card level-card-ready"
      data-board={level.board}
      onClick={() => onOpen(level.id)}
    >
      <span className="level-cover">
        <span className="level-cover-glyph">{level.code.slice(0, 1)}</span>
        <span className="level-cover-theme">{board?.name ?? level.board}</span>
      </span>
      <span className="level-body">
        <span className="level-code">
          {level.code} · {board?.name ?? level.board}
        </span>
        <span className="level-title">{level.title}</span>
        <span className="level-tagline">{level.tagline}</span>
        <span className="level-meta">约 {level.minutes} 分钟</span>
      </span>
    </button>
  )
}
