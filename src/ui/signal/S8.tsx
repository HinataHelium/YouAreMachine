import { useState } from 'react'
import { num } from '../../chapters/signal/common'
import {
  describeS8,
  S8_BIT_CHOICES,
  S8_BITS,
  S8_CUTOFF,
  S8_CUTOFF_CHOICES,
  S8_F0,
  S8_FS,
  S8_FS_CHOICES,
  S8_INTERFERER,
  S8_META,
  S8_N,
  type S8Op,
  type S8State,
  s8Chain,
  s8Data,
  s8RawAt,
} from '../../chapters/signal/s8-chain'
import { magnitudeSpectrum } from '../../domains/dsp'
import { Scope, type ScopeSeries } from './Scope'
import { SignalShell } from './SignalShell'
import { Spectrum } from './Spectrum'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'
import { ChoiceButtons } from './widgets'

const DOMAINS = [
  '连续 → 离散',
  '连续 → 码',
  '去高频',
  '时域 → 频域',
  '复数 → 幅度',
  '乘性 → 加性',
  '频域 → 倒谱域',
  '周期峰',
  'Hz',
  '信息账本',
] as const

const STAGES = [
  '采样',
  '量化',
  '预滤波',
  'FFT',
  '幅度',
  'log',
  '倒谱',
  '找峰',
  '输出 f0',
  '逆回放',
] as const

export function S8Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s8Chain, 'signal-s8', describeS8)
  return (
    <SignalShell meta={S8_META} level={level} onExit={onExit} aside={<S8Aside level={level} />}>
      <S8Stage level={level} />
    </SignalShell>
  )
}

function S8Stage({ level }: { level: SignalDriver<S8State, S8Op> }) {
  const state = level.state
  const data = s8Data(state)
  const phases = level.view.phases

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          综合链 · 第 {Math.min(state.phase + 1, phases.length)}/{phases.length} 段
        </span>
        <h3>{phases[Math.min(state.phase, phases.length - 1)]?.title}</h3>
      </div>
      <p className="hint">当前域：{DOMAINS[Math.min(state.phase, DOMAINS.length - 1)]}</p>

      {state.phase === 0 ? <SampleStage level={level} data={data} /> : null}
      {state.phase === 1 ? <QuantizeStage level={level} data={data} /> : null}
      {state.phase === 2 ? <FilterStage level={level} data={data} /> : null}
      {state.phase >= 3 && state.phase <= 6 ? <TransformStage level={level} data={data} /> : null}
      {state.phase === 7 ? <PeakStage level={level} data={data} /> : null}
      {state.phase === 8 ? <F0Stage level={level} data={data} /> : null}
      {state.phase === 9 ? <S8Final state={state} data={data} /> : null}
    </div>
  )
}

function SampleStage({
  level,
  data,
}: {
  level: SignalDriver<S8State, S8Op>
  data: ReturnType<typeof s8Data>
}) {
  const state = level.state
  const rawPoints = Array.from({ length: 513 }, (_, index) => {
    const t = index / 512
    return { x: t, y: s8RawAt(t, state.noise) }
  })
  const samplePoints = data.samples.map((value, index) => ({ x: index / state.fs, y: value }))
  const series: ScopeSeries[] = [
    { id: 'raw', kind: 'line', points: rawPoints, tone: state.sampled ? 'ghost' : 'main' },
  ]
  if (state.sampled) {
    series.push({ id: 'samples', kind: 'stem', points: samplePoints, tone: 'warm' })
  }

  return (
    <>
      <Scope
        xRange={[0, 1]}
        yRange={[-0.6, 0.6]}
        series={series}
        xTicks={8}
        yTicks={4}
        xLabel="t / s"
        yLabel="x(t)"
        caption={`连续信号：8 Hz 脉冲串 + 声道 + 20 样本回声 + ${S8_INTERFERER} Hz 干扰。竖条是采样点。`}
      />
      <ChoiceButtons
        label="采样率"
        choices={S8_FS_CHOICES.map((value) => ({ value, label: `${value} Hz` }))}
        value={state.fs}
        onPick={(value) => level.run({ kind: 'setFs', value })}
      />
      <div className="op-row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => level.run({ kind: 'sample' })}
        >
          授权机器采样 {S8_N} 点（记 1 次代做）
        </button>
        <span className="badge">目标：64 Hz（64 点正好 1 秒）</span>
      </div>
      {state.sampled && state.fs !== S8_FS ? (
        state.fs < 2 * S8_INTERFERER ? (
          <p className="hint sig-warn">
            {state.fs} Hz 采样下，{S8_INTERFERER} Hz 会折回{' '}
            {Math.abs(27 - Math.round(27 / state.fs) * state.fs)} Hz，24 Hz 也会折回；先把采样率
            改回 64 Hz 再采一次。
          </p>
        ) : (
          <p className="hint sig-warn">
            {state.fs} Hz 也满足 Nyquist，但这一关固定用 64 Hz，好让 bin 正好是 1 Hz。 改回 64 Hz
            再采一次。
          </p>
        )
      ) : null}
      <p className="hint">64 Hz 采样时，8 Hz 周期正好是 8 个样本；这也是后面倒谱峰的位置。</p>
    </>
  )
}

