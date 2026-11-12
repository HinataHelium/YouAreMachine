import { useState } from 'react'
import { num } from '../../chapters/signal/common'
import {
  describeS6,
  S6_FS,
  S6_META,
  S6_N,
  S6_STAGES,
  type S6Op,
  type S6State,
  s6Cepstrum,
  s6Data,
} from '../../chapters/signal/s6-cepstrum'
import { Scope } from './Scope'
import { SignalShell } from './SignalShell'
import { Spectrum } from './Spectrum'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'

export function S6Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s6Cepstrum, 'signal-s6', describeS6)
  return (
    <SignalShell meta={S6_META} level={level} onExit={onExit} aside={<S6Aside level={level} />}>
      <S6Stage level={level} />
    </SignalShell>
  )
}

function S6Stage({ level }: { level: SignalDriver<S6State, S6Op> }) {
  const state = level.state
  const data = s6Data(state)
  if (state.phase === 0) return <ChainStage level={level} data={data} />
  if (state.phase === 1) return <PeakStage level={level} data={data} />
  if (state.phase === 2) return <F0Stage level={level} data={data} />
  return <S6Final data={data} state={state} />
}

function ChainStage({
  level,
  data,
}: {
  level: SignalDriver<S6State, S6Op>
  data: ReturnType<typeof s6Data>
}) {
  const state = level.state
  const stage = S6_STAGES[state.chain.length]
  const chainLabels = state.chain.map((id) => {
    const found = S6_STAGES.flatMap((entry) => entry.choices).find((choice) => choice.id === id)
    return found?.label ?? id
  })
  const plotted = state.chain.length

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">搭变换链 · 第 {state.chain.length + 1} 级</span>
        <h3>{stage?.question ?? '链条接完了'}</h3>
      </div>

      <div className="sig-chain">
        {S6_STAGES.map((entry, index) => (
          <div
            key={entry.id}
            className={
              index === state.chain.length
                ? 'sig-chain-node is-current'
                : index < state.chain.length
                  ? 'sig-chain-node is-done'
                  : 'sig-chain-node'
            }
          >
            <span className="sig-chain-index">{String(index + 1).padStart(2, '0')}</span>
            <span className="sig-chain-title">{entry.title}</span>
            <span className="sig-chain-module">
              {index < state.chain.length ? chainLabels[index] : '?'}
            </span>
          </div>
        ))}
      </div>

      {stage ? (
        <div className="sig-choice-row">
          {stage.choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className="btn"
              onClick={() => level.run({ kind: 'chainStep', choice: choice.id })}
            >
              {choice.label}
            </button>
          ))}
        </div>
      ) : null}

      {plotted === 0 ? (
        <Scope
          xRange={[0, S6_N - 1]}
          yRange={[Math.min(...data.signal, 0) - 0.2, Math.max(...data.signal, 1) + 0.2]}
          series={[
            {
              id: 'signal',
              kind: 'stem',
              points: data.signal.map((value, index) => ({ x: index, y: value })),
              tone: 'main',
            },
          ]}
          xTicks={8}
          yTicks={3}
          xLabel="n"
          yLabel="x[n]"
          caption={`${S6_N} 点时域信号：周期脉冲串 + 短声道 + 回声。先把它搬进频域。`}
        />
      ) : null}

      {plotted === 1 ? (
        <Spectrum
          magnitudes={data.magnitude.slice(0, 33)}
          binHz={S6_FS / S6_N}
          caption="频域：一串等间距的谱线（基频与谐波），外面裹着声道的包络。"
        />
      ) : null}

      {plotted === 2 ? (
        <Scope
          xRange={[0, 32]}
          yRange={[
            Math.min(...data.logMagnitude.slice(0, 33)) - 4,
            Math.max(...data.logMagnitude.slice(0, 33)) + 4,
          ]}
          series={[
            {
              id: 'logmag',
              kind: 'line',
              points: data.logMagnitude
                .slice(0, 33)
                .map((value, index) => ({ x: index, y: value })),
              tone: 'main',
            },
          ]}
          xTicks={8}
          yTicks={3}
          xLabel="bin"
          yLabel="20log|X|"
          caption="取 log 之后，声道的乘性包络和谱线变成加性：低频是包络的慢变化，高频是谱线的快速起伏。"
        />
      ) : null}

      {plotted === 3 ? (
        <p className="hint">
          幅度谱已经取过 log。最后一步是 IFFT：把 log 幅度谱变回时域，但这次的"时间"叫 quefrency。
        </p>
      ) : null}
    </div>
  )
}

