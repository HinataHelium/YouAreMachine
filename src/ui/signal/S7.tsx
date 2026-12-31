import { num } from '../../chapters/signal/common'
import {
  describeS7,
  S7_DEPTHS,
  S7_FS,
  S7_MESSAGE,
  S7_META,
  S7_SAMPLES,
  type S7Detector,
  type S7Op,
  type S7State,
  s7Envelope,
  s7Modulation,
  s7Recovered,
  s7Spectrum,
  s7Wave,
} from '../../chapters/signal/s7-modulation'
import { Scope, type ScopeSeries } from './Scope'
import { SignalShell } from './SignalShell'
import { Spectrum } from './Spectrum'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'
import { ChoiceButtons } from './widgets'

export function S7Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s7Modulation, 'signal-s7', describeS7)
  return (
    <SignalShell meta={S7_META} level={level} onExit={onExit} aside={<S7Aside level={level} />}>
      <S7Stage level={level} />
    </SignalShell>
  )
}

function S7Stage({ level }: { level: SignalDriver<S7State, S7Op> }) {
  const state = level.state
  const wave = s7Wave(state)
  const envelope = s7Envelope(state)
  const recovered = state.detector === null ? null : s7Recovered(state)
  const overmodulated = state.kind === 'am' && state.depth > 1
  const series: ScopeSeries[] = [
    { id: 'wave', kind: 'line', points: toPoints(wave), tone: 'main' },
    { id: 'envelope', kind: 'line', points: toPoints(envelope), tone: 'ghost' },
  ]
  if (recovered) {
    series.push({ id: 'recovered', kind: 'line', points: toPoints(recovered), tone: 'ok' })
  }

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          {state.kind.toUpperCase()} · 载波 {state.carrier} Hz · 消息 {S7_MESSAGE} Hz
        </span>
        <h3>
          {state.phase === 0
            ? '把消息搬到载波上：先定载波，再定调制度'
            : state.phase === 1
              ? 'AM 的包络就是消息：接一个包络检波器'
              : state.phase === 2
                ? 'FM 把消息写进瞬时频率，包络恒定'
                : '解调重建消息：和原消息逐点比'}
        </h3>
      </div>

      <Scope
        xRange={[0, S7_SAMPLES / S7_FS]}
        yRange={state.kind === 'am' ? [-2, 2] : [-1.3, 1.3]}
        series={series}
        xTicks={8}
        yTicks={4}
        xLabel="t / s"
        yLabel="幅度"
        caption="青色 = 调制后的波形；灰色 = 包络；绿色 = 检波/鉴频后的消息。"
      />

      <Spectrum
        magnitudes={s7Spectrum(state).slice(0, 65)}
        binHz={S7_FS / S7_SAMPLES}
        highlight={state.carrier}
        caption="频谱：中间是载波，两侧是边带。AM 的两个边带离载波正好 ±2 Hz。"
      />

      {state.phase === 0 ? (
        <>
          <ChoiceButtons
            label="载波 / Hz"
            choices={[10, 20, 40].map((value) => ({ value, label: `${value} Hz` }))}
            value={state.carrier}
            onPick={(value) => level.run({ kind: 'setCarrier', value })}
          />
          <ChoiceButtons
            label="调制度 m"
            choices={S7_DEPTHS.map((value) => ({ value, label: String(value) }))}
            value={state.depth}
            onPick={(value) => level.run({ kind: 'setDepth', value })}
          />
          {overmodulated ? (
            <p className="hint sig-warn">
              m = {state.depth} &gt; 1：包络过零，包络检波会把相位翻转误当成幅度 —— 这就是过调制。
            </p>
          ) : (
            <p className="hint">目标：载波 20 Hz、m = 1。m = 1 时边带幅度是载波的一半。</p>
          )}
        </>
      ) : null}

      {state.phase === 1 ? (
        <>
          <ChoiceButtons<S7Detector>
            label="检波器"
            choices={[
              { value: 'envelope', label: '包络检波', hint: '一个二极管加一个电容' },
              { value: 'coherent', label: '相干解调', hint: '需要同频同相的本地载波' },
              { value: 'none', label: '不接', hint: '消息还在载波上' },
            ]}
            value={state.detector}
            onPick={(value) => level.run({ kind: 'setDetector', value })}
          />
          <p className="hint">
            AM 故意留了一个强载波，就是为了让包络检波能用。相干解调也能解，但需要本地参考载波。
          </p>
        </>
      ) : null}

      {state.phase === 2 ? (
        state.kind === 'am' ? (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => level.run({ kind: 'setKind', value: 'fm' })}
            >
              切到 FM
            </button>
            <span className="badge">同样的载波，换一种把消息写进去的方式</span>
          </div>
        ) : (
          <>
            <ChoiceButtons
              label="调制指数 β"
              choices={[1, 2, 4].map((value) => ({ value, label: `β = ${value}` }))}
              value={state.beta}
              onPick={(value) => level.run({ kind: 'setBeta', value })}
            />
            <ChoiceButtons<S7Detector>
              label="检波器"
              choices={[
                { value: 'envelope', label: '包络检波' },
                { value: 'coherent', label: '相干解调' },
                { value: 'discriminator', label: '鉴频器' },
              ]}
              value={state.detector}
              onPick={(value) => level.run({ kind: 'setDetector', value })}
            />
            <p className="hint">
              FM 的包络是常数。β = 2 时卡森带宽 2(β+1)·fm = {num(2 * 3 * S7_MESSAGE)} Hz。
            </p>
          </>
        )
      ) : null}

      {state.phase === 3 ? (
        <table className="sig-table">
          <thead>
            <tr>
              <th>方式</th>
              <th>消息写在哪</th>
              <th>带宽</th>
              <th>检波器</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>AM</td>
              <td>幅度 / 包络</td>
              <td>2·fm = {2 * S7_MESSAGE} Hz</td>
              <td>包络检波</td>
            </tr>
            <tr>
              <td>FM</td>
              <td>瞬时频率</td>
              <td>卡森 ≈ {2 * (state.beta + 1) * S7_MESSAGE} Hz</td>
              <td>鉴频器</td>
            </tr>
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

function S7Aside({ level }: { level: SignalDriver<S7State, S7Op> }) {
  const state = level.state
  const bandwidth = state.kind === 'am' ? 2 * S7_MESSAGE : 2 * (state.beta + 1) * S7_MESSAGE
  return (
    <div className="side-block">
      <h3>混频器</h3>
      <p>
        AM：<code>(1 + m·sin(2πfm t))·sin(2πfc t)</code>
      </p>
      <p>
        FM：<code>sin(2πfc t + β·sin(2πfm t))</code>
      </p>
      <p>
        载波 <code>{state.carrier} Hz</code>，消息 <code>{S7_MESSAGE} Hz</code>，当前占用带宽约{' '}
        <code>{bandwidth} Hz</code>。
      </p>
      <p className="hint">
        AM 用包络，带宽窄；FM 用频率，包络恒定、抗幅度噪声，但卡森带宽更宽。这是"用带宽换信噪比"。
      </p>
    </div>
  )
}

function toPoints(values: readonly number[]): { x: number; y: number }[] {
  return values.map((value, index) => ({ x: index / S7_FS, y: value }))
}
