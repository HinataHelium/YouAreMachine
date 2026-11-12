import { num, wrapDegrees } from '../../chapters/signal/common'
import {
  describeS0,
  S0_META,
  S0_VALUE_MAX,
  S0_VALUE_STEP,
  type S0Op,
  type S0State,
  s0Continuous,
  s0HarmonicWave,
  s0TrueValue,
} from '../../chapters/signal/s0-continuous'
import { Scope, type ScopeSeries } from './Scope'
import { SignalShell } from './SignalShell'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'

export function S0Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s0Continuous, 'signal-s0', describeS0)
  return (
    <SignalShell meta={S0_META} level={level} onExit={onExit} aside={<S0Aside level={level} />}>
      <S0Stage level={level} />
    </SignalShell>
  )
}

function S0Stage({ level }: { level: SignalDriver<S0State, S0Op> }) {
  const state = level.state
  if (state.phase === 0) return <TraceStage level={level} />
  if (state.phase === 1) return <ParamStage level={level} />
  if (state.phase === 2) return <HarmonicStage level={level} />
  return <FinalStage level={level} />
}

function TraceStage({ level }: { level: SignalDriver<S0State, S0Op> }) {
  const state = level.state
  const points = state.points.map((point) => ({ x: point.t, y: point.value }))
  const series: ScopeSeries[] = [
    { id: 'trace', kind: 'line', points, tone: 'warm' },
    { id: 'points', kind: 'dots', points, tone: 'main' },
  ]
  const phaseRad =
    state.pickedT === null ? 0 : 2 * Math.PI * state.f * state.pickedT + (state.phi * Math.PI) / 180
  const sine = Math.sin(phaseRad)

  function pick(x: number, y: number) {
    const t = Math.round(x / 0.05) * 0.05
    if (state.pickedT === null || y < -2.1) {
      level.run({ kind: 'pickTime', t: Number(t.toFixed(2)) })
      return
    }
    level.run({ kind: 'place', value: y })
  }

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">描点 · {state.points.length}/10</span>
        <h3>连续信号不是一条画好的线，是一台等你喂 t 的函数</h3>
      </div>
      <Scope
        xRange={[0, 1]}
        yRange={[-S0_VALUE_MAX, S0_VALUE_MAX]}
        series={series}
        cursorX={state.pickedT}
        xTicks={10}
        yTicks={5}
        xLabel="t / s"
        yLabel="x(t)"
        snapX={0.05}
        snapY={S0_VALUE_STEP}
        onPick={pick}
        caption={
          state.pickedT === null
            ? '先点图的下方（时间轴附近）选一个时刻；横轴网格 0.05 s。'
            : `t = ${num(state.pickedT)} s 已选定：在竖线上点出你认为的幅度；想换时刻就再点图的下方。`
        }
      />

      <div className="sig-calc">
        <div className="sig-calc-row">
          <span>t</span>
          <b>{state.pickedT === null ? '—' : `${num(state.pickedT)} s`}</b>
          <span>相位</span>
          <b>
            {state.pickedT === null
              ? '—'
              : `2π·${state.f}·${num(state.pickedT)} = ${wrapDegrees((phaseRad * 180) / Math.PI).toFixed(0)}°`}
          </b>
        </div>
        <div className="sig-calc-row">
          <span>sin</span>
          <b>{state.pickedT === null ? '—' : num(sine, 3)}</b>
          <span>A</span>
          <b>{state.a}</b>
          <span>你要放的</span>
          <b>A × sin = ?</b>
        </div>
        <p className="hint">
          相位由机器算；sin 值请自己从 0°–360° 的规律里读，再乘振幅 A。放错会告出真实值。
        </p>
      </div>

      {state.points.length > 0 ? (
        <div className="sig-chip-row">
          {state.points.map((point) => (
            <span key={`pt-${point.t}-${point.value}`} className="sig-chip">
              ({num(point.t)}, {num(point.value)})
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function ParamStage({ level }: { level: SignalDriver<S0State, S0Op> }) {
  const state = level.state
  const curve = Array.from({ length: 241 }, (_, index) => {
    const t = index / 240
    return { x: t, y: s0TrueValue(state, t) }
  })
  const points = state.points.map((point) => ({ x: point.t, y: point.value }))
  const series: ScopeSeries[] = [
    { id: 'curve', kind: 'line', points: curve, tone: 'main' },
    { id: 'old', kind: 'dots', points, tone: 'ghost' },
  ]

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">改参数 · 第 {state.paramTask + 1}/2 步</span>
        <h3>
          {state.paramTask === 0
            ? '把频率改成 4 Hz：周期减半'
            : '把相位改成 +90°：右移四分之一周期'}
        </h3>
      </div>
      <Scope
        xRange={[0, 1]}
        yRange={[-S0_VALUE_MAX, S0_VALUE_MAX]}
        series={series}
        xTicks={10}
        yTicks={5}
        xLabel="t / s"
        yLabel="x(t)"
        caption="灰点是刚才描的 10 个点。参数一改，它们就不再落在曲线上 —— 参数不是装饰，是整条波形。"
      />
      {state.paramTask === 0 ? (
        <ChoiceButtons
          label="f / Hz"
          choices={[
            { value: 1, label: '1 Hz' },
            { value: 2, label: '2 Hz' },
            { value: 4, label: '4 Hz' },
            { value: 8, label: '8 Hz' },
          ]}
          value={state.f}
          onPick={(value) => level.run({ kind: 'setFreq', value })}
        />
      ) : (
        <ChoiceButtons
          label="φ / °"
          choices={[
            { value: 0, label: '0°' },
            { value: 90, label: '+90°' },
            { value: 180, label: '180°' },
            { value: 270, label: '270°' },
          ]}
          value={state.phi}
          onPick={(value) => level.run({ kind: 'setPhase', value })}
        />
      )}
    </div>
  )
}

function HarmonicStage({ level }: { level: SignalDriver<S0State, S0Op> }) {
  const state = level.state
  const harmonics = s0HarmonicWave(state, 241)
  const series: ScopeSeries[] = [
    {
      id: 'square',
      kind: 'step',
      points: Array.from({ length: 241 }, (_, index) => {
        const t = index / 240
        return { x: t, y: Math.sin(2 * Math.PI * 2 * t) >= 0 ? 1 : -1 }
      }),
      tone: 'ghost',
    },
    {
      id: 'approx',
      kind: 'line',
      points: harmonics.map((value, index) => ({ x: index / 240, y: value })),
      tone: 'main',
    },
  ]

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">谐波叠加 · {state.harmonics.length}/4</span>
        <h3>方波是一串越来越小的奇次谐波，不是一块云</h3>
      </div>
      <Scope
        xRange={[0, 1]}
        yRange={[-1.4, 1.6]}
        series={series}
        xTicks={10}
        yTicks={4}
        xLabel="t / s"
        yLabel="x(t)"
        caption="虚线是理想方波；实线是当前近似。每加一项，边缘就更陡一点，但永远差一点。"
      />
      <div className="sig-choice">
        <span className="sig-choice-label">加入谐波</span>
        <div className="sig-choice-row">
          {[2, 3, 5, 7, 9].map((k) => (
            <button
              key={`harm-${k}`}
              type="button"
              className={state.harmonics.includes(k) ? 'btn is-active' : 'btn'}
              onClick={() => level.run({ kind: 'harmonic', k })}
              disabled={state.harmonics.includes(k)}
            >
              {k} 次{k % 2 === 0 ? '（偶）' : ''}
            </button>
          ))}
        </div>
      </div>
      <div className="sig-chip-row">
        <span className="sig-chip">基频 4/π ≈ 1.273</span>
        {state.harmonics.map((k) => (
          <span key={`amp-${k}`} className="sig-chip">
            {k} 次 ≈ {num(4 / (Math.PI * k), 3)}
          </span>
        ))}
      </div>
    </div>
  )
}

function FinalStage({ level }: { level: SignalDriver<S0State, S0Op> }) {
  const state = level.state
  const harmonics = s0HarmonicWave(state, 241)
  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">收尾</span>
        <h3>你已经把连续信号表示成 10 个点和 4 个谐波</h3>
      </div>
      <Scope
        xRange={[0, 1]}
        yRange={[-1.4, 1.6]}
        series={[
          {
            id: 'approx',
            kind: 'line',
            points: harmonics.map((value, index) => ({ x: index / 240, y: value })),
            tone: 'main',
          },
          {
            id: 'points',
            kind: 'dots',
            points: state.points.map((point) => ({ x: point.t, y: point.value })),
            tone: 'warm',
          },
        ]}
        xTicks={10}
        yTicks={4}
        xLabel="t / s"
        yLabel="x(t)"
      />
      <p className="hint">
        上面两种表示都不是原信号：点表示是"抽样"，谐波表示是"截断"。可逆性判断在下面 ——
        先想清楚你保留了哪一层、放弃了哪一层。
      </p>
    </div>
  )
}

function ChoiceButtons({
  label,
  choices,
  value,
  onPick,
}: {
  readonly label: string
  readonly choices: readonly { value: number; label: string }[]
  readonly value: number
  readonly onPick: (value: number) => void
}) {
  return (
    <div className="sig-choice">
      <span className="sig-choice-label">{label}</span>
      <div className="sig-choice-row">
        {choices.map((choice) => (
          <button
            key={`${label}-${choice.value}`}
            type="button"
            className={value === choice.value ? 'btn is-active' : 'btn'}
            onClick={() => onPick(choice.value)}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function S0Aside({ level }: { level: SignalDriver<S0State, S0Op> }) {
  const state = level.state
  return (
    <div className="side-block">
      <h3>函数求值器</h3>
      <p>x(t) = A·sin(2πft + φ)</p>
      <p>
        当前 A = <code>{state.a}</code>，f = <code>{state.f} Hz</code>，φ ={' '}
        <code>{state.phi}°</code>
      </p>
      <p>
        周期 T = 1/f = <code>{num(1 / state.f, 3)} s</code>；一个周期里你能放下{' '}
        <code>{num(1 / state.f / 0.05, 1)}</code> 个 0.05 s 的点。
      </p>
      <p className="hint">改变 f 改的是"多快重复"，改变 φ 改的是"从哪儿开始"。</p>
    </div>
  )
}
