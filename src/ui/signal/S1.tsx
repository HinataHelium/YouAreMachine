import { useState } from 'react'
import { num } from '../../chapters/signal/common'
import {
  describeS1,
  S1_CUTOFFS,
  S1_META,
  S1_RATES,
  S1_SAMPLES,
  type S1Op,
  type S1State,
  s1Apparent,
  s1Sampling,
  s1SignalAt,
} from '../../chapters/signal/s1-sampling'
import { fitAtFrequency, nyquist } from '../../domains/dsp'
import { Callout } from '../shared'
import { Scope, type ScopeSeries } from './Scope'
import { SignalShell } from './SignalShell'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'
import { ChoiceButtons } from './widgets'

/** 18° 步长的正弦表：这一关所有 f·t 换算成角度后都落在这些格子上 */
const SIN_18 = Array.from({ length: 20 }, (_, k) => ({
  deg: k * 18,
  sin: Math.sin((k * Math.PI) / 10),
}))

function NumberInput({
  label,
  placeholder,
  button,
  onSubmit,
  disabled,
}: {
  readonly label: string
  readonly placeholder: string
  readonly button: string
  readonly onSubmit: (value: number) => void
  readonly disabled?: boolean
}) {
  const [text, setText] = useState('')
  const parsed = Number.parseFloat(text)
  const ready = Number.isFinite(parsed)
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
        <span>{label}</span>
        <input
          className="hex-input hex-input-wide"
          value={text}
          placeholder={placeholder}
          spellCheck={false}
          inputMode="decimal"
          disabled={disabled}
          onChange={(event) => setText(event.target.value.replace(/[^0-9.+-]/g, ''))}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!ready || disabled}>
        {button}
      </button>
    </form>
  )
}

function SinTable18() {
  return (
    <details className="sig-sin-table">
      <summary>18° 正弦表（自己查：角度 → sin）</summary>
      <div className="sig-sin-grid">
        {SIN_18.map((row) => (
          <span key={row.deg}>
            {row.deg}° → {row.sin.toFixed(3)}
          </span>
        ))}
      </div>
    </details>
  )
}

export function S1Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s1Sampling, 'signal-s1', describeS1)
  return (
    <SignalShell meta={S1_META} level={level} onExit={onExit} aside={<S1Aside level={level} />}>
      <S1Stage level={level} />
    </SignalShell>
  )
}

