import { num } from '../../chapters/signal/common'
import {
  describeV4,
  V4_BANDS,
  V4_DCT_TABLE,
  V4_KEEP,
  V4_META,
  type V4Op,
  type V4State,
  v4Coefficients,
  v4Energies,
  v4LogEnergies,
  v4Mfcc,
} from '../../chapters/speech/v4-mfcc'
import { SignalShell } from '../signal/SignalShell'
import type { SignalDriver } from '../signal/useSignal'
import { useSignalLevel } from '../signal/useSignal'
import { FloatListField, NumberField } from '../signal/widgets'

export function V4Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(v4Mfcc, 'speech-v4', describeV4)
  return (
    <SignalShell meta={V4_META} level={level} onExit={onExit} aside={<V4Aside />}>
      <V4Stage level={level} />
    </SignalShell>
  )
}

function V4Stage({ level }: { level: SignalDriver<V4State, V4Op> }) {
  const state = level.state
  const energies = v4Energies(state)
  const logs = v4LogEnergies(state)
  const coefficients = v4Coefficients(state)
  const energyCells = indexed(energies)
  const logCells = indexed(logs)
  const coeffCells = indexed(coefficients)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          MFCC 计算器 · {V4_BANDS} 个 Mel 频带 → {V4_BANDS} 个 log 能量 → DCT-II
        </span>
        <h3>
          {state.phase === 0
            ? '把 8 个频带能量逐个取自然对数'
            : state.phase === 1
              ? 'c0：8 个 log 能量直接相加'
              : state.phase === 2
                ? 'c1：按 m = 1 余弦表做 8 项乘加'
                : state.phase === 3
                  ? 'c2：按 m = 2 余弦表做 8 项乘加'
                  : '只用前 3 个系数做 IDCT 重建 log-mel'}
        </h3>
      </div>

      <table className="sig-table">
        <thead>
          <tr>
            <th>频带 k</th>
            {energyCells.map((cell) => (
              <th key={`k-${cell.key}`}>{cell.at}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>能量 E[k]</td>
            {energyCells.map((cell) => (
              <td key={`e-${cell.key}`}>{num(cell.value, 4)}</td>
            ))}
          </tr>
          <tr>
            <td>ln(E[k])（机器参考）</td>
            {logCells.map((cell) => (
              <td key={`l-${cell.key}`}>{state.phase === 0 ? '?' : num(cell.value, 4)}</td>
            ))}
          </tr>
        </tbody>
      </table>

      {state.phase === 0 ? (
        <FloatListField
          label="8 个 ln(E[k])（自然对数，空格分隔）"
          placeholder="0.0 0.0 0.0 0.0 0.0 0.0 0.0 0.0"
          button="写入对数"
          onSubmit={(values) => level.run({ kind: 'logs', values })}
        />
      ) : null}

      {state.phase === 1 ? (
        <NumberField
          label="c0"
          placeholder="0.0"
          decimal
          button="写入 c0"
          onSubmit={(value) => level.run({ kind: 'c0', value })}
        />
      ) : null}

      {state.phase === 2 ? (
        <>
          <CosineRow order={1} />
          <NumberField
            label="c1"
            placeholder="0.0"
            decimal
            button="写入 c1"
            onSubmit={(value) => level.run({ kind: 'c1', value })}
          />
        </>
      ) : null}

      {state.phase === 3 ? (
        <>
          <CosineRow order={2} />
          <NumberField
            label="c2"
            placeholder="0.0"
            decimal
            button="写入 c2"
            onSubmit={(value) => level.run({ kind: 'c2', value })}
          />
        </>
      ) : null}

      {state.phase >= 1 ? (
        <div className="sig-chip-row">
          {state.c0 !== null ? <span className="sig-chip">c0 = {num(state.c0, 4)}</span> : null}
          {state.c1 !== null ? <span className="sig-chip">c1 = {num(state.c1, 4)}</span> : null}
          {state.c2 !== null ? <span className="sig-chip">c2 = {num(state.c2, 4)}</span> : null}
        </div>
      ) : null}

      {state.phase >= 4 ? (
        <table className="sig-table">
          <thead>
            <tr>
              <th>系数</th>
              {coeffCells.map((cell) => (
                <th key={`c-${cell.key}`}>c{cell.at}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>值</td>
              {coeffCells.map((cell) => (
                <td key={`cv-${cell.key}`}>
                  {cell.at < V4_KEEP ? num(cell.value, 4) : `${num(cell.value, 4)}（机器）`}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

function CosineRow({ order }: { readonly order: number }) {
  const row = V4_DCT_TABLE.find((entry) => entry.order === order)
  if (!row) return null
  return (
    <table className="sig-table">
      <thead>
        <tr>
          <th>k</th>
          {indexed(row.cos).map((cell) => (
            <th key={`dk-${cell.key}`}>{cell.at}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            cos(π·{order}·(k+0.5)/{V4_BANDS})
          </td>
          {indexed(row.cos).map((cell) => (
            <td key={`dc-${cell.key}`}>{cell.value.toFixed(4)}</td>
          ))}
        </tr>
      </tbody>
    </table>
  )
}

function V4Aside() {
  return (
    <div className="side-block">
      <h3>MFCC 流水线</h3>
      <p>一帧语音 → 功率谱 → {V4_BANDS} 个 Mel 频带能量 → 取自然对数 → DCT-II。</p>
      <p>
        <code>
          c[m] = Σ_{'{k=0..7}'} x[k]·cos(π·m·(k+0.5)/{V4_BANDS})
        </code>
      </p>
      <p>m = 0 时 cos 恒为 1，所以 c0 就是 8 个 log 能量的和。</p>
      <p className="hint">
        这里用未归一化的 DCT-II：c0 是总和，m ≥ 1 是 8 项带符号乘加。只保留前 {V4_KEEP}{' '}
        个系数做逆变换时要用 x[k] = c0/M + (2/M)·Σ c[m]·cos(…)。
      </p>
    </div>
  )
}

function indexed<T>(
  values: readonly T[],
): readonly { readonly key: string; readonly at: number; readonly value: T }[] {
  return values.map((value, at) => ({ key: `${at}:${String(value)}`, at, value }))
}
