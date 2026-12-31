import { num } from '../../chapters/signal/common'
import {
  describeV2,
  V2_F0,
  V2_FS,
  V2_LIFTER,
  V2_META,
  V2_N,
  V2_PERIOD,
  type V2Op,
  type V2State,
  v2Cepstrum,
  v2Envelope,
  v2EnvelopeLevel,
  v2Signal,
} from '../../chapters/speech/v2-envelope'
import { Scope } from '../signal/Scope'
import { SignalShell } from '../signal/SignalShell'
import type { SignalDriver } from '../signal/useSignal'
import { useSignalLevel } from '../signal/useSignal'
import { FloatListField, NumberField } from '../signal/widgets'

export function V2Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(v2EnvelopeLevel, 'speech-v2', describeV2)
  return (
    <SignalShell meta={V2_META} level={level} onExit={onExit} aside={<V2Aside />}>
      <V2Stage level={level} />
    </SignalShell>
  )
}

function V2Stage({ level }: { level: SignalDriver<V2State, V2Op> }) {
  const state = level.state
  const lifter = state.lifter ?? V2_LIFTER
  const cepstrum = v2Cepstrum(state).slice(0, lifter + 1)
  const cepCells = indexed(cepstrum)
  const envelope = v2Envelope(state)
  const envCells = indexed(envelope.slice(0, 21))
  const signal = v2Signal(state)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          同态解卷积 · fs = {V2_FS} Hz · N = {V2_N} · f0 = {V2_F0} Hz
        </span>
        <h3>
          {state.phase === 0
            ? '由基音频率算周期 T'
            : state.phase === 1
              ? '定 lifter 截止 L：只留 c[0..L]'
              : state.phase === 2
                ? '用 c[0..L] 手算两个 bin 的对数包络'
                : state.phase === 3
                  ? '在低阶 lifter 包络上找第一个峰'
                  : '包络和完整对数谱差多少'}
        </h3>
      </div>

      <div className="sig-chip-row">
        <span className="sig-chip">T = {V2_PERIOD} 样本</span>
        <span className="sig-chip">倒谱峰在 q = {V2_PERIOD}</span>
        {state.lifter !== null ? <span className="sig-chip">L = {state.lifter}</span> : null}
        {state.peakBin !== null ? (
          <span className="sig-chip">
            第一峰 bin {state.peakBin} = {num((state.peakBin * V2_FS) / V2_N, 1)} Hz
          </span>
        ) : null}
      </div>

      {state.phase === 0 ? (
        <NumberField
          label="基音周期 T（样本数）"
          placeholder="0"
          button="写入 T"
          onSubmit={(value) => level.run({ kind: 'period', value })}
        />
      ) : null}
      {state.phase === 1 ? (
        <NumberField
          label="lifter 截止 L"
          placeholder="0"
          button="写入 L"
          onSubmit={(value) => level.run({ kind: 'lifter', value })}
        />
      ) : null}

      {state.phase >= 2 ? (
        <table className="sig-table">
          <thead>
            <tr>
              <th>倒谱 q</th>
              {cepCells.map((cell) => (
                <th key={`q-${cell.key}`}>{cell.at}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>c[q]</td>
              {cepCells.map((cell) => (
                <td key={`c-${cell.key}`}>{num(cell.value, 4)}</td>
              ))}
            </tr>
          </tbody>
        </table>
      ) : null}

      {state.phase === 2 ? (
        <FloatListField
          label={`logH[0] 与 logH[${V2_N / 4}]（空格分隔）`}
          placeholder="0.0 0.0"
          button="写入包络值"
          onSubmit={(values) => level.run({ kind: 'envelope', values })}
        />
      ) : null}

      {state.phase === 3 ? (
        <>
          <table className="sig-table">
            <thead>
              <tr>
                <th>bin k</th>
                {envCells.map((cell) => (
                  <th key={`k-${cell.key}`}>{cell.at}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>logH[k]</td>
                {envCells.map((cell) => (
                  <td key={`e-${cell.key}`}>{num(cell.value, 3)}</td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="hint">
            bin 频率 = bin × {V2_FS / V2_N} Hz。从 bin 1 往右找第一个「比左右都高」的。
          </p>
          <NumberField
            label="第一个局部极大的 bin"
            placeholder="0"
            button="写入峰位"
            onSubmit={(value) => level.run({ kind: 'peak', value })}
          />
        </>
      ) : null}

      {state.phase >= 2 ? (
        <Scope
          xRange={[0, 24]}
          yRange={[
            Math.min(...envelope.slice(0, 25)) - 0.5,
            Math.max(...envelope.slice(0, 25)) + 0.5,
          ]}
          series={[
            {
              id: 'env',
              kind: 'line',
              points: envelope.slice(0, 25).map((y, x) => ({ x, y })),
              tone: 'main',
            },
          ]}
          xTicks={8}
          yTicks={3}
          xLabel="bin k"
          yLabel="logH[k]"
          caption="低阶 lifter 后的对数包络：峰的位置就是声道的共振峰。"
        />
      ) : null}

      {state.phase >= 3 ? (
        <Scope
          xRange={[0, V2_N - 1]}
          yRange={[Math.min(...signal) - 0.3, Math.max(...signal) + 0.3]}
          series={[
            {
              id: 'vowel',
              kind: 'line',
              points: signal.map((y, x) => ({ x, y })),
              tone: 'ghost',
            },
          ]}
          xTicks={8}
          yTicks={3}
          xLabel="n"
          yLabel="x[n]"
          caption="原始浊音帧：脉冲串 ⊛ 声道。周期脉冲是声源，包络是声道。"
        />
      ) : null}
    </div>
  )
}

function V2Aside() {
  return (
    <div className="side-block">
      <h3>同态解卷积</h3>
      <p>浊音 = 声门脉冲串 ⊛ 声道冲激响应。时域卷积 → 频域相乘 → 取 log 变相加。</p>
      <p>
        <code>c = IFFT(ln|FFT(x)|)</code>
      </p>
      <p>
        低 quefrency 是声道包络，q = T 的尖峰是基音。只留 c[0..L]：
        <code> logH[k] = c[0] + 2·Σ c[q]·cos(2πqk/N)</code>
      </p>
      <p className="hint">
        N = {V2_N}，所以 k = {V2_N / 4} 时 cos(2πq·{V2_N / 4}/{V2_N}) = cos(πq/2)，按 0、−1、0、1
        循环。
      </p>
    </div>
  )
}

function indexed<T>(
  values: readonly T[],
): readonly { readonly key: string; readonly at: number; readonly value: T }[] {
  return values.map((value, at) => ({ key: `${at}:${String(value)}`, at, value }))
}
