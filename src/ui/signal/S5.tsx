import { useState } from 'react'
import { num } from '../../chapters/signal/common'
import {
  describeS5,
  S5_META,
  S5_TONE_A,
  S5_TONE_B,
  S5_WINDOW_TASK,
  type S5Op,
  type S5State,
  s5DftTerms,
  s5DftTruth,
  s5Fft,
  s5Plan,
  s5WindowReport,
} from '../../chapters/signal/s5-fft'
import {
  allWindowMetrics,
  applyWindow,
  butterflyPlan,
  fftOpCount,
  formatComplex,
  magnitudeSpectrum,
  twiddle,
  twoTone,
  WINDOW_NAMES,
  WINDOW_TITLE,
  type WindowName,
} from '../../domains/dsp'
import { SignalShell } from './SignalShell'
import { Spectrum } from './Spectrum'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'
import { ChoiceButtons, ComplexPlane, ComplexStepper } from './widgets'

const VECTOR_TONES = ['main', 'warm', 'ok', 'ghost'] as const

export function S5Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s5Fft, 'signal-s5', describeS5)
  return (
    <SignalShell meta={S5_META} level={level} onExit={onExit} aside={<S5Aside level={level} />}>
      <S5Stage level={level} />
    </SignalShell>
  )
}

function S5Stage({ level }: { level: SignalDriver<S5State, S5Op> }) {
  const state = level.state
  if (state.phase === 0) return <DftStage level={level} />
  if (state.phase === 1) return <ButterflyStage level={level} />
  if (state.phase === 2) return <WindowStage level={level} />
  return <S5Final state={state} />
}

