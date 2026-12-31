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
  s1Candidates,
  s1Residual,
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
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => level.run({ kind: 'tick' })}
              disabled={state.samples.length >= S1_SAMPLES}
            >
              闭合开关（第 {Math.min(state.samples.length + 1, S1_SAMPLES)}/{S1_SAMPLES} 次）
            </button>
            <span className="badge">
              Nyquist = {nyquist(state.fs)} Hz · 13 Hz{' '}
              {state.fs < 2 * 13 ? '在 Nyquist 之上' : '可被直接采到'}
            </span>
          </div>
          <p className="hint">
            改变采样率会清空已抓的点。先用 10 Hz 抓 10 个点，看看 13 Hz 会变成什么。
          </p>
        </>
      ) : null}

      {state.phase === 1 ? (
        <>
          <div className="sig-candidates">
            {s1Candidates(state).map((freq) => {
              const residual = s1Residual(state, freq)
              return (
                <button
                  key={`cand-${freq}`}
                  type="button"
                  className={state.guess === freq ? 'sig-candidate is-picked' : 'sig-candidate'}
                  onClick={() => level.run({ kind: 'guess', freq })}
                  disabled={state.guess !== null}
                >
                  <b>{freq} Hz</b>
                  <span>拟合残差 {Number.isNaN(residual) ? '—' : residual.toFixed(3)}</span>
                </button>
              )
            })}
          </div>
          {state.guess !== null ? (
            <>
              <p className="hint">
                你测到的是 {state.guess} Hz。现在做分离实验：拿「单音 {apparent} Hz」和「
                {state.f1} Hz + {state.f2} Hz 双音」两套模型分别拟合这 10
                个点，看残差能不能把它们区分开。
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
                    跑分离实验
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="hint">残差最小的那个频率就是这些点"看起来"的频率。点它。</p>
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
              ...S1_CUTOFFS.map((cutoff) => ({
                value: cutoff,
                label: `${cutoff} Hz`,
                hint:
                  cutoff > nyquist(state.fs)
                    ? '在 Nyquist 之上，等于没滤'
                    : '在有用信号与 Nyquist 之间',
              })),
              { value: null, label: '关', hint: '不滤波' },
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
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => level.run({ kind: 'tick' })}
              disabled={state.samples.length >= S1_SAMPLES}
            >
              闭合开关（第 {Math.min(state.samples.length + 1, S1_SAMPLES)}/{S1_SAMPLES} 次）
            </button>
            <span className="badge">
              滤波后 · fs = {state.fs} Hz · 截止 {state.cutoff} Hz
            </span>
          </div>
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
        <code>{num(1 / state.fs, 4)} s</code>
      </p>
      <p>
        表观频率：<code>{s1Apparent(state)} Hz</code>
      </p>
      <p className="hint">
        13 Hz 采样后落在 |13 − round(13/fs)·fs|。当它和 3 Hz 相等时，采样点上就分不开了。
      </p>
    </div>
  )
}