function QuantizeStage({
  level,
  data,
}: {
  level: SignalDriver<S8State, S8Op>
  data: ReturnType<typeof s8Data>
}) {
  const state = level.state
  const series: ScopeSeries[] = [
    {
      id: 'samples',
      kind: 'stem',
      points: data.samples.map((value, index) => ({ x: index, y: value })),
      tone: 'dim',
    },
    {
      id: 'recon',
      kind: 'step',
      points: data.reconstruction.map((value, index) => ({ x: index, y: value })),
      tone: 'main',
    },
  ]

  return (
    <>
      <Scope
        xRange={[0, S8_N - 1]}
        yRange={[-0.6, 0.6]}
        series={series}
        xTicks={8}
        yTicks={4}
        xLabel="n"
        yLabel="幅度"
        caption="灰竖条是采样值，青色台阶是 6 bit 量化后的重建值。"
      />
      <ChoiceButtons
        label="位深"
        choices={S8_BIT_CHOICES.map((value) => ({ value, label: `${value} bit` }))}
        value={state.bits}
        onPick={(value) => level.run({ kind: 'setBits', value })}
      />
      <div className="op-row">
        <QuantizeCodeInput
          onSubmit={(value) => level.run({ kind: 'quantize', value })}
          disabled={state.bits !== S8_BITS}
        />
        <span className="badge">目标：6 bit（64 档）；LSB = {num(1 / 2 ** state.bits, 4)}</span>
      </div>
      {state.quantized && state.bits !== S8_BITS ? (
        <p className="hint sig-warn">
          {state.bits} bit 的量化噪声太大，会让倒谱峰偏移；这一关用 6 bit。改回 6 bit 再量化。
        </p>
      ) : null}
    </>
  )
}

function QuantizeCodeInput({
  onSubmit,
  disabled,
}: {
  readonly onSubmit: (value: number) => void
  readonly disabled?: boolean
}) {
  const [text, setText] = useState('')
  const parsed = Number.parseInt(text, 10)
  const ready = Number.isInteger(parsed) && parsed >= 0 && parsed < 64
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready || disabled) return
        onSubmit(parsed)
        setText('')
      }}
    >
      <label className="hex-field">
        <span>第 0 个采样值的码（自己算：⌊(0.5 + x[0]) · 64⌋）</span>
        <input
          className="hex-input hex-input-wide"
          value={text}
          placeholder="0–63"
          spellCheck={false}
          inputMode="numeric"
          disabled={disabled}
          onChange={(event) => setText(event.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!ready || disabled}>
        量化（其余 63 个码机器代做，记 1 次）
      </button>
    </form>
  )
}

function FilterStage({
  level,
  data,
}: {
  level: SignalDriver<S8State, S8Op>
  data: ReturnType<typeof s8Data>
}) {
  const state = level.state
  const before = magnitudeSpectrum(data.reconstruction).slice(0, 33)
  return (
    <>
      <div className="sig-spectrum-pair">
        <Spectrum
          magnitudes={before}
          binHz={state.fs / S8_N}
          caption="滤波前：8 / 16 / 24 Hz 谱线 + 27 Hz 干扰"
        />
        <Spectrum
          magnitudes={data.spectrum.slice(0, 33)}
          binHz={state.fs / S8_N}
          highlight={S8_F0}
          caption="滤波后：27 Hz 被压下去，8 / 16 Hz 保留"
        />
      </div>
      <ChoiceButtons
        label="截止频率"
        choices={[
          ...S8_CUTOFF_CHOICES.map((value) => ({ value, label: `${value} Hz` })),
          { value: null, label: '关' },
        ]}
        value={state.cutoff}
        onPick={(value) => level.run({ kind: 'setCutoff', value })}
      />
      <div className="op-row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => level.run({ kind: 'filter' })}
        >
          授权机器滤波（64 点 FFT + 逐频点衰减 + IFFT，记 1 次代做）
        </button>
        <span className="badge">目标：20 Hz（高于 8 Hz，低于 Nyquist 32 Hz）</span>
      </div>
      {state.filtered && state.cutoff !== S8_CUTOFF ? (
        <p className="hint sig-warn">
          截止 {state.cutoff ?? '关'} 时 27 Hz 还在，倒谱会把干扰当成周期结构；先用 20 Hz。
        </p>
      ) : null}
    </>
  )
}

