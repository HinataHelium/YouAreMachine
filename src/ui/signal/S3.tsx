import { useState } from 'react'
import {
  describeS3,
  S3_META,
  type S3Op,
  type S3State,
  s3Convolution,
  s3Kernel,
  s3OutputCount,
  s3Taps,
} from '../../chapters/signal/s3-convolution'
import { Scope, type ScopeSeries } from './Scope'
import { SignalShell } from './SignalShell'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'
import { DelayLine, NumberListField, Stepper } from './widgets'

export function S3Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s3Convolution, 'signal-s3', describeS3)
  return (
    <SignalShell meta={S3_META} level={level} onExit={onExit} aside={<S3Aside level={level} />}>
      <S3Stage level={level} />
    </SignalShell>
  )
}

function S3Stage({ level }: { level: SignalDriver<S3State, S3Op> }) {
  const state = level.state
  const [sum, setSum] = useState(0)
  const taps = s3Taps(state)
  const kernel = s3Kernel(state)
  const currentOutputs = state.mode === 'conv' ? state.convOutputs : state.corrOutputs
  const total = s3OutputCount(state)

  const xPoints = state.x.map((value, index) => ({ x: index, y: value }))
  const windowPoints = taps
    .filter((tap) => tap.xIndex >= 0 && tap.xIndex < state.x.length)
    .map((tap) => ({ x: tap.xIndex, y: tap.xValue }))
  const series: ScopeSeries[] = [
    { id: 'x', kind: 'stem', points: xPoints, tone: 'dim' },
    { id: 'window', kind: 'dots', points: windowPoints, tone: 'warm' },
  ]

  function commit() {
    if (level.run({ kind: 'commit', value: sum })) setSum(0)
  }

  if (state.phase === 1) {
    return (
      <div className="task-card">
        <div className="task-head">
          <span className="task-index">卷积完成</span>
          <h3>同一组数，h 不翻转，再做一遍</h3>
        </div>
        <div className="sig-chip-row">
          <span className="sig-chip">x = [{state.x.join(', ')}]</span>
          <span className="sig-chip">h = [{state.h.join(', ')}]</span>
          <span className="sig-chip sig-chip-ok">y = [{state.convOutputs.join(', ')}]</span>
        </div>
        <p className="hint">
          卷积把 h 翻转后滑过 x；相关不翻转。同一组 x、h，结果会不一样 ——
          这就是"系统响应"和"相似度"的区别。
        </p>
        <div className="op-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => level.run({ kind: 'switchMode', mode: 'corr' })}
          >
            切到相关模式
          </button>
        </div>
      </div>
    )
  }

  if (state.phase === 3) {
    return (
      <div className="task-card">
        <div className="task-head">
          <span className="task-index">两种滑动都走完了</span>
          <h3>卷积是系统响应，相关是相似度</h3>
        </div>
        <table className="sig-table">
          <thead>
            <tr>
              <th>运算</th>
              <th>h 是否翻转</th>
              <th>输出</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>卷积</td>
              <td>翻转</td>
              <td>[{state.convOutputs.join(', ')}]</td>
            </tr>
            <tr>
              <td>相关</td>
              <td>不翻转</td>
              <td>[{state.corrOutputs.join(', ')}]</td>
            </tr>
          </tbody>
        </table>
        <p className="hint">
          延迟线是同一台机器；翻转与否决定了你算的是"系统把过去的影响搬到现在"，还是"两个信号有多像"。
        </p>
      </div>
    )
  }

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          {state.mode === 'conv' ? '卷积' : '相关'} · 第 {state.n + 1}/{total} 个输出
        </span>
        <h3>
          {state.mode === 'conv'
            ? state.flipped
              ? '窗口里的每个数乘上翻转后的 h，再把乘积累加起来'
              : '第一步：把 h 翻转'
            : '相关不翻转 h；窗口直接滑过 x'}
        </h3>
      </div>

      <div className="sig-chip-row">
        <span className="sig-chip">x = [{state.x.join(', ')}]</span>
        <span className="sig-chip">h = [{state.h.join(', ')}]</span>
        <span className={state.flipped ? 'sig-chip sig-chip-ok' : 'sig-chip'}>
          h_eff = [{kernel.join(', ')}] {state.flipped ? '（已翻转）' : '（未翻转）'}
        </span>
      </div>

      <Scope
        xRange={[0, Math.max(1, state.x.length - 1)]}
        yRange={[0, Math.max(...state.x, 1) + 1]}
        series={series}
        xTicks={state.x.length - 1}
        yTicks={3}
        xLabel="n"
        yLabel="x[n]"
        caption="灰竖条是整个 x；橙色点是当前窗口覆盖到的位置。"
      />

      {state.mode === 'conv' && !state.flipped ? (
        <div className="op-row">
          <NumberListField
            label={`翻转 h = [${state.h.join(', ')}]（倒过来写，空格或逗号分隔）`}
            placeholder="例如 3 2 1"
            button="翻转 h"
            onSubmit={(values) => level.run({ kind: 'toggleFlip', values })}
          />
          <span className="badge badge-warn">不翻转就乘加，你算的是相关</span>
        </div>
      ) : null}

      <DelayLine
        cells={taps.map((tap) => ({
          id: `tap-${tap.k}`,
          label: `x[${tap.xIndex}] · h[${tap.k}]`,
          value: tap.xValue,
          coefficient: tap.coefficient,
          product: tap.product,
          tapped: tap.tapped,
        }))}
        onTap={(id) => level.run({ kind: 'tap', k: Number(id.replace('tap-', '')) })}
        sum={null}
        caption="点每个抽头做一次乘加；乘积会显示在格子里，总和由你算。"
      />

      <div className="sig-write">
        <Stepper
          label={`y[${state.n}] 你算出的和`}
          value={sum}
          onChange={setSum}
          min={-50}
          max={50}
        />
        <button type="button" className="btn btn-primary" onClick={commit}>
          写入输出
        </button>
        <span className="badge">已有输出 [{currentOutputs.join(', ')}]</span>
      </div>
    </div>
  )
}

function S3Aside({ level }: { level: SignalDriver<S3State, S3Op> }) {
  const state = level.state
  return (
    <div className="side-block">
      <h3>滑动乘加器</h3>
      <p>
        卷积：<code>y[n] = Σ x[n−k]·h[k]</code>
      </p>
      <p>
        相关：<code>r[n] = Σ x[n+k]·h[k]</code>
      </p>
      <p>
        x 长 {state.x.length}，h 长 {state.h.length}；卷积输出 {state.x.length + state.h.length - 1}{' '}
        个，相关输出 {Math.max(0, state.x.length - state.h.length + 1)} 个。
      </p>
      <p className="hint">
        窗口当前在 n = {state.n}；h 的系数是 [{s3Kernel(state).join(', ')}
        ]。每个输出都是窗口里的数与系数逐项相乘再相加。
      </p>
      <p className="hint">
        对照：{state.convOutputs.length} 个卷积输出已写入，{state.corrOutputs.length}{' '}
        个相关输出已写入。
      </p>
    </div>
  )
}
