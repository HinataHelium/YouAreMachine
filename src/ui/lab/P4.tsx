import type { LabMeta, LabView } from '../../chapters/lab/common'
import { type P4State, p4Csprng } from '../../chapters/lab/p4'
import { hex32 } from '../../domains/chacha'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'

export const P4_META: LabMeta = {
  id: 'p4',
  code: 'P4',
  title: 'CSPRNG',
  role: 'DRBG 调度器',
  intro: '按顺序驱动 ChaCha20 DRBG：nonce 重用 → fork → ratchet，把每一次输出与泄漏摊在账本上。',
  minutes: 12,
}

export function describeP4(state: P4State): LabView {
  return p4Csprng.view(state) as LabView
}

function shortHex(bytes: readonly number[]): string {
  return bytes
    .slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join(' ')
}

export function P4Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(p4Csprng, 'prng-4', describeP4)
  const state = level.state
  const next = p4Csprng.expected(state)
  const plainXor =
    state.leakXor === null
      ? null
      : state.messages[0].map((byte, index) => byte ^ (state.messages[1][index] as number))
  const forkOutputs = state.forkOutputs
  const forkSame =
    forkOutputs === null
      ? null
      : forkOutputs[0]?.every((value, index) => value === forkOutputs[1]?.[index])

  return (
    <LabShell meta={P4_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">输出 {state.outputs.length} 块</span>
          <h3>执行下一条 DRBG 指令</h3>
        </div>

        <div className="op-row">
          {next ? (
            <button type="button" className="btn btn-primary" onClick={() => level.run(next)}>
              {next.kind === 'generate'
                ? `generate(msg${next.message}) · 复用同一 nonce`
                : next.kind === 'fork'
                  ? 'fork · 复制当前 DRBG 状态'
                  : next.kind === 'generateFork'
                    ? 'generateFork · 从复制状态生成'
                    : next.kind === 'ratchet'
                      ? 'ratchet · 派生新密钥'
                      : 'generateAfterRatchet · 用新密钥生成'}
            </button>
          ) : (
            <span className="hint">三次实验全部完成。</span>
          )}
        </div>

        <div className="lab-subhead">DRBG 参数</div>
        <p className="lab-mono">
          key = 0x{hex32(state.key[0] as number)}…　·　counter = {state.counter}　·　nonce ={' '}
          {shortHex(state.nonce)}…
        </p>

        <div className="lab-subhead">生成的密钥流与密文（前 8 字节）</div>
        <div className="lab-cache-grid">
          {state.outputs.map((row) => (
            <div key={`out-${row.label}`} className="lab-cache-line">
              <span>{row.label}</span>
              <b>KS {shortHex(row.keystream)}</b>
              {row.cipher.length ? <b>CT {shortHex(row.cipher)}</b> : <b>无明文</b>}
            </div>
          ))}
        </div>

        <div className="lab-subhead">实验账本</div>
        <p className="lab-mono">
          C1 ⊕ C2 = {state.leakXor ? shortHex(state.leakXor) : '待运行'}
          {'　·　'}
          P1 ⊕ P2 = {plainXor ? shortHex(plainXor) : '待运行'}
        </p>
        <p className="lab-mono">
          fork 两分支输出相同：{forkSame === null ? '待运行' : String(forkSame)}
          {'　·　'}
          ratchet 后新 key：
          {state.ratchetKey ? `0x${hex32(state.ratchetKey[0] as number)}…` : '待运行'}
        </p>
      </div>
    </LabShell>
  )
}