function PeakStage({
  level,
  data,
}: {
  level: SignalDriver<S6State, S6Op>
  data: ReturnType<typeof s6Data>
}) {
  const state = level.state
  const points = data.cepstrum.slice(0, 33).map((value, index) => ({ x: index, y: value }))
  const min = Math.min(...points.map((point) => point.y), 0)
  const max = Math.max(...points.map((point) => point.y), 0.1)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">倒谱域 · 找周期峰</span>
        <h3>第一个明显的周期峰，对应声带周期；回声是另一个峰</h3>
      </div>
      <Scope
        xRange={[0, 32]}
        yRange={[min - 0.1, max + 0.1]}
        series={[{ id: 'cepstrum', kind: 'stem', points, tone: 'main' }]}
        markers={
          state.peakIndex === null
            ? []
            : [
                {
                  x: state.peakIndex,
                  y: data.cepstrum[state.peakIndex] ?? 0,
                  label: '峰',
                  tone: 'ok',
                },
              ]
        }
        onPick={(x) => level.run({ kind: 'pickPeak', index: Math.round(x) })}
        snapX={1}
        xTicks={8}
        yTicks={3}
        xLabel="quefrency（样本）"
        yLabel="倒谱值"
        caption="横轴不是时间，是 quefrency（样本数）。点一个峰。回声的峰会在更右边。"
      />
      <p className="hint">
        倒谱里的峰位置 = 周期。回声也会产生一个峰，但它不是基频；基频对应的是最靠前的那个明显峰。
      </p>
    </div>
  )
}

function F0Stage({
  level,
  data,
}: {
  level: SignalDriver<S6State, S6Op>
  data: ReturnType<typeof s6Data>
}) {
  const state = level.state
  const [text, setText] = useState('')
  const parsed = Number.parseInt(text, 10)
  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">算基频</span>
        <h3>quefrency 是样本数，不是秒：f0 = fs / 周期</h3>
      </div>
      <div className="sig-chip-row">
        <span className="sig-chip">倒谱峰：{state.peakIndex}</span>
        <span className="sig-chip">fs = {S6_FS} Hz</span>
        <span className="sig-chip">周期 = {state.peakIndex} 个样本</span>
      </div>
      <div className="sig-write">
        <label className="hex-field">
          <span>基频 f0 / Hz</span>
          <input
            className="hex-input hex-input-wide"
            value={text}
            placeholder="例如 1000"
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
        倒谱峰在 {state.peakIndex}，fs = {S6_FS} Hz。周期 {state.peakIndex} 个样本 ={' '}
        {num(((state.peakIndex as number) / S6_FS) * 1000, 2)} ms；别把 quefrency 当成 Hz。
      </p>
      <Spectrum
        magnitudes={data.magnitude.slice(0, 33)}
        binHz={S6_FS / S6_N}
        caption="作为对照：频域的谱线间隔就是基频；倒谱只是把它变成了一个更直接的峰。"
      />
    </div>
  )
}

function S6Final({ data, state }: { data: ReturnType<typeof s6Data>; state: S6State }) {
  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">整条链走完了</span>
        <h3>倒谱把卷积变成加法，所以周期会变成一个峰</h3>
      </div>
      <table className="sig-table">
        <thead>
          <tr>
            <th>量</th>
            <th>值</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>声带周期</td>
            <td>{state.period} 个样本</td>
          </tr>
          <tr>
            <td>回声延迟</td>
            <td>{state.echo} 个样本</td>
          </tr>
          <tr>
            <td>倒谱峰</td>
            <td>{state.peakIndex}</td>
          </tr>
          <tr>
            <td>基频</td>
            <td>{state.f0} Hz</td>
          </tr>
        </tbody>
      </table>
      <Scope
        xRange={[0, 32]}
        yRange={[
          Math.min(...data.cepstrum.slice(0, 33)) - 0.1,
          Math.max(...data.cepstrum.slice(0, 33)) + 0.1,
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
            x: state.peakIndex as number,
            y: data.cepstrum[state.peakIndex as number] ?? 0,
            label: '基频周期',
            tone: 'ok',
          },
        ]}
        xTicks={8}
        yTicks={3}
        xLabel="quefrency（样本）"
        yLabel="倒谱值"
      />
      <p className="hint">
        周期 {state.period} 和回声 {state.echo}{' '}
        在倒谱里是两个分开的峰。你能读出"声带多快振动"和"回声多久回来"， 但读不出原始波形的相位。
      </p>
    </div>
  )
}

function S6Aside({ level }: { level: SignalDriver<S6State, S6Op> }) {
  const state = level.state
  return (
    <div className="side-block">
      <h3>变换链</h3>
      <p>
        当前：
        {state.chain.length === 0
          ? '时域'
          : state.chain.length >= 4
            ? '倒谱域'
            : `第 ${state.chain.length} 级之后`}
      </p>
      <p>链条：时域 →（FFT）频域 →（|·|）幅度 →（log）对数幅度 →（IFFT）倒谱域</p>
      <p className="hint">
        log 把"卷积"变成"加法"；IFFT
        再把加法变成倒谱里的峰。倒谱不是新变换，是"在频域里做一次对数，再回到时域"。
      </p>
      <p className="hint">
        fs = {S6_FS} Hz，N = {S6_N} 点。
      </p>
    </div>
  )
}
