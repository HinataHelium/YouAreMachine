import { num } from '../../chapters/signal/common'
import {
  describeV1,
  V1_COS_TABLE,
  V1_FS,
  V1_IMPULSE_LENGTH,
  V1_META,
  type V1Op,
  type V1State,
  v1Formants,
  v1Impulse,
} from '../../chapters/speech/v1-formants'
import { Scope } from '../signal/Scope'
import { SignalShell } from '../signal/SignalShell'
import type { SignalDriver } from '../signal/useSignal'
import { useSignalLevel } from '../signal/useSignal'
import { FloatListField, NumberField } from '../signal/widgets'

export function V1Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(v1Formants, 'speech-v1', describeV1)
  return (
    <SignalShell meta={V1_META} level={level} onExit={onExit} aside={<V1Aside />}>
      <V1Stage level={level} />
    </SignalShell>
  )
}

function V1Stage({ level }: { level: SignalDriver<V1State, V1Op> }) {
  const state = level.state
  const impulse = v1Impulse(state)

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          二阶共振器 · c1 = {state.c1} · c2 = {state.c2}
        </span>
        <h3>
          {state.phase === 0
            ? '从 c2 = −r² 反推极点半径 r'
            : state.phase === 1
              ? '从 c1 = 2r·cosθ 查余弦表求极点角 θ'
              : state.phase === 2
                ? '把极点角换成共振峰频率'
                : state.phase === 3
                  ? '逐拍递推冲激响应 y[0..5]'
                  : '由响应反解系数'}
        </h3>
      </div>

      <div className="sig-chip-row">
        <span className="sig-chip">c1 = {state.c1}</span>
        <span className="sig-chip">c2 = {state.c2}</span>
        <span className="sig-chip">fs = {V1_FS} Hz</span>
        {state.radius !== null ? <span className="sig-chip">r = {state.radius}</span> : null}
        {state.angleDeg !== null ? <span className="sig-chip">θ = {state.angleDeg}°</span> : null}
        {state.formantHz !== null ? (
          <span className="sig-chip">F = {num(state.formantHz, 2)} Hz</span>
        ) : null}
      </div>

      <p className="hint">
        差分方程：<code>y[n] = c1·y[n−1] + c2·y[n−2]</code>（冲激输入，y[0] = 1）
      </p>

      {state.phase === 0 ? (
        <NumberField
          label="极点半径 r（小数）"
          placeholder="0.0"
          decimal
          button="写入 r"
          onSubmit={(value) => level.run({ kind: 'radius', value })}
        />
      ) : null}
      {state.phase === 1 ? (
        <NumberField
          label="极点角 θ（度）"
          placeholder="0"
          button="写入 θ"
          onSubmit={(value) => level.run({ kind: 'angle', value })}
        />
      ) : null}
      {state.phase === 2 ? (
        <NumberField
          label="共振峰频率 F / Hz"
          placeholder="0"
          button="写入 F"
          onSubmit={(value) => level.run({ kind: 'formant', value })}
        />
      ) : null}
      {state.phase === 3 ? (
        <FloatListField
          label={`冲激响应 y[0]..y[${V1_IMPULSE_LENGTH - 1}]（空格分隔）`}
          placeholder="1 0.0 0.0 0.0 0.0 0.0"
          button="写入响应"
          onSubmit={(values) => level.run({ kind: 'impulse', values })}
        />
      ) : null}

      {state.phase >= 4 ? (
        <>
          <Scope
            xRange={[0, 31]}
            yRange={[
              Math.min(-0.2, ...impulse.slice(0, 32)) - 0.1,
              Math.max(0.2, ...impulse.slice(0, 32)) + 0.1,
            ]}
            series={[
              {
                id: 'impulse',
                kind: 'stem',
                points: impulse.slice(0, 32).map((y, x) => ({ x, y })),
                tone: 'main',
              },
            ]}
            xTicks={8}
            yTicks={3}
            xLabel="n"
            yLabel="h[n]"
            caption="冲激响应：按 r^n 衰减的振荡，振荡角就是极点角 θ。"
          />
          <table className="sig-table">
            <thead>
              <tr>
                <th>量</th>
                <th>值</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>极点半径 r</td>
                <td>{state.radius}</td>
              </tr>
              <tr>
                <td>极点角 θ</td>
                <td>{state.angleDeg}°</td>
              </tr>
              <tr>
                <td>共振峰 F</td>
                <td>{num(state.formantHz ?? 0, 2)} Hz</td>
              </tr>
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  )
}

function V1Aside() {
  return (
    <div className="side-block">
      <h3>余弦查表</h3>
      <table className="sig-table">
        <thead>
          <tr>
            <th>θ</th>
            <th>cos θ</th>
          </tr>
        </thead>
        <tbody>
          {V1_COS_TABLE.map((row) => (
            <tr key={row.deg}>
              <td>{row.deg}°</td>
              <td>{row.cos}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        极点 z = r·e^(±jθ) 写进差分方程就是 c1 = 2r·cosθ、c2 = −r²。共振峰在 F = θ/360° · fs。
      </p>
    </div>
  )
}
