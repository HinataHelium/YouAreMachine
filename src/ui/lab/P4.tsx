import type { LabMeta, LabView } from '../../chapters/lab/common'
import { P4_XOR_WORDS, type P4Op, type P4State, p4Csprng } from '../../chapters/lab/p4'
import { hex32 } from '../../domains/chacha'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { Hex32Input } from './widgets'

export const P4_META: LabMeta = {
  id: 'p4',
  code: 'P4',
  title: 'CSPRNG',
  role: 'DRBG 调度器',
  intro:
    '按顺序驱动 ChaCha20 DRBG：nonce 重用 → fork → ratchet。ChaCha20 块由机器代做并记账，C1⊕C2 的前 16 字节要你亲手逐字节异或出来。',
  minutes: 14,
}

export function describeP4(state: P4State): LabView {
  return p4Csprng.view(state) as LabView
}

function hexBytes(bytes: readonly number[], count: number): string {
  return bytes
    .slice(0, count)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join(' ')
}

const MACHINE_LABEL: Record<string, (state: P4State) => string> = {
  generate: (state) => `授权机器 generate(msg${state.outputs.length}) · 复用同一 nonce`,
  fork: () => '授权机器 fork · 复制当前 DRBG 状态',
  generateFork: () => '授权机器 generateFork · 两条分支各生成一次',
  ratchet: (state) => `授权机器 ratchet · counter ${state.counter} → ${state.counter + 1}`,
  generateAfterRatchet: () => '授权机器 generateAfterRatchet · 用新密钥生成',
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

  function submit(op: P4Op) {
    level.run(op)
  }

  return (
    <LabShell meta={P4_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            输出 {state.outputs.length} 块 · 手算 {state.xorWords.length} / {P4_XOR_WORDS} 字
          </span>
          <h3>
            {next === null
              ? '三次实验全部完成'
              : next.kind === 'xorLeak'
                ? `手算 C1 ⊕ C2 第 ${state.xorWords.length + 1} 个字`
                : '授权机器执行下一条 DRBG 指令（计入代做）'}
          </h3>
        </div>

        {next === null ? (
          <span className="hint">三次实验全部完成。</span>
        ) : next.kind === 'xorLeak' ? (
          <Hex32Input
            key={`xor-${state.xorWords.length}`}
            label={`C1 ⊕ C2 第 ${state.xorWords.length + 1} 个字（大端，4 字节逐位异或）`}
            onSubmit={(value) => submit({ kind: 'xorLeak', value })}
            autoFocus
          />
        ) : (
          <div className="op-row">
            <button type="button" className="btn btn-primary" onClick={() => submit(next)}>
              {MACHINE_LABEL[next.kind]?.(state) ?? next.kind}
            </button>
          </div>
        )}

        <div className="lab-subhead">DRBG 参数</div>
        <p className="lab-mono">
          key = 0x{hex32(state.key[0] as number)}…　·　counter = {state.counter}　·　nonce ={' '}
          {hexBytes(state.nonce, 8)}…
        </p>

        <div className="lab-subhead">密文前 16 字节（C1、C2 逐字节异或用）</div>
        <div className="lab-cache-grid">
          {state.outputs
            .filter((row) => row.cipher.length > 0)
            .map((row) => (
              <div key={`cipher-${row.label}`} className="lab-cache-line">
                <span>{row.label}</span>
                <b>CT {hexBytes(row.cipher, 16)}</b>
              </div>
            ))}
        </div>

        <div className="lab-subhead">明文前 16 字节（P1、P2）</div>
        <div className="lab-cache-grid">
          <div className="lab-cache-line">
            <span>msg0</span>
            <b>{hexBytes(state.messages[0] ?? [], 16)}</b>
          </div>
          <div className="lab-cache-line">
            <span>msg1</span>
            <b>{hexBytes(state.messages[1] ?? [], 16)}</b>
          </div>
        </div>

        <div className="lab-subhead">生成的密钥流与密文（前 8 字节）</div>
        <div className="lab-cache-grid">
          {state.outputs.map((row) => (
            <div key={`out-${row.label}`} className="lab-cache-line">
              <span>{row.label}</span>
              <b>KS {hexBytes(row.keystream, 8)}</b>
              {row.cipher.length ? <b>CT {hexBytes(row.cipher, 8)}</b> : <b>无明文</b>}
            </div>
          ))}
        </div>

        <div className="lab-subhead">实验账本</div>
        <p className="lab-mono">
          手填 C1 ⊕ C2：
          {state.xorWords.length ? state.xorWords.map((w) => `0x${hex32(w)}`).join(' ') : '待手算'}
          {'　·　'}与 P1 ⊕ P2 一致：
          {plainXor && state.leakXor && state.xorWords.length >= P4_XOR_WORDS
            ? String(plainXor.every((b, i) => b === state.leakXor?.[i]))
            : '待验证'}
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
