import { useState } from 'react'
import { num } from '../../chapters/signal/common'
import {
  describeS4,
  S4_FIR_OUTPUTS,
  S4_IIR_OUTPUTS,
  S4_META,
  type S4Op,
  type S4State,
  type S4TapId,
  s4CurrentOutputs,
  s4Filter,
  s4Product,
  s4RequiredTaps,
  s4XHistory,
  s4YHistory,
} from '../../chapters/signal/s4-filter'
import { frequencyResponse, responseCurve } from '../../domains/dsp'
import { Scope, type ScopeSeries } from './Scope'
import { SignalShell } from './SignalShell'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'
import { ChoiceButtons, ComplexPlane, DelayLine, Stepper } from './widgets'

export function S4Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s4Filter, 'signal-s4', describeS4)
  return (
    <SignalShell meta={S4_META} level={level} onExit={onExit} aside={<S4Aside level={level} />}>
      <S4Stage level={level} />
    </SignalShell>
  )
}

function S4Stage({ level }: { level: SignalDriver<S4State, S4Op> }) {
  const state = level.state
  const [sum, setSum] = useState(0)
  const maxOutput = Math.max(...state.firOutputs, ...state.iirOutputs, 1)

  if (state.phase === 2) return <TuneStage level={level} />
  if (state.phase === 3) return <S4Final state={state} />

  const outputs = s4CurrentOutputs(state)
  const series: ScopeSeries[] = [
    {
      id: 'input',
      kind: 'stem',
      points: state.input.map((value, index) => ({ x: index, y: value })),
      tone: 'dim',
    },
    {
      id: 'output',
      kind: 'stem',
      points: outputs.map((value, index) => ({ x: index, y: value })),
      tone: 'main',
    },
  ]
  const taps = s4RequiredTaps(state)
  const xHistory = s4XHistory(state)
  const yHistory = s4YHistory(state)
  const cells = taps.map((id) => {
    const isFeedback = id === 'y1'
    const tapIndex = id === 'x0' ? 0 : id === 'x1' ? 1 : id === 'x2' ? 2 : 0
    const value = isFeedback ? (yHistory[0] as number) : (xHistory[tapIndex] as number)
    const coefficient = isFeedback ? state.fb : (state.b[tapIndex] as number)
    const label = isFeedback ? 'y[n−1]' : tapIndex === 0 ? 'x[n]' : `x[n−${tapIndex}]`
    return {
      id: `cell-${id}`,
      label,
      value,
      coefficient,
      product: s4Product(state, id) ?? 0,
      tapped: state.tapped.includes(id),
    }
  })

  function commit() {
    if (level.run({ kind: 'commit', value: sum })) setSum(0)
  }

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          {state.phase === 0 ? 'FIR' : 'IIR'} · 第 {state.n + 1}/
          {state.phase === 0 ? S4_FIR_OUTPUTS : S4_IIR_OUTPUTS} 个输出
        </span>
        <h3>
          {state.phase === 0
            ? 'FIR：一条输入延迟线，没有反馈'
            : state.feedbackSource === null
              ? 'IIR：先决定反馈用哪个输出'
              : 'IIR：输入和输出两条延迟线一起维护'}
        </h3>
      </div>

      <div className="sig-chip-row">
        <span className="sig-chip">b = [{state.b.join(', ')}]</span>
        {state.phase === 1 ? <span className="sig-chip">反馈 = {state.fb}</span> : null}
        <span className="sig-chip">
          {state.phase === 0 ? 'y[n] = b0·x[n] + b1·x[n−1] + b2·x[n−2]' : 'y[n] = x[n] + 2·y[n−1]'}
        </span>
      </div>

      <Scope
        xRange={[0, Math.max(state.input.length - 1, 1)]}
        yRange={[0, maxOutput + 1]}
        series={series}
        xTicks={state.input.length - 1}
        yTicks={4}
        xLabel="n"
        yLabel="值"
        caption="灰竖条是输入序列，青色竖条是已经跑出来的输出。"
      />

      {state.phase === 1 && state.feedbackSource === null ? (
        <ChoiceButtons
          label="反馈来源"
          choices={[
            { value: 'prev', label: 'y[n−1]（上一周期）', hint: '因果系统唯一允许的选择' },
            { value: 'current', label: 'y[n]（本周期）', hint: '本周期还没算出来' },
          ]}
          value={state.feedbackSource}
          onPick={(source) =>
            level.run({ kind: 'setFeedbackSource', source: source as 'prev' | 'current' })
          }
        />
      ) : (
        <>
          <DelayLine
            cells={cells}
            onTap={(id) => level.run({ kind: 'tap', id: id.replace('cell-', '') as S4TapId })}
            sum={null}
            caption="点每个抽头做一次乘加；y[n] 由你把乘积加起来写进去。"
          />
          <div className="sig-write">
            <Stepper
              label={`y[${state.n}] 你算出的和`}
              value={sum}
              onChange={setSum}
              min={-40}
              max={64}
            />
            <button type="button" className="btn btn-primary" onClick={commit}>
              写入输出
            </button>
            <span className="badge">已有输出 [{outputs.join(', ')}]</span>
          </div>
        </>
      )}

      {state.phase === 1 ? (
        <div className="sig-chip-row">
          <span className="badge badge-warn">极点 z = {state.fb}，在单位圆外 → 冲激响应发散</span>
        </div>
      ) : null}
    </div>
  )
}

