import { useState } from 'react'
import { describeK3, K3_META, k3Ooo } from '../../chapters/sys/k3-ooo'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { NumberListInput } from '../lab/widgets'

export function K3Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(k3Ooo, 'sys-k3', describeK3)
  const state = level.state

  return (
    <LabShell meta={K3_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">第 {Math.min(state.phase + 1, 4)} / 4 段</span>
          <h3>
            {state.phase === 0
              ? '依赖检查：I2..I5 的第一个源寄存器由哪条指令产生'
              : state.phase === 1
                ? `乱序完成：mul 延迟 ${state.mulLatency} 拍，算每条指令的完成周期`
                : state.phase === 2
                  ? '按序提交：算每条指令的提交周期'
                  : '分支预测失败：冲刷年轻条目并算目标 PC'}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>指令</th>
              <th>汇编</th>
              <th>发射</th>
              <th>延迟</th>
            </tr>
          </thead>
          <tbody>
            {state.instrs.map((instr) => (
              <tr key={`k3-instr-${instr.id}`}>
                <td>I{instr.id}</td>
                <td>
                  {instr.op} r{instr.rd}, r{instr.rs1}, r{instr.rs2}
                </td>
                <td>{instr.issue}</td>
                <td>{instr.latency}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {state.phase === 0 ? (
          <NumberListInput
            label="I2..I5 第一个源寄存器的 producer 编号（无人写过写 0）"
            placeholder="例如 0 1 3 4"
            onSubmit={(values) => level.run({ kind: 'deps', values })}
            autoFocus
          />
        ) : null}

        {state.phase === 1 ? (
          <NumberListInput
            label="I1..I5 完成周期（空格分隔 5 个数）"
            placeholder="例如 4 6 8 10 12"
            onSubmit={(values) => level.run({ kind: 'complete', values })}
            autoFocus
          />
        ) : null}

        {state.phase === 2 ? (
          <NumberListInput
            label="I1..I5 按序提交周期（空格分隔 5 个数）"
            placeholder="例如 4 5 6 7 8"
            onSubmit={(values) => level.run({ kind: 'commit', values })}
            autoFocus
          />
        ) : null}

        {state.phase === 3 ? (
          <>
            <p className="hint">
              ROB 条目 1 是 I1（add），条目 2 是 I2（bne，位于 0x1004；下一条 PC = 0x
              {state.branchNextPc.toString(16)}，有符号偏移 {state.branchOffset}
              ）。预测不跳转、实际跳转；已投机进入 ROB 的年轻条目编号：
              {state.speculativeIds.map((id) => `I${id}`).join('、')}。
            </p>
            <FlushForm
              onSubmit={(squashed, target) => level.run({ kind: 'flush', squashed, target })}
            />
          </>
        ) : null}
      </div>
    </LabShell>
  )
}

function FlushForm({
  onSubmit,
}: {
  readonly onSubmit: (squashed: readonly number[], target: number) => boolean
}) {
  const [squashedText, setSquashedText] = useState('')
  const [targetText, setTargetText] = useState('')
  const squashed = (squashedText.match(/\d+/g) ?? []).map((part) => Number.parseInt(part, 10))
  const ready = squashed.length > 0 && targetText.length === 8
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        if (onSubmit(squashed, Number.parseInt(targetText, 16) >>> 0)) {
          setSquashedText('')
          setTargetText('')
        }
      }}
    >
      <label className="hex-field">
        <span>被冲刷的 ROB 条目编号（空格分隔）</span>
        <input
          className="hex-input hex-input-wide"
          value={squashedText}
          placeholder="3 4"
          spellCheck={false}
          onChange={(event) => setSquashedText(event.target.value.replace(/[^0-9,\s]/g, ''))}
        />
      </label>
      <label className="hex-field">
        <span>正确的目标 PC（8 位十六进制）</span>
        <input
          className="hex-input hex-input-wide"
          value={targetText}
          placeholder="00000ff0"
          spellCheck={false}
          onChange={(event) =>
            setTargetText(
              event.target.value
                .replace(/[^0-9a-fA-F]/g, '')
                .slice(0, 8)
                .toLowerCase(),
            )
          }
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!ready}>
        冲刷并重定向
      </button>
    </form>
  )
}
