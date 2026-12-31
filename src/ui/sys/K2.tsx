import { describeK2, K2_META, k2Hazard } from '../../chapters/sys/k2-hazard'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'

export function K2Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(k2Hazard, 'sys-k2', describeK2)
  const state = level.state

  return (
    <LabShell meta={K2_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">第 {state.cycle + 1} 拍</span>
          <h3>写本拍 EX 级指令号、转发后的 a/b、是否 stall</h3>
        </div>

        <div className="sig-chip-row">
          <span className="sig-chip">IF/ID: {state.ifid === null ? '—' : `I${state.ifid}`}</span>
          <span className="sig-chip">ID/EX: {state.idex === null ? '—' : `I${state.idex}`}</span>
          <span className="sig-chip">
            EX/MEM: {state.exmem === null ? '—' : `I${state.exmem.id} = ${state.exmem.result}`}
          </span>
          <span className="sig-chip">
            MEM/WB: {state.memwb === null ? '—' : `I${state.memwb.id} = ${state.memwb.result}`}
          </span>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>指令</th>
              <th>汇编</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {state.instrs.map((instr) => (
              <tr key={`instr-${instr.id}`}>
                <td>I{instr.id}</td>
                <td>
                  {instr.op === 'lw'
                    ? `lw r${instr.rd}, 0(r${instr.rs1})`
                    : `${instr.op} r${instr.rd}, r${instr.rs1}, r${instr.rs2}`}
                </td>
                <td className="hint">{instr.op === 'lw' ? '读内存写入 rd' : 'ALU 运算写入 rd'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="sig-chip-row">
          {indexed(state.regs).map((entry) => (
            <span key={entry.key} className="sig-chip">
              r{entry.at} = {entry.value}
            </span>
          ))}
        </div>
        <div className="sig-chip-row">
          {state.memory.map((entry) => (
            <span key={`mem-${entry.addr}-${entry.value}`} className="sig-chip">
              mem[0x{entry.addr.toString(16)}] = {entry.value}
            </span>
          ))}
        </div>

        <IntForm
          key={`k2-cycle-${state.cycle}`}
          fields={[
            { key: 'exId', label: 'EX 级指令号（空泡写 0）' },
            { key: 'a', label: '转发后的第一个源操作数 a' },
            { key: 'b', label: '第二个源操作数 b（lw 写 0）' },
            { key: 'stall', label: 'stall（0 或 1）' },
          ]}
          button="推进一拍"
          onSubmit={(values) =>
            level.run({
              kind: 'cycle',
              exId: values.exId ?? 0,
              a: values.a ?? 0,
              b: values.b ?? 0,
              stall: values.stall ?? 0,
            })
          }
        />

        <p className="hint">
          转发优先级：EX/MEM 里同目标寄存器的结果 → MEM/WB 里同目标寄存器的结果 → 寄存器堆。只有 lw
          后紧跟要读它 rd 的指令才 stall。
        </p>
      </div>
    </LabShell>
  )
}

function indexed<T>(
  values: readonly T[],
): readonly { readonly key: string; readonly at: number; readonly value: T }[] {
  return values.map((value, at) => ({ key: `${at}:${String(value)}`, at, value }))
}