function TransformStage({
  level,
  data,
}: {
  level: SignalDriver<S8State, S8Op>
  data: ReturnType<typeof s8Data>
}) {
  const state = level.state
  const labels = ['FFT', '取幅度', '取 log', 'IFFT']
  const index = state.phase - 3

  return (
    <>
      <div className="op-row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() =>
            level.run(
              state.phase === 3
                ? { kind: 'fft' }
                : state.phase === 4
                  ? { kind: 'abs' }
                  : state.phase === 5
                    ? { kind: 'log' }
                    : { kind: 'ifft' },
            )
          }
        >
          {labels[index]} · 授权机器代做（记 1 次）
        </button>
        <span className="badge">
          当前：{index === 0 ? '滤波后的离散序列' : labels[index - 1]} 之后
        </span>
      </div>
      {state.phase >= 4 && state.phase <= 5 ? (
        <Spectrum
          magnitudes={data.spectrum.slice(0, 33)}
          binHz={state.fs / S8_N}
          highlight={S8_F0}
          caption="频域：8 Hz 基频与 16 Hz 二次谐波。取 log 之后，谱线的乘性包络会变成加性。"
        />
      ) : null}
      {state.phase === 3 ? <p className="hint">按下 FFT，把滤波后的 64 个样本搬到频域。</p> : null}
      {state.phase === 5 ? (
        <Scope
          xRange={[0, 32]}
          yRange={[Math.min(...data.logSpectrum) - 4, Math.max(...data.logSpectrum) + 4]}
          series={[
            {
              id: 'log',
              kind: 'line',
              points: data.logSpectrum.map((value, bin) => ({ x: bin, y: value })),
              tone: 'main',
            },
          ]}
          xTicks={8}
          yTicks={3}
          xLabel="bin"
          yLabel="20log|X|"
          caption="对数幅度谱：低频的慢变化是声道包络，高频的等间距起伏是基频的谱线。"
        />
      ) : null}
      {state.phase === 6 ? (
        <p className="hint">log 幅度谱还在频域。按下 IFFT，回到倒谱域 —— 下一步才是找峰。</p>
      ) : null}
    </>
  )
}

function PeakStage({
  level,
  data,
}: {
  level: SignalDriver<S8State, S8Op>
  data: ReturnType<typeof s8Data>
}) {
  const state = level.state
  const points = data.cepstrum.slice(0, 33).map((value, index) => ({ x: index, y: value }))
  return (
    <>
      <Scope
        xRange={[0, 32]}
        yRange={[
          Math.min(...points.map((point) => point.y)) - 0.05,
          Math.max(...points.map((point) => point.y)) + 0.05,
        ]}
        series={[{ id: 'cepstrum', kind: 'stem', points, tone: 'main' }]}
        markers={
          state.peak === null
            ? []
            : [{ x: state.peak, y: data.cepstrum[state.peak] ?? 0, label: '峰', tone: 'ok' }]
        }
        onPick={(x) => level.run({ kind: 'pickPeak', index: Math.round(x) })}
        snapX={1}
        xTicks={8}
        yTicks={3}
        xLabel="quefrency（样本）"
        yLabel="倒谱值"
        caption="点第一个明显的周期峰；回声在更右边，不是基频。"
      />
      <p className="hint">
        基频对应的周期峰在倒谱的最前面；回声会出现在更右边。峰的位置就是周期（样本数）。
      </p>
    </>
  )
}

