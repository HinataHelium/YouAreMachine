import { describeN1, N1_META, N1_PHASE_TITLES, n1Teardown } from '../../chapters/net/n1-teardown'
import { flagNames } from '../../domains/net'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { HexForm, IntForm } from './shared'

export function N1Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(n1Teardown, 'net-n1', describeN1)
  const state = level.state
  const hex = (value: number) => value.toString(16).padStart(8, '0')

  return (
    <LabShell meta={N1_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">第 {Math.min(state.phase + 1, 5)} / 5 段</span>
          <h3>
            {state.phase < 4
              ? `写第 ${state.phase + 1} 个挥手报文段：${N1_PHASE_TITLES[state.phase]}`
              : '算 TIME_WAIT 的 2MSL 计时器'}
          </h3>
        </div>

        <div className="sig-chip-row">
          <span className="sig-chip">客户端当前 seq 0x{hex(state.clientSeq)}</span>
          <span className="sig-chip">服务端当前 seq 0x{hex(state.serverSeq)}</span>
          <span className="sig-chip">服务端待发数据 {state.payloadBytes} 字节</span>
          <span className="sig-chip">MSL = {state.msl} 秒</span>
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
            {[0, 1, 2, 3].map((slot) => {
              const segment = state.segments[slot]
              return (
                <tr key={`seg-${slot}`} className={slot === state.phase ? 'is-current' : undefined}>
                  <td>{N1_PHASE_TITLES[slot]}</td>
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

        {state.phase < 4 ? (
          <HexForm
            key={`n1-phase-${state.phase}`}
            fields={[
              { key: 'flags', label: 'flags（2 位十六进制）', digits: 2, placeholder: '00' },
              { key: 'seq', label: 'seq（8 位十六进制）', digits: 8 },
              { key: 'ack', label: 'ack（8 位十六进制）', digits: 8 },
            ]}
            button="发出这一段"
            onSubmit={(values) =>
              level.run({
                kind: 'segment',
                flags: values.flags ?? 0,
                seq: (values.seq ?? 0) >>> 0,
                ack: (values.ack ?? 0) >>> 0,
              })
            }
          />
        ) : state.finished ? (
          <p className="hint">挥手完成：客户端在 TIME_WAIT 等了 {state.timer} 秒后 CLOSED。</p>
        ) : (
          <IntForm
            fields={[{ key: 'value', label: 'TIME_WAIT 计时器（秒）' }]}
            button="写入计时器"
            onSubmit={(values) => level.run({ kind: 'timer', value: values.value ?? 0 })}
          />
        )}

        <p className="hint">
          flags 位：FIN=0x01、ACK=0x10。FIN 也消耗一个序号；服务端 FIN 里捎带的数据同样占序号。
        </p>
      </div>
    </LabShell>
  )
}
