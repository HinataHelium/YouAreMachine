import { useMemo, useState } from 'react'
import { parseHex, toHex } from './core/hex'
import { type Block, encryptTraced } from './domains/aes'

/** FIPS-197 Appendix B 的官方示例，用作界面上的自检基准 */
const FIPS_B = {
  key: '2b7e151628aed2a6abf7158809cf4f3c',
  plaintext: '3243f6a8885a308d313198a2e0370734',
  ciphertext: '3925841d02dc09fbdc118597196a0b32',
}

const MODULES = [
  { name: '密码学', detail: 'AES · RSA · Enigma', status: '进行中', hot: true },
  { name: '网络世界', detail: '握手 · 挥手 · TLS · 事件循环', status: '待启动', hot: false },
  { name: '系统底层', detail: '内核态 · 流水线 · ROB', status: '待启动', hot: false },
  { name: '形式语法', detail: '0/1/2/3 型 · AST · 编译器', status: '待启动', hot: false },
] as const

type Demo =
  | { ok: true; traced: ReturnType<typeof encryptTraced>; ciphertext: string; matchesFips: boolean }
  | { ok: false; error: string }

export default function App() {
  const [keyText, setKeyText] = useState(FIPS_B.key)
  const [plainText, setPlainText] = useState(FIPS_B.plaintext)

  const demo = useMemo<Demo>(() => {
    try {
      const key = parseHex(keyText)
      const plaintext = parseHex(plainText)
      if (plaintext.length !== 16) throw new Error('明文必须是 16 字节（32 个十六进制字符）')
      const traced = encryptTraced(plaintext, key)
      const ciphertext = toHex(traced.ciphertext)
      const matchesFips =
        keyText.replace(/[\s:]/g, '').toLowerCase() === FIPS_B.key &&
        ciphertext === FIPS_B.ciphertext
      return { ok: true, traced, ciphertext, matchesFips }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }, [keyText, plainText])

  return (
    <main className="shell">
      <header className="hero">
        <p className="eyebrow">YOU ARE MACHINE · 0.1.0</p>
        <h1>你不是在操作机器，你就是机器。</h1>
        <p className="lede">
          查表、进位、同余、流水线冒险 —— 全部按真实原理走，只简化操作粒度。
          第一次带你走一遍，之后可以跳过，但你跳过的每一步都会被记下来。
        </p>
      </header>

      <section className="modules">
        {MODULES.map((module) => (
          <article key={module.name} className={module.hot ? 'card card-hot' : 'card'}>
            <h2>{module.name}</h2>
            <p>{module.detail}</p>
            <span className="tag">{module.status}</span>
          </article>
        ))}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>AES 内核 · 实时运算</h2>
          <p className="hint">
            纯逻辑核在浏览器里现算，{demo.ok ? `${demo.traced.params.nr} 轮` : '—'}
            ，每一步都保留中间状态。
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
              <span className={demo.matchesFips ? 'badge badge-ok' : 'badge'}>
                {demo.matchesFips
                  ? '✓ 与 FIPS-197 附录 B 一致'
                  : `AES-${demo.traced.params.nr === 10 ? 128 : demo.traced.params.nr === 12 ? 192 : 256}`}
              </span>
            </div>

            <div className="strip">
              <Matrix label="明文" block={parseHex(plainText)} />
              <Matrix label="⊕ 轮密钥 0" block={demo.traced.afterInitialAddRoundKey} />
              {demo.traced.rounds[0] ? (
                <>
                  <Matrix label="① SubBytes" block={demo.traced.rounds[0].afterSubBytes} />
                  <Matrix label="② ShiftRows" block={demo.traced.rounds[0].afterShiftRows} />
                  {demo.traced.rounds[0].afterMixColumns ? (
                    <Matrix label="③ MixColumns" block={demo.traced.rounds[0].afterMixColumns} />
                  ) : null}
                  <Matrix
                    label="④ ⊕ 轮密钥 1"
                    block={demo.traced.rounds[0].afterAddRoundKey}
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
                    label={`R${round.round}`}
                    block={round.afterAddRoundKey}
                    small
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
    </main>
  )
}

function Matrix({
  label,
  block,
  accent,
  small,
}: {
  label: string
  block: Block
  accent?: boolean
  small?: boolean
}) {
  const className = ['matrix', accent ? 'matrix-accent' : '', small ? 'matrix-small' : '']
    .filter(Boolean)
    .join(' ')
  return (
    <figure className={className}>
      <figcaption>{label}</figcaption>
      <div className="cells">
        {Array.from({ length: 16 }, (_, position) => {
          const row = Math.floor(position / 4)
          const column = position % 4
          return (
            <span key={`${row}-${column}`} className="cell">
              {toHex([block[row + 4 * column] as number])}
            </span>
          )
        })}
      </div>
    </figure>
  )
}
