import {
  describeV0,
  V0_FS,
  V0_META,
  V0_N,
  type V0Op,
  type V0State,
  v0Harmonics,
  v0Magnitudes,
  v0Signal,
} from '../../chapters/speech/v0-harmonics'
import { Scope } from '../signal/Scope'
import { SignalShell } from '../signal/SignalShell'
import { Spectrum } from '../signal/Spectrum'
import type { SignalDriver } from '../signal/useSignal'
import { useSignalLevel } from '../signal/useSignal'
import { NumberField, NumberListField } from '../signal/widgets'

export function V0Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(v0Harmonics, 'speech-v0', describeV0)
  return (
    <SignalShell meta={V0_META} level={level} onExit={onExit} aside={<V0Aside />}>
      <V0Stage level={level} />
    </SignalShell>
  )
}

function V0Stage({ level }: { level: SignalDriver<V0State, V0Op> }) {
  const state = level.state
  const signal = v0Signal(state)
  const magnitudes = v0Magnitudes(state)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          谐波合成 · fs = {V0_FS} Hz · N = {V0_N} · 周期 T = {state.period}
        </span>
        <h3>
          {state.phase === 0
            ? '由周期 T 与采样率算基频 f0'
            : state.phase === 1
              ? '写出第 1..6 条谐波的频率'
              : state.phase === 2
                ? '第 k 条谐波落在哪个 FFT bin'
                : state.phase === 3
                  ? 'fs/2 以下最多能放几次谐波'
                  : '前 6 条谐波叠回去，差多少'}
        </h3>
      </div>

      <div className="sig-chip-row">
        <span className="sig-chip">fs = {V0_FS} Hz</span>
        <span className="sig-chip">N = {V0_N}</span>
        <span className="sig-chip">周期 T = {state.period} 样本</span>
        {state.phase >= 1 ? <span className="sig-chip">f0 = {state.f0} Hz</span> : null}
      </div>

      <Scope
        xRange={[0, V0_N - 1]}
        yRange={[-0.2, 1.2]}
        series={[
          { id: 'pulse', kind: 'stem', points: signal.map((y, x) => ({ x, y })), tone: 'main' },
        ]}
        xTicks={8}
        yTicks={3}
        xLabel="n"
        yLabel="x[n]"
        caption="声门脉冲串：每 T 个样本放一个 1，其余是 0。"
      />

      {state.phase >= 3 ? (
        <Spectrum
          magnitudes={magnitudes}
          binHz={V0_FS / V0_N}
          caption="脉冲串的频谱：等间距的谐波梳，谱线间隔就是 f0 对应的 bin 数。"
        />
      ) : null}

      {state.phase === 0 ? (
        <NumberField
          label="基频 f0 / Hz"
          placeholder="0"
          button="写入 f0"
          onSubmit={(value) => level.run({ kind: 'f0', value })}
        />
      ) : null}
      {state.phase === 1 ? (
        <NumberListField
          label="前 6 条谐波频率（Hz，空格分隔）"
          placeholder="例如 100 200 300 400 500 600"
          button="写入谐波列"
          onSubmit={(values) => level.run({ kind: 'harmonics', values })}
        />
      ) : null}
      {state.phase === 2 ? (
        <NumberListField
          label="前 6 条谐波落在哪些 bin"
          placeholder="例如 1 2 3 4 5 6"
          button="写入 bin"
          onSubmit={(values) => level.run({ kind: 'bins', values })}
        />
      ) : null}
      {state.phase === 3 ? (
        <NumberField
          label="Nyquist 以下最多几条谐波"
          placeholder="0"
          button="写入上限"
          onSubmit={(value) => level.run({ kind: 'maxHarmonic', value })}
        />
      ) : null}

      {state.phase >= 2 && state.harmonics ? (
        <table className="sig-table">
          <thead>
            <tr>
              <th>谐波 k</th>
              {state.harmonics.map((freq, index) => (
                <th key={`h-${String(freq)}-${String(index)}`}>{index + 1}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>频率 Hz</td>
              {state.harmonics.map((freq, index) => (
                <td key={`f-${String(freq)}-${String(index)}`}>{freq}</td>
              ))}
            </tr>
            {state.bins ? (
              <tr>
                <td>bin</td>
                {state.bins.map((bin, index) => (
                  <td key={`b-${String(bin)}-${String(index)}`}>{bin}</td>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

function V0Aside() {
  return (
    <div className="side-block">
      <h3>谐波梳</h3>
      <p>周期 T 的脉冲串，每秒重复 fs / T 次 —— 这就是基频 f0。</p>
      <p>频谱只在一排离散频率上非零：f0、2f0、3f0……间距处处等于 f0。</p>
      <p className="hint">
        FFT 的 bin 宽是 fs / N = {V0_FS / V0_N} Hz；一条频率为 f 的谱线落在 bin = f·N / fs。
      </p>
    </div>
  )
}
