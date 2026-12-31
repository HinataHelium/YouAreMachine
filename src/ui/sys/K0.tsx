import {
  describeK0,
  K0_META,
  K0_PHASE_TITLES,
  K0_SYSCALL_TEXT,
  k0Trap,
} from '../../chapters/sys/k0-trap'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { HexForm } from '../net/shared'

export function K0Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(k0Trap, 'sys-k0', describeK0)
  const state = level.state
  const hex = (value: number) => value.toString(16).padStart(8, '0')
  const h4 = (value: number) => value.toString(16).padStart(4, '0')

  return (
    <LabShell meta={K0_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">第 {Math.min(state.phase + 1, 4)} / 4 段</span>
          <h3>
            {state.phase === 0
              ? '查 IDT：算门地址，从 8 字节门描述符拆出 selector 与 handler'
              : state.phase === 1
                ? '特权级切换压栈：SS、ESP、EFLAGS、CS、EIP 压进内核栈'
                : state.phase === 2
                  ? `按 syscall 表算 EAX（eax = 0x${state.syscallNo.toString(16).padStart(2, '0')}）`
                  : 'IRET：弹栈回用户态'}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>项</th>
              <th>值</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>IDT 基址</td>
              <td>0x{h4(state.idtBase)}</td>
            </tr>
            <tr>
              <td>向量</td>
              <td>0x80（int 0x80）</td>
            </tr>
            <tr>
              <td>门描述符 8 字节（小端）</td>
              <td>
                <code>{state.gateRaw}</code>
              </td>
            </tr>
            <tr>
              <td>用户态 CS / SS</td>
              <td>
                0x{h4(state.userCs)} / 0x{h4(state.userSs)}
              </td>
            </tr>
            <tr>
              <td>用户态 ESP / EIP</td>
              <td>
                0x{hex(state.userEsp)} / 0x{hex(state.userEip)}
              </td>
            </tr>
            <tr>
              <td>EFLAGS</td>
              <td>0x{hex(state.eflags)}</td>
            </tr>
            <tr>
              <td>内核栈顶</td>
              <td>0x{hex(state.kernelEspTop)}</td>
            </tr>
            <tr>
              <td>syscall 参数</td>
              <td>
                no = 0x{state.syscallNo.toString(16).padStart(2, '0')} · arg/count ={' '}
                {state.syscallArg} · pid = 0x
                {h4(state.pid)} · old brk = 0x{hex(state.oldBrk)}
              </td>
            </tr>
          </tbody>
        </table>

        {state.phase === 0 ? (
          <HexForm
            fields={[
              { key: 'gateAddr', label: '门地址（4 位十六进制）', digits: 4 },
              { key: 'selector', label: 'selector（4 位十六进制）', digits: 4 },
              { key: 'handler', label: 'handler（8 位十六进制）', digits: 8 },
            ]}
            button="写入 IDT 解析结果"
            onSubmit={(values) =>
              level.run({
                kind: 'idt',
                gateAddr: values.gateAddr ?? 0,
                selector: values.selector ?? 0,
                handler: (values.handler ?? 0) >>> 0,
              })
            }
          />
        ) : null}

        {state.phase === 1 ? (
          <HexForm
            fields={[
              { key: 'newEsp', label: '压栈后的内核 ESP（8 位）', digits: 8 },
              { key: 'ss', label: '压入 1：SS', digits: 8 },
              { key: 'esp', label: '压入 2：ESP', digits: 8 },
              { key: 'eflags', label: '压入 3：EFLAGS', digits: 8 },
              { key: 'cs', label: '压入 4：CS', digits: 8 },
              { key: 'eip', label: '压入 5：EIP', digits: 8 },
            ]}
            button="写入内核栈帧"
            onSubmit={(values) =>
              level.run({
                kind: 'frame',
                newEsp: (values.newEsp ?? 0) >>> 0,
                slots: [values.ss, values.esp, values.eflags, values.cs, values.eip].map(
                  (value) => (value ?? 0) >>> 0,
                ),
              })
            }
          />
        ) : null}

        {state.phase === 2 ? (
          <>
            <p className="hint">syscall 表：{K0_SYSCALL_TEXT}</p>
            <HexForm
              fields={[{ key: 'value', label: 'syscall 返回后的 EAX（8 位）', digits: 8 }]}
              button="写入 EAX"
              onSubmit={(values) =>
                level.run({ kind: 'syscall', value: (values.value ?? 0) >>> 0 })
              }
            />
          </>
        ) : null}

        {state.phase === 3 ? (
          <HexForm
            fields={[
              { key: 'eip', label: 'IRET 后的用户 EIP（8 位）', digits: 8 },
              { key: 'esp', label: 'IRET 后的用户 ESP（8 位）', digits: 8 },
              { key: 'kernelEsp', label: '弹完后的内核 ESP（8 位）', digits: 8 },
            ]}
            button="写入 IRET 结果"
            onSubmit={(values) =>
              level.run({
                kind: 'iret',
                eip: (values.eip ?? 0) >>> 0,
                esp: (values.esp ?? 0) >>> 0,
                kernelEsp: (values.kernelEsp ?? 0) >>> 0,
              })
            }
          />
        ) : null}

        <p className="hint">
          {K0_PHASE_TITLES.join(' → ')}。门描述符布局：offset_low(2) · selector(2) · zero(1) ·
          type_attr(1) · offset_high(2)，多字节字段都是小端。
        </p>
      </div>
    </LabShell>
  )
}
