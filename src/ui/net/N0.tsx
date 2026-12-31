import { describeN0, N0_META, N0_PHASE_TITLES, n0Handshake } from '../../chapters/net/n0-handshake'
import { flagNames } from '../../domains/net'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { HexForm } from './shared'

export function N0Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(n0Handshake, 'net-n0', describeN0)
  const state = level.state
  const hex = (value: number) => value.toString(16).padStart(8, '0')

  return (
    <LabShell meta={N0_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">第 {Math.min(state.phase + 1, 4)} / 4 段</span>
          <h3>
            {state.phase < 3
              ? `写第 ${state.phase + 1} 个报文段：${N0_PHASE_TITLES[state.phase]}`
              : '算发完数据后服务端期望的下一个序号'}
          </h3>
        </div>

        <div className="sig-chip-row">
          <span className="sig-chip">客户端 ISN 0x{hex(state.clientIsn)}</span>
          <span className="sig-chip">服务端 ISN 0x{hex(state.serverIsn)}</span>
          <span className="sig-chip">待发数据 {state.payloadBytes} 字节</span>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>段</th>
              <th>flags</th>
              <th>seq</th>
              <th>ack</th>
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2].map((slot) => {
              const segment = state.segments[slot]
              return (
                <tr key={`seg-${slot}`} className={slot === state.phase ? 'is-current' : undefined}>
                  <td>{N0_PHASE_TITLES[slot]}</td>
                  <td>
                    {segment
                      ? `0x${segment.flags.toString(16).padStart(2, '0')} ${flagNames(segment.flags)}`
                      : '—'}
                  </td>
                  <td>{segment ? `0x${hex(segment.seq)}` : '—'}</td>
                  <td>
                    {segment ? (segment.ack === null ? '（空）' : `0x${hex(segment.ack)}`) : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {state.phase < 3 ? (
          <HexForm
            key={`n0-phase-${state.phase}`}
            fields={[
              { key: 'flags', label: 'flags（2 位十六进制）', digits: 2, placeholder: '00' },
              { key: 'seq', label: 'seq（8 位十六进制）', digits: 8 },
              ...(state.phase === 0
                ? []
                : [{ key: 'ack', label: 'ack（8 位十六进制）', digits: 8 }]),
            ]}
            button="发出这一段"
            onSubmit={(values) =>
              level.run({
                kind: 'segment',
                flags: values.flags ?? 0,
                seq: (values.seq ?? 0) >>> 0,
                ack: state.phase === 0 ? null : (values.ack ?? 0) >>> 0,
              })
            }
          />
        ) : state.finished ? (
          <p className="hint">
            握手 + 数据确认完成：服务端期望的下一个序号 = 0x
            {state.dataAck?.toString(16).padStart(8, '0')}（回绕后的结果）。
          </p>
        ) : (
          <HexForm
            fields={[{ key: 'value', label: '下一个期望 seq（8 位十六进制）', digits: 8 }]}
            button="写入确认号"
            onSubmit={(values) =>
              level.run({
                kind: 'dataAck',
                value: (values.value ?? 0) >>> 0,
              })
            }
          />
        )}

        <p className="hint">
          flags 位：FIN=0x01、SYN=0x02、ACK=0x10。seq / ack 都是 32 位无符号，加过 0xFFFFFFFF 要从 0
          重新数。
        </p>
      </div>
    </LabShell>
  )
}
