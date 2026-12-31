import {
  describeK1,
  K1_META,
  K1_OP_LABEL,
  k1ExpectedRetire,
  k1Pipeline,
} from '../../chapters/sys/k1-pipeline'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { HexForm } from '../net/shared'

export function K1Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(k1Pipeline, 'sys-k1', describeK1)
  const state = level.state
  const expected = k1ExpectedRetire(state)
  const stages = [
    { name: 'IF', id: state.ifStage },
    { name: 'ID', id: state.idStage },
    { name: 'EX', id: state.exStage },
    { name: 'MEM', id: state.memStage },
    { name: 'WB', id: state.wbStage },
  ]

  return (
    <LabShell meta={K1_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            第 {state.cycle + 1} 拍 · 已退休 {state.retired.length} / {state.instrs.length}
          </span>
          <h3>写出本拍 WB 退休的指令号与写回值</h3>
        </div>

        <div className="sig-chip-row">
          {stages.map((stage) => (
            <span key={stage.name} className="sig-chip">
              {stage.name}: {stage.id === null ? '—' : `I${stage.id}`}
            </span>
          ))}
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>指令</th>
              <th>汇编</th>
              <th>计算</th>
            </tr>
          </thead>
          <tbody>
            {state.instrs.map((instr) => (
              <tr key={`instr-${instr.id}`}>
                <td>I{instr.id}</td>
                <td>
                  {K1_OP_LABEL[instr.op]} r{instr.rd}, r{instr.rs}, {instr.imm}
                </td>
                <td className="hint">
                  r{instr.rs} 初始 = {state.initRegs[instr.rs]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="sig-chip-row">
          {indexed(state.regs).map((entry) => (
            <span key={entry.key} className="sig-chip">
              r{entry.at} = {entry.value.toString(16).padStart(4, '0')}
            </span>
          ))}
        </div>

        <p className="hint">
          当前 WB：
          {expected.retireId === 0
            ? '空泡（retireId 写 0，写回值写 0000）'
            : `I${expected.retireId}`}
          。源寄存器 r0..r3 不会被写，初始值固定；写回值按 16 位无符号取低 16 位。
        </p>

        <HexForm
          key={`k1-cycle-${state.cycle}`}
          fields={[
            { key: 'retireId', label: '本拍退休指令号（空泡写 0）', digits: 1 },
            { key: 'value', label: '写回值（4 位十六进制，空泡写 0000）', digits: 4 },
          ]}
          button="推进一拍"
          onSubmit={(values) =>
            level.run({
              kind: 'cycle',
              retireId: values.retireId ?? 0,
              value: values.value ?? 0,
            })
          }
        />
      </div>
    </LabShell>
  )
}

function indexed<T>(
  values: readonly T[],
): readonly { readonly key: string; readonly at: number; readonly value: T }[] {
  return values.map((value, at) => ({ key: `${at}:${String(value)}`, at, value }))
}