function S1Stage({ level }: { level: SignalDriver<S1State, S1Op> }) {
  const state = level.state
  const apparent = s1Apparent(state)
  const trueCurve = Array.from({ length: 241 }, (_, index) => {
    const t = index / 240
    return { x: t, y: s1SignalAt(state, t) }
  })
  const series: ScopeSeries[] = [
    { id: 'true', kind: 'line', points: trueCurve, tone: state.cutoff === null ? 'main' : 'ok' },
  ]
  if (state.beforeSamples.length > 0) {
    series.push({
      id: 'before',
      kind: 'dots',
      points: state.beforeSamples.map((sample) => ({ x: sample.t, y: sample.value })),
      tone: 'ghost',
    })
  }
  series.push({
    id: 'samples',
    kind: 'stem',
    points: state.samples.map((sample) => ({ x: sample.t, y: sample.value })),
    tone: 'warm',
  })

  if (state.phase === 1 && state.guess !== null && state.samples.length >= 3) {
    const fit = fitAtFrequency(
      state.samples.map((sample) => sample.value),
      state.fs,
      apparent,
    )
    series.push({
      id: 'fit',
      kind: 'line',
      points: Array.from({ length: 241 }, (_, index) => {
        const t = index / 240
        const value =
          fit.re * Math.cos(2 * Math.PI * apparent * t) +
          fit.im * Math.sin(2 * Math.PI * apparent * t)
        return { x: t, y: value }
      }),
      tone: 'ok',
    })
  }

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          采样开关 · {state.samples.length}/{S1_SAMPLES} 点 · fs = {state.fs} Hz
        </span>
        <h3>
          {state.phase === 0
            ? '你是一个开关：每 1/fs 秒闭合一次，只抓一个瞬时值'
            : state.phase === 1
              ? '从这些点里测频率：它到底是多少 Hz？'
              : state.phase === 2
                ? '在采样之前，把 Nyquist 之上的东西挡掉'
                : '用滤波后的采样点再走一遍'}
        </h3>
      </div>

      <Scope
        xRange={[0, 1]}
        yRange={[-1.15, 1.15]}
        series={series}
        cursorX={state.phase === 0 || state.phase === 3 ? state.samples.length / state.fs : null}
        xTicks={10}
        yTicks={4}
        xLabel="t / s"
        yLabel="x(t)"
        caption={
          state.cutoff === null
            ? `实线 = 3 Hz 有用信号 + 13 Hz 干扰。竖条 = 你在 n/fs 时刻抓到的值。`
            : `实线 = 滤波后的信号；灰点 = 滤波前的采样点。对比一下 13 Hz 是怎么被挡在采样之前的。`
        }
      />

      {state.phase === 0 ? (
        <>
          <ChoiceButtons
            label="采样率"
            choices={S1_RATES.map((rate) => ({
              value: rate,
              label: `${rate} Hz`,
              hint: `Nyquist = ${rate / 2} Hz`,
            }))}
            value={state.fs}
            onPick={(fs) => level.run({ kind: 'setRate', fs })}
          />
          <NumberInput
            label={`第 ${Math.min(state.samples.length + 1, S1_SAMPLES)} 拍的瞬时值 x(t)`}
            placeholder="0.000"
            button="开关闭合，记录"
            onSubmit={(value) => level.run({ kind: 'tick', value })}
            disabled={state.samples.length >= S1_SAMPLES}
          />
          <SinTable18 />
          <p className="hint">
            每个点都自己算：角度 = 360°·f·t（13 Hz 再加相位 φ，见侧栏），查表得 sin，乘 0.6 / 0.4
            后相加。机器只按 0.02 容差核对。 改变采样率会清空已抓的点。
          </p>
        </>
      ) : null}

      {state.phase === 1 ? (
        <>
          {state.guess === null ? (
            <>
              <NumberInput
                label="表观频率（Hz）：数竖条隔几个采样点重复一次，T 的倒数是？"
                placeholder="0.0"
                button="提交频率"
                onSubmit={(value) => level.run({ kind: 'guess', freq: value })}
              />
              <p className="hint">
                不看别人算的残差：只看这些竖条多久重复一次，自己把周期换算成频率。
              </p>
            </>
          ) : (
            <>
              <p className="hint">
                你测到的是 {state.guess} Hz。分离实验要做两套最小二乘拟合（单音 {apparent} Hz 与{' '}
                {state.f1} Hz + {state.f2} Hz 双音），机器规模 —— 点下去记 1 次代做，残差会摊出来。
              </p>
              {state.demixProbe ? (
                <Callout tone="ok" title="分离实验">
                  <dl className="sig-probe">
                    <div>
                      <dt>送出</dt>
                      <dd>{state.demixProbe.sent}</dd>
                    </div>
                    <div>
                      <dt>拟合</dt>
                      <dd>{state.demixProbe.back}</dd>
                    </div>
                    <div>
                      <dt>残差</dt>
                      <dd>{state.demixProbe.residual}</dd>
                    </div>
                  </dl>
                  <p>
                    两套模型给出同一批点、残差都在数值噪声量级：这批采样点没有区分它们的能力。
                    不是算错了，是 {state.f2} Hz 折回来正好落在 {apparent} Hz 上，信息真的丢了。
                  </p>
                </Callout>
              ) : (
                <div className="op-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => level.run({ kind: 'demix' })}
                  >
                    授权机器代做分离实验（记 1 次代做）
                  </button>
                </div>
              )}
            </>
          )}
        </>
      ) : null}

      {state.phase === 2 ? (
        <>
          {state.fs < 2 * 3 ? (
            <div className="op-row">
              <span className="badge badge-warn">
                当前 {state.fs} Hz 的 Nyquist 只有 {nyquist(state.fs)} Hz，先把时钟提回 10 Hz
              </span>
              <ChoiceButtons
                label="采样率"
                choices={S1_RATES.map((rate) => ({ value: rate, label: `${rate} Hz` }))}
                value={state.fs}
                onPick={(fs) => level.run({ kind: 'setRate', fs })}
              />
            </div>
          ) : null}
          <ChoiceButtons
            label="抗混叠截止频率"
            choices={[
              ...S1_CUTOFFS.map((cutoff) => ({ value: cutoff, label: `${cutoff} Hz` })),
              { value: null, label: '关' },
            ]}
            value={state.cutoff}
            onPick={(cutoff) => level.run({ kind: 'filter', cutoff })}
          />
          <p className="hint">
            滤波器的截止频率必须同时满足两个条件：高于 3 Hz 的有用信号，低于 Nyquist 频率（
            {nyquist(state.fs)} Hz）。
          </p>
        </>
      ) : null}

      {state.phase === 3 ? (
        <>
          <NumberInput
            label={`复采第 ${Math.min(state.samples.length + 1, S1_SAMPLES)} 拍的瞬时值 x(t)`}
            placeholder="0.000"
            button="开关闭合，记录"
            onSubmit={(value) => level.run({ kind: 'tick', value })}
            disabled={state.samples.length >= S1_SAMPLES}
          />
          <SinTable18 />
          <p className="hint">
            滤波后只剩 3 Hz 一个正弦：角度 = 360°·3·t，查表得 sin，乘 0.6。
            <span className="badge">
              滤波后 · fs = {state.fs} Hz · 截止 {state.cutoff} Hz
            </span>
          </p>
          {state.beforeSamples.length > 0 ? (
            <p className="hint">
              灰点是滤波前的采样点：它们被 13 Hz 改过幅度和相位。现在的竖条只落在 3 Hz
              的干净正弦上。
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

function S1Aside({ level }: { level: SignalDriver<S1State, S1Op> }) {
  const state = level.state
  return (
    <div className="side-block">
      <h3>采样时钟</h3>
      <p>
        信号：<code>0.6·sin(2π·3t) + 0.4·sin(2π·13t + φ)</code>
      </p>
      <p>
        fs = <code>{state.fs} Hz</code>，Nyquist = <code>{nyquist(state.fs)} Hz</code>，T_s ={' '}
        <code>{num(1 / state.fs, 4)} s</code>；相位 φ ={' '}
        <code>{num((state.phase2 * 180) / Math.PI, 0)}°</code>（36° 的整数倍）
      </p>
      <p className="hint">
        采样点只落在 t = n / fs 上。13 Hz 在采样之后会不会冒充成别的频率，由"它减掉整数倍 fs
        还剩多少"决定。
      </p>
    </div>
  )
}