function F0Stage({
  level,
  data,
}: {
  level: SignalDriver<S8State, S8Op>
  data: ReturnType<typeof s8Data>
}) {
  const state = level.state
  const [text, setText] = useState('')
  const parsed = Number.parseInt(text, 10)
  return (
    <>
      <div className="sig-chip-row">
        <span className="sig-chip">quefrency = {state.peak}</span>
        <span className="sig-chip">fs = {state.fs} Hz</span>
        <span className="sig-chip">周期 = {state.peak} 个样本</span>
      </div>
      <div className="sig-write">
        <label className="hex-field">
          <span>基频 f0 / Hz</span>
          <input
            className="hex-input hex-input-wide"
            value={text}
            placeholder="例如 8"
            inputMode="numeric"
            onChange={(event) => setText(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && Number.isFinite(parsed)) {
                level.run({ kind: 'submitF0', value: parsed })
              }
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!Number.isFinite(parsed)}
          onClick={() => level.run({ kind: 'submitF0', value: parsed })}
        >
          输出基频
        </button>
      </div>
      <p className="hint">
        f0 = fs / quefrency = {state.fs} / {state.peak}。quefrency 是样本数，不是秒。
      </p>
      <Spectrum
        magnitudes={data.spectrum.slice(0, 33)}
        binHz={state.fs / S8_N}
        highlight={S8_F0}
        caption="频域里 8 Hz 处的那根谱线，就是倒谱峰对应的周期。"
      />
    </>
  )
}

function S8Final({ state, data }: { state: S8State; data: ReturnType<typeof s8Data> }) {
  return (
    <>
      <ol className="sig-chain is-compact">
        {STAGES.map((title, index) => (
          <li key={title} className="sig-chain-node is-done">
            <span className="sig-chain-index">{String(index + 1).padStart(2, '0')}</span>
            <span className="sig-chain-title">{title}</span>
            <span className="sig-chain-module">{DOMAINS[index]}</span>
          </li>
        ))}
      </ol>
      <table className="sig-table">
        <thead>
          <tr>
            <th>环节</th>
            <th>输入</th>
            <th>输出</th>
            <th>丢了什么</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>采样</td>
            <td>连续时间</td>
            <td>64 个样本 / {state.fs} Hz</td>
            <td>点与点之间的时间</td>
          </tr>
          <tr>
            <td>量化</td>
            <td>连续幅度</td>
            <td>{state.bits} bit 码</td>
            <td>幅度分辨率</td>
          </tr>
          <tr>
            <td>预滤波</td>
            <td>离散序列</td>
            <td>{state.cutoff} Hz 以下</td>
            <td>24 / 27 Hz 频带</td>
          </tr>
          <tr>
            <td>FFT → 幅度</td>
            <td>时域</td>
            <td>|X|</td>
            <td>相位</td>
          </tr>
          <tr>
            <td>log → IFFT</td>
            <td>幅度谱</td>
            <td>倒谱</td>
            <td>相位与波形细节，保留周期</td>
          </tr>
          <tr>
            <td>找峰 → f0</td>
            <td>倒谱</td>
            <td>{state.f0} Hz</td>
            <td>除基频外的所有细节</td>
          </tr>
        </tbody>
      </table>
      <Scope
        xRange={[0, 32]}
        yRange={[
          Math.min(...data.cepstrum.slice(0, 33)) - 0.05,
          Math.max(...data.cepstrum.slice(0, 33)) + 0.05,
        ]}
        series={[
          {
            id: 'cepstrum',
            kind: 'stem',
            points: data.cepstrum.slice(0, 33).map((value, index) => ({ x: index, y: value })),
            tone: 'main',
          },
        ]}
        markers={[
          {
            x: state.peak as number,
            y: data.cepstrum[state.peak as number] ?? 0,
            label: '周期',
            tone: 'ok',
          },
        ]}
        xTicks={8}
        yTicks={3}
        xLabel="quefrency（样本）"
        yLabel="倒谱值"
      />
      <p className="hint">
        整条链的结论：你从一段含噪信号里读出了 {state.f0} Hz 的基频，代价是相位、幅度细节和 24/27 Hz
        频带。 链图上的每一段都在做同一件事：选择保留什么。
      </p>
    </>
  )
}

function S8Aside({ level }: { level: SignalDriver<S8State, S8Op> }) {
  const state = level.state
  return (
    <div className="side-block">
      <h3>整条链</h3>
      <table className="sig-table">
        <tbody>
          <tr>
            <td>采样率</td>
            <td>{state.fs} Hz</td>
          </tr>
          <tr>
            <td>位深</td>
            <td>{state.bits} bit</td>
          </tr>
          <tr>
            <td>截止</td>
            <td>{state.cutoff === null ? '关' : `${state.cutoff} Hz`}</td>
          </tr>
          <tr>
            <td>倒谱峰</td>
            <td>{state.peak ?? '—'}</td>
          </tr>
          <tr>
            <td>基频</td>
            <td>{state.f0 ?? '—'} Hz</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        信号：8 Hz 脉冲串 + 声道 + 20 样本回声 + 27 Hz 干扰。整条链的输出只有基频，
        但每一步都保留了不同的东西。
      </p>
    </div>
  )
}