function S4Final({ state }: { state: S4State }) {
  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">两种状态机都跑完了</span>
        <h3>滤波器就是一台带延迟线状态的状态机</h3>
      </div>
      <table className="sig-table">
        <thead>
          <tr>
            <th>结构</th>
            <th>方程</th>
            <th>状态</th>
            <th>输出</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>FIR</td>
            <td>y[n] = x[n] + 2x[n−1] + x[n−2]</td>
            <td>输入历史 ×3</td>
            <td>[{state.firOutputs.join(', ')}]</td>
          </tr>
          <tr>
            <td>IIR</td>
            <td>y[n] = x[n] + 2y[n−1]</td>
            <td>输入历史 + 输出历史</td>
            <td>[{state.iirOutputs.join(', ')}]</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        FIR 在 3 个样本后归零；IIR 的极点在 z = 2，冲激响应 1, 2, 4, 8, 16 一路发散。 最后 b = [1,
        2, 1]，在 Nyquist 处增益 1 − 2 + 1 = 0 —— 那个频率被永久滤掉。
      </p>
    </div>
  )
}

function TuneStage({ level }: { level: SignalDriver<S4State, S4Op> }) {
  const state = level.state
  const b1 = state.b[1] ?? 0
  const dc = frequencyResponse(state.b, [], 0).magnitude
  const mid = frequencyResponse(state.b, [], Math.PI / 2).magnitude
  const ok = Math.abs(mid * 2 - dc) <= 1e-9
  const curve = responseCurve(state.b, [], 129)
  const maxMag = Math.max(dc, ...curve.map((point) => point.magnitude), 1)
  const series: ScopeSeries[] = [
    {
      id: 'response',
      kind: 'line',
      points: curve.map((point) => ({ x: point.omega / Math.PI, y: point.magnitude })),
      tone: 'main',
    },
  ]

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">调系数 · b = [1, {b1}, 1]</span>
        <h3>系数决定频率选择性：让 fs/4 的增益正好是 DC 的一半</h3>
      </div>
      <Scope
        xRange={[0, 1]}
        yRange={[0, maxMag * 1.1]}
        series={series}
        markers={[
          { x: 0, y: dc, label: 'DC', tone: 'warm' },
          { x: 0.5, y: mid, label: 'fs/4', tone: ok ? 'ok' : 'warm' },
        ]}
        xTicks={4}
        yTicks={4}
        xLabel="ω / π"
        yLabel="|H|"
        caption="横轴是 0 到 π（对应 0 到 fs/2）；纵轴是幅度增益。"
      />
      <div className="sig-chip-row">
        <span className="sig-chip">DC 增益 {num(dc, 3)}</span>
        <span className="sig-chip">fs/4 增益 {num(mid, 3)}</span>
        <span className={ok ? 'badge badge-ok' : 'badge badge-warn'}>
          {ok ? '✓ 正好是一半' : '目标：fs/4 = DC / 2'}
        </span>
      </div>
      <ChoiceButtons
        label="b1"
        choices={[0, 1, 2, 3, 4].map((value) => ({ value, label: `b1 = ${value}` }))}
        value={b1}
        onPick={(value) => level.run({ kind: 'setB1', value })}
      />
      <p className="hint">
        b = [1, b1, 1] 的频响是 |b1 + 2cos ω|。在 ω = π/2 处只剩 b1，在 DC 处是 b1 + 2；
        要让前者是后者的一半，解 2·b1 = b1 + 2。
      </p>
    </div>
  )
}

function S4Aside({ level }: { level: SignalDriver<S4State, S4Op> }) {
  const state = level.state
  const isIir = state.phase === 1
  return (
    <>
      <div className="side-block">
        <h3>状态机</h3>
        <p>
          {isIir ? (
            <>
              y[n] = x[n] + <code>{state.fb}</code>·y[n−1]
            </>
          ) : (
            <>
              y[n] = <code>{state.b[0]}</code>·x[n] + <code>{state.b[1]}</code>·x[n−1] +{' '}
              <code>{state.b[2]}</code>·x[n−2]
            </>
          )}
        </p>
        <p>
          {isIir
            ? 'IIR 的状态 = 输入历史 + 输出历史。反馈把过去的输出接回输入。'
            : 'FIR 的状态 = 输入历史。没有反馈，冲激响应在 3 个样本内结束。'}
        </p>
        <p className="hint">
          极点 z = {isIir ? state.fb : '无（FIR 只有零点）'}；单位圆是稳定性的分界线。
        </p>
      </div>
      <ComplexPlane
        points={
          isIir
            ? [{ re: state.fb, im: 0, label: `极点 z=${state.fb}` }]
            : [{ re: -1, im: 0, label: '零点 z=−1' }]
        }
        range={4}
        height={220}
        caption={isIir ? '极点跑出单位圆 → 输出发散' : 'FIR 的零点落在单位圆上：Nyquist 被完全滤掉'}
      />
      <div className="side-block">
        <h3>输出</h3>
        <p>FIR：[{state.firOutputs.join(', ')}]</p>
        <p>IIR：[{state.iirOutputs.join(', ')}]</p>
      </div>
    </>
  )
}