function DftStage({ level }: { level: SignalDriver<S5State, S5Op> }) {
  const state = level.state
  const terms = s5DftTerms(state)
  const truth = s5DftTruth(state)
  const magnitudeMax = Math.max(
    4,
    ...terms.map((term) => Math.abs(term.re) + Math.abs(term.im)),
    ...truth.map((value) => Math.abs(value.re) + Math.abs(value.im)),
  )
  const range = Math.ceil((magnitudeMax + 2) / 2) * 2
  const completed = state.dftResults.flatMap((value, index) =>
    value === null ? [] : [{ id: `done-${index}`, value, index }],
  )
  const termRows = terms.map((term, index) => ({
    id: `term-${index}`,
    term,
    index,
    w: twiddle(4, state.dftK * index),
  }))

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">4 点 DFT · 正在算 X_{state.dftK}</span>
        <h3>四个向量首尾相接，终点就是 X_k</h3>
      </div>
      <ComplexPlane
        range={range}
        points={completed.map((entry) => ({
          re: entry.value.re,
          im: entry.value.im,
          label: `X${entry.index}`,
          tone: 'ok',
        }))}
        vectors={terms.map((term, index) => ({
          re: term.re,
          im: term.im,
          label: `x${index}`,
          tone: VECTOR_TONES[index % VECTOR_TONES.length],
        }))}
        onPick={(re, im) => level.run({ kind: 'placeDft', re, im })}
        snap={1}
        height={340}
        caption="四个颜色箭头是 x[n]·W_4^(kn)。点出它们相加后的终点；点错会告诉你停在哪个部分和。"
      />
      <table className="sig-table">
        <thead>
          <tr>
            <th>n</th>
            <th>x[n]</th>
            <th>W_4^(k·n)</th>
            <th>贡献</th>
          </tr>
        </thead>
        <tbody>
          {termRows.map((row) => (
            <tr key={row.id}>
              <td>{row.index}</td>
              <td>{state.x[row.index]}</td>
              <td>{formatComplex(row.w)}</td>
              <td>{formatComplex(row.term)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sig-chip-row">
        <span className="sig-chip">已完成：{completed.length}/4</span>
        {completed.map((entry) => (
          <span key={entry.id} className="sig-chip sig-chip-ok">
            X{entry.index} = {formatComplex(entry.value)}
          </span>
        ))}
      </div>
    </div>
  )
}

function ButterflyStage({ level }: { level: SignalDriver<S5State, S5Op> }) {
  const state = level.state
  const plan = s5Plan(state)
  const [outputs, setOutputs] = useState({ sumRe: 0, sumIm: 0, diffRe: 0, diffIm: 0 })
  const fftRows = state.fftValues.map((value, index) => ({ id: `fft-${index}`, value, index }))

  if (!state.reversed) {
    return (
      <div className="task-card">
        <div className="task-head">
          <span className="task-index">蝶形网络 · 第一步</span>
          <h3>先按位倒序重排输入，让每一级都能原地计算</h3>
        </div>
        <div className="sig-chip-row">
          {fftRows.map((row) => (
            <span key={row.id} className="sig-chip">
              x[{row.index}] = {formatComplex(row.value)}
            </span>
          ))}
        </div>
        <p className="hint">
          4 点 FFT 分 2 级，每级 2 个蝶形。位反转之后，同一个蝶形的两个输入只相隔固定步长。
        </p>
        <div className="op-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => level.run({ kind: 'reverseInput' })}
          >
            按位倒序重排
          </button>
        </div>
      </div>
    )
  }

  if (!plan) {
    return (
      <div className="task-card">
        <div className="task-head">
          <span className="task-index">蝶形网络完成</span>
          <h3>4 个蝶形走完，频域结果出来了</h3>
        </div>
        <div className="sig-chip-row">
          {fftRows.map((row) => (
            <span key={row.id} className="sig-chip sig-chip-ok">
              X[{row.index}] = {formatComplex(row.value)}
            </span>
          ))}
        </div>
      </div>
    )
  }

  const a = state.fftValues[plan.a] ?? { re: 0, im: 0 }
  const b = state.fftValues[plan.b] ?? { re: 0, im: 0 }
  const w = twiddle(plan.wN, plan.wK)
  const twiddleChoices = Array.from({ length: plan.size / 2 }, (_, k) => ({
    value: k,
    label: `W_${plan.size}^${k} = ${formatComplex(twiddle(plan.size, k))}`,
  }))

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          第 {state.butterflyIndex + 1}/4 个蝶形 · 第 {plan.stage + 1} 级
        </span>
        <h3>一个复数乘加，两个输出</h3>
      </div>

      <div className="sig-butterfly">
        <div className="sig-butterfly-inputs">
          <span>a = {formatComplex(a)}</span>
          <span>b = {formatComplex(b)}</span>
        </div>
        <div className="sig-butterfly-op">× W</div>
        <div className="sig-butterfly-twiddle">
          {twiddleChoices.map((choice) => (
            <button
              key={`w-${choice.value}`}
              type="button"
              className={state.twiddle === choice.value ? 'btn is-active' : 'btn'}
              onClick={() => level.run({ kind: 'pickTwiddle', k: choice.value })}
              disabled={state.twiddle !== null}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <div className="sig-butterfly-formula">a + W·b = ? &nbsp;&nbsp; a − W·b = ?</div>
      </div>

      {state.twiddle !== null ? (
        <div className="sig-butterfly-outputs">
          <ComplexStepper
            label="a + W·b"
            re={outputs.sumRe}
            im={outputs.sumIm}
            onChange={(re, im) => setOutputs({ ...outputs, sumRe: re, sumIm: im })}
          />
          <ComplexStepper
            label="a − W·b"
            re={outputs.diffRe}
            im={outputs.diffIm}
            onChange={(re, im) => setOutputs({ ...outputs, diffRe: re, diffIm: im })}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              const ok = level.run({
                kind: 'commitButterfly',
                sumRe: outputs.sumRe,
                sumIm: outputs.sumIm,
                diffRe: outputs.diffRe,
                diffIm: outputs.diffIm,
              })
              if (ok) setOutputs({ sumRe: 0, sumIm: 0, diffRe: 0, diffIm: 0 })
            }}
          >
            写入这两个输出
          </button>
        </div>
      ) : (
        <p className="hint">
          先选这一级的旋转因子。第一级只有 W_2^0 = 1；第二级才是 W_4^0 和 W_4^1 = −j。
        </p>
      )}

      <div className="sig-chip-row">
        {fftRows.map((row) => (
          <span
            key={row.id}
            className={
              row.index === plan.a || row.index === plan.b ? 'sig-chip sig-chip-warm' : 'sig-chip'
            }
          >
            [{row.index}] {formatComplex(row.value)}
          </span>
        ))}
      </div>
      <div className="sig-chip-row">
        <span className="badge">直接 DFT：16 次复数乘</span>
        <span className="badge">FFT：4 次复数乘 · 2 级</span>
        <span className="badge">当前 W = {formatComplex(w)}</span>
      </div>
    </div>
  )
}

function WindowStage({ level }: { level: SignalDriver<S5State, S5Op> }) {
  const state = level.state
  const report = s5WindowReport(state.window)
  const metrics = allWindowMetrics(64)
  const clean = twoTone(64, S5_TONE_A, S5_TONE_B)
  const spectrum = magnitudeSpectrum(applyWindow(clean, state.window))

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">加窗 · {WINDOW_TITLE[state.window]}</span>
        <h3>旁瓣压得越低，主瓣就越宽 —— 这是一次交换</h3>
      </div>
      <Spectrum
        magnitudes={spectrum}
        binHz={1}
        db
        height={190}
        caption={`两音在 bin ${S5_TONE_A} 与 bin ${S5_TONE_B}。纵轴是 dB（相对主峰 0 dB）。`}
      />
      <ChoiceButtons
        label="窗函数"
        choices={WINDOW_NAMES.map((name) => ({
          value: name,
          label: WINDOW_TITLE[name],
        }))}
        value={state.window}
        onPick={(name: WindowName) => level.run({ kind: 'setWindow', name })}
      />
      <div className={report.ok ? 'sig-chip-row' : 'sig-chip-row'}>
        <span className={report.ok ? 'badge badge-ok' : 'badge badge-warn'}>
          {report.ok ? '✓ 满足指标' : '未满足'}：旁瓣 {num(report.sidelobeDb, 1)} dB，主瓣{' '}
          {num(report.mainLobeBins, 1)} bin，峰数 {report.peaks}
        </span>
        <span className="badge">目标：{S5_WINDOW_TASK}</span>
      </div>
      <table className="sig-table">
        <thead>
          <tr>
            <th>窗</th>
            <th>最高旁瓣</th>
            <th>主瓣宽度</th>
            <th>两音可分</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map((metric) => {
            const probe = s5WindowReport(metric.name)
            return (
              <tr
                key={`metric-${metric.name}`}
                className={metric.name === state.window ? 'is-current' : undefined}
              >
                <td>{WINDOW_TITLE[metric.name]}</td>
                <td>{num(metric.sidelobeDb, 1)} dB</td>
                <td>{num(metric.mainLobeBins, 1)} bin</td>
                <td>{probe.peaks >= 2 ? '是' : '否'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="hint">
        矩形窗主瓣最窄、旁瓣最高；Blackman 旁瓣最低、主瓣最宽。Hamming 是这次任务里的折中。
      </p>
    </div>
  )
}

function S5Final({ state }: { state: S5State }) {
  const truth = s5DftTruth(state)
  const rows = truth.map((value, index) => {
    const fftValue = state.fftValues[index] ?? { re: 0, im: 0 }
    return {
      id: `cmp-${index}`,
      index,
      value,
      fftValue,
      same: Math.abs(value.re - fftValue.re) < 1e-6 && Math.abs(value.im - fftValue.im) < 1e-6,
    }
  })
  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">DFT 与 FFT 都走完了</span>
        <h3>同样的输出，更少的乘加</h3>
      </div>
      <table className="sig-table">
        <thead>
          <tr>
            <th>k</th>
            <th>DFT 直接算</th>
            <th>FFT 蝶形</th>
            <th>逐项相同？</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.index}</td>
              <td>{formatComplex(row.value)}</td>
              <td>{formatComplex(row.fftValue)}</td>
              <td>{row.same ? '✓' : '✗'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        FFT 不是新变换，是 DFT 的快速算法：4 点从 16 次复数乘降到 4 次；点数翻倍，直接 DFT 乘 4，
        FFT 只多一级。窗函数再把"旁瓣 vs 主瓣"的取舍摆到你面前。
      </p>
      <table className="sig-table">
        <thead>
          <tr>
            <th>N</th>
            <th>级数 log₂N</th>
            <th>蝶形数</th>
            <th>FFT 复数乘</th>
            <th>直接 DFT 复数乘</th>
          </tr>
        </thead>
        <tbody>
          {[2, 4, 8, 16, 32].map((size) => {
            const ops = fftOpCount(size)
            return (
              <tr key={`size-${size}`} className={size === 4 ? 'is-current' : undefined}>
                <td>{size}</td>
                <td>{ops.stages}</td>
                <td>{ops.fftMults}</td>
                <td>{ops.fftMults}</td>
                <td>{ops.directMults}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="hint">
        8 点 FFT 是 3 级、12 个蝶形；16 点是 4 级。级数永远是 log₂N，点数翻倍只多一级，而直接 DFT
        的乘加翻四倍。
      </p>
    </div>
  )
}

function S5Aside({ level }: { level: SignalDriver<S5State, S5Op> }) {
  const state = level.state
  const plan = s5Plan(state)
  const rows = state.fftValues.map((value, index) => ({ id: `aside-${index}`, value, index }))
  return (
    <div className="side-block">
      <h3>蝶形运算单元</h3>
      <p>
        当前数组：
        {rows.map((row) => (
          <span key={row.id} className="sig-chip">
            {formatComplex(row.value)}
          </span>
        ))}
      </p>
      <p>
        计划：2 级 / 4 个蝶形。当前第 {Math.min(state.butterflyIndex + 1, butterflyPlan(4).length)}{' '}
        个{plan ? `（size ${plan.size}，W_${plan.wN}^${plan.wK}）` : ''}。
      </p>
      <p className="hint">
        直接 DFT 乘加 16 次；FFT 4 次。差的不是公式，是顺序：位反转 + 逐级合并。
      </p>
    </div>
  )
}
