import { describeN2, N2_LABEL, N2_META, N2_PHASE_TITLES, n2Tls } from '../../chapters/net/n2-tls'
import { bytesToHex } from '../../domains/net'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { NumberListInput } from '../lab/widgets'
import { HexForm, IntForm } from './shared'

export function N2Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(n2Tls, 'net-n2', describeN2)
  const state = level.state

  return (
    <LabShell meta={N2_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">第 {Math.min(state.phase + 1, 5)} / 5 段</span>
          <h3>
            {state.phase === 0
              ? '写 ClientHello 记录头（5 字节）'
              : state.phase === 1
                ? '把打乱的三张证书按 issuer → subject 串成链'
                : state.phase === 2
                  ? '检查叶子证书：剩余有效天数 + SAN 匹配'
                  : state.phase === 3
                    ? '算 HkdfLabel 的 16 位 length 字段'
                    : '授权机器验证 Finished 的 HMAC'}
          </h3>
        </div>

        <div className="sig-chip-row">
          <span className="sig-chip">host = {state.host}</span>
          <span className="sig-chip">握手当天 = 第 {state.handshakeDay} 天</span>
          <span className="sig-chip">ClientHello 体 {state.bodyLen} 字节</span>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>显示下标</th>
              <th>subject</th>
              <th>issuer</th>
              <th>notBefore</th>
              <th>notAfter</th>
              <th>SAN</th>
            </tr>
          </thead>
          <tbody>
            {state.certs.map((cert, index) => (
              <tr key={`${cert.subject}-${cert.notBefore}`}>
                <td>{index}</td>
                <td>{cert.subject}</td>
                <td>{cert.issuer}</td>
                <td>{cert.notBefore}</td>
                <td>{cert.notAfter}</td>
                <td>{cert.sans.length === 0 ? '—' : cert.sans.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {state.phase === 0 ? (
          <HexForm
            fields={[
              {
                key: 'header',
                label: '记录头：16 0303 + 2 字节 length（共 10 位十六进制）',
                digits: 10,
                placeholder: '1603030000',
              },
            ]}
            button="写入记录头"
            onSubmit={(values) => {
              const raw = (values.header ?? 0).toString(16).padStart(10, '0')
              return level.run({ kind: 'clientHello', header: raw })
            }}
          />
        ) : null}

        {state.phase === 1 ? (
          <NumberListInput
            label="证书链下标（根 → 中间 → 叶，3 个数）"
            placeholder="例如 2 0 1"
            onSubmit={(values) => level.run({ kind: 'chainOrder', values })}
            autoFocus
          />
        ) : null}

        {state.phase === 2 ? (
          <IntForm
            fields={[
              { key: 'daysLeft', label: '叶子剩余有效天数（notAfter − 握手当天）' },
              { key: 'sanIndex', label: 'SAN 中与 host 相同的下标（没有写 -1）' },
            ]}
            button="写入检查结果"
            onSubmit={(values) =>
              level.run({
                kind: 'checks',
                daysLeft: values.daysLeft ?? 0,
                sanIndex: values.sanIndex ?? 0,
              })
            }
          />
        ) : null}

        {state.phase === 3 ? (
          <>
            <p className="hint">
              HkdfLabel = uint16 length(2) || uint8 labelLen(1) || "tls13 " + "{N2_LABEL}" (6+
              {N2_LABEL.length}) || uint8 ctxLen(1) || context({state.transcriptHash.length})
            </p>
            <p className="hint">transcript hash = {bytesToHex(state.transcriptHash)}</p>
            <HexForm
              fields={[
                {
                  key: 'length',
                  label: 'HkdfLabel length 字段（4 位十六进制）',
                  digits: 4,
                  placeholder: '0000',
                },
              ]}
              button="写入长度并派生"
              onSubmit={(values) => level.run({ kind: 'hkdfLength', value: values.length ?? 0 })}
            />
          </>
        ) : null}

        {state.phase === 4 && !state.finished ? (
          <>
            <p className="hint">
              收到的 Finished = {bytesToHex(state.receivedFinished)}（server 发来的 32 字节校验值）
            </p>
            <div className="op-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => level.run({ kind: 'verifyFinished' })}
              >
                授权机器验证 Finished（记 1 次代做）
              </button>
            </div>
          </>
        ) : null}

        {state.finished ? (
          <p className="hint">
            {N2_PHASE_TITLES[4]}：
            {state.finishedOk ? 'HMAC 一致，握手完成。' : 'HMAC 不一致，握手中止。'}
          </p>
        ) : null}
      </div>
    </LabShell>
  )
}
