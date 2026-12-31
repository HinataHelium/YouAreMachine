import { num } from '../../chapters/signal/common'
import {
  describeV3,
  V3_FILTERS,
  V3_FMAX,
  V3_FS,
  V3_META,
  V3_N,
  type V3Op,
  type V3State,
  v3Bank,
  v3Bins,
  v3Energies,
  v3Filter,
  v3Mel,
  v3Power,
} from '../../chapters/speech/v3-mel'
import { SignalShell } from '../signal/SignalShell'
import { Spectrum } from '../signal/Spectrum'
import type { SignalDriver } from '../signal/useSignal'
import { useSignalLevel } from '../signal/useSignal'
import { FloatListField, NumberField } from '../signal/widgets'

export function V3Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(v3Mel, 'speech-v3', describeV3)
  return (
    <SignalShell meta={V3_META} level={level} onExit={onExit} aside={<V3Aside />}>
      <V3Stage level={level} />
    </SignalShell>
  )
}

function V3Stage({ level }: { level: SignalDriver<V3State, V3Op> }) {
  const state = level.state
  const bank = v3Bank()
  const filter = v3Filter(state)
  const bins = v3Bins(state)
  const power = v3Power(state)
  const energies = v3Energies(state)
  const binHz = V3_FS / V3_N
  const edgeCells = indexed(bank.edgesHz)
  const energyCells = indexed(energies)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          听觉滤波器组 · fs = {V3_FS} Hz · N = {V3_N} · {V3_FILTERS} 个频带 · bin 宽 {binHz} Hz
        </span>
        <h3>
          {state.phase === 0
            ? '把 1000 Hz 压到 Mel 刻度上'
            : state.phase === 1
              ? '把 mel(0)..mel(4000) 等分成 10 个边界点'
              : state.phase === 2
                ? `手算第 ${state.filterIndex} 个三角滤波器在每个通带 bin 上的权重`
                : state.phase === 3
                  ? `用权重把第 ${state.filterIndex} 个滤波器的频带能量加起来`
                  : '把频带能量铺回功率谱'}
        </h3>
      </div>

      <div className="sig-chip-row">
        <span className="sig-chip">mel(f) = 2595·log10(1 + f/700)</span>
        <span className="sig-chip">bin 频率 = bin × {binHz} Hz</span>
        <span className="sig-chip">
          第 {state.filterIndex} / {V3_FILTERS} 个滤波器
        </span>
      </div>

      <table className="sig-table">
        <thead>
          <tr>
            <th>边界点 i</th>
            {edgeCells.map((cell) => (
              <th key={`edge-i-${cell.key}`}>{cell.at}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>频率 Hz</td>
            {edgeCells.map((cell) => (
              <td key={`edge-${cell.key}`}>{num(cell.value, 2)}</td>
            ))}
          </tr>
        </tbody>
      </table>

      {state.phase === 0 ? (
        <NumberField
          label="mel(1000)"
          placeholder="0"
          button="写入 mel(1000)"
          onSubmit={(value) => level.run({ kind: 'mel1000', value })}
        />
      ) : null}
      {state.phase === 1 ? (
        <NumberField
          label="等 mel 步长"
          placeholder="0.0"
          decimal
          button="写入步长"
          onSubmit={(value) => level.run({ kind: 'melStep', value })}
        />
      ) : null}

      {state.phase === 2 ? (
        <>
          <p className="hint">
            滤波器 {filter.index}：左边界 {num(filter.left, 2)} Hz，中心 {num(filter.center, 2)}{' '}
            Hz，右边界 {num(filter.right, 2)} Hz。通带内 bin：
            {bins.map((bin) => `${bin}（${bin * binHz} Hz）`).join('、')}。
          </p>
          <FloatListField
            label={`通带内 ${bins.length} 个 bin 的权重（按 bin 从小到大，空格分隔）`}
            placeholder="0.0 0.0 0.0"
            button="写入权重"
            onSubmit={(values) => level.run({ kind: 'weights', values })}
          />
        </>
      ) : null}

      {state.phase >= 2 && state.phase <= 3 ? (
        <table className="sig-table">
          <thead>
            <tr>
              <th>bin</th>
              {bins.map((bin) => (
                <th key={`bin-${bin}`}>{bin}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>频率 Hz</td>
              {bins.map((bin) => (
                <td key={`hz-${bin}`}>{bin * binHz}</td>
              ))}
            </tr>
            <tr>
              <td>功率 P[k]</td>
              {bins.map((bin) => (
                <td key={`p-${bin}`}>{num(power[bin] as number, 4)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      ) : null}

      {state.phase === 3 ? (
        <NumberField
          label={`第 ${state.filterIndex} 个滤波器的频带能量 E`}
          placeholder="0.0"
          decimal
          button="写入能量"
          onSubmit={(value) => level.run({ kind: 'energy', value })}
        />
      ) : null}

      {state.phase >= 3 ? (
        <>
          <table className="sig-table">
            <thead>
              <tr>
                <th>频带</th>
                {energyCells.map((cell) => (
                  <th key={`band-${cell.key}`}>{cell.at + 1}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>能量</td>
                {energyCells.map((cell) => (
                  <td key={`energy-${cell.key}`}>{num(cell.value, 3)}</td>
                ))}
              </tr>
            </tbody>
          </table>
          <Spectrum
            magnitudes={power.map((value) => Math.sqrt(value))}
            binHz={binHz}
            caption="当前帧的幅度谱；三角滤波器把落在通带里的 bin 按权重折成一个能量。"
          />
        </>
      ) : null}
    </div>
  )
}

function V3Aside() {
  return (
    <div className="side-block">
      <h3>Mel 刻度</h3>
      <p>
        <code>mel(f) = 2595·log10(1 + f/700)</code>，反变换 <code>f = 700·(10^(mel/2595) − 1)</code>
        。
      </p>
      <p>
        {V3_FILTERS} 个三角滤波器需要 {V3_FILTERS + 2} 个等 Mel 间隔的边界点，覆盖 0..{V3_FMAX} Hz。
      </p>
      <p>每个滤波器在自己的通带内是一个三角形：左边界权重 0，中心 1，右边界 0，中间线性插值。</p>
      <p className="hint">
        bin 频率 = bin × fs / N = bin × {V3_FS / V3_N} Hz，只有严格落在左右边界之间的 bin 有权重。
      </p>
    </div>
  )
}

function indexed<T>(
  values: readonly T[],
): readonly { readonly key: string; readonly at: number; readonly value: T }[] {
  return values.map((value, at) => ({ key: `${at}:${String(value)}`, at, value }))
}
