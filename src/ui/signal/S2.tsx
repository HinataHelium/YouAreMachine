import { num } from '../../chapters/signal/common'
import {
  describeS2,
  S2_META,
  S2_REDUCED_BITS,
  type S2Op,
  type S2State,
  s2LevelRange,
  s2Quantize,
  s2Value,
} from '../../chapters/signal/s2-quantize'
import { quantizationSnrDb, sine } from '../../domains/dsp'
import { SignalShell } from './SignalShell'
import type { SignalDriver } from './useSignal'
import { useSignalLevel } from './useSignal'
import { BitToggles, NumberField } from './widgets'

export function S2Level({ onExit }: { onExit: () => void }) {
  const level = useSignalLevel(s2Quantize, 'signal-s2', describeS2)
  return (
    <SignalShell meta={S2_META} level={level} onExit={onExit} aside={<S2Aside level={level} />}>
      <S2Stage level={level} />
    </SignalShell>
  )
}

function S2Stage({ level }: { level: SignalDriver<S2State, S2Op> }) {
  const state = level.state
  const value = s2Value(state)
  const code = state.chosenCode
  const range = code === null ? null : s2LevelRange(code, state.bits)
  const reconstruction = code === null ? null : (code + 0.5) / 2 ** state.bits
  const weightRows = state.bitFlags.map((_, index) => ({
    id: `weight-${state.bits - 1 - index}`,
    power: state.bits - 1 - index,
  }))

  return (
    <div className="task-card">
      <div className="task-head">
        <span className="task-index">
          第 {Math.min(state.index + 1, state.values.length)} / {state.values.length} 个样本 ·{' '}
          {state.bits} bit
        </span>
        <h3>
          {state.phase === 0
            ? '把一个连续值落到档位上：向下取整，取档位中心重建'
            : state.phase === 1
              ? '把档位编号写成二进制码'
              : state.phase === 2
                ? '降到 2 bit，再走一个样本'
                : '量化把幅度分辨率换成了位数'}
        </h3>
      </div>

      <div className="sig-quant">
        <div className="sig-quant-value">
          <span>当前采样值</span>
          <b>{num(value, 2)}</b>
          <span>（0–1 尺度）</span>
        </div>
        <div className="sig-quant-meter">
          <span className="sig-quant-pointer" style={{ left: `${value * 100}%` }} />
        </div>
        {range ? (
          <div className="sig-quant-info">
            <span>
              档位 {code}：{num(range.low, 4)} – {num(range.high, 4)}
            </span>
            <span>重建值 {num(reconstruction ?? 0, 4)}</span>
            <span>误差 {num(((reconstruction ?? 0) - value) * 2 ** state.bits, 2)} LSB</span>
          </div>
        ) : (
          <p className="hint">
            档位码自己算：floor(value × 2^bits)，写进下面的框。规则是 floor，不是四舍五入。
          </p>
        )}
      </div>

      {state.chosenCode === null &&
      state.phase !== 1 &&
      !(state.phase === 2 && state.bits !== S2_REDUCED_BITS) ? (
        <NumberField
          label={`第 ${Math.min(state.index + 1, state.values.length)} 个样本的档位码（0–${2 ** state.bits - 1}）`}
          placeholder="0"
          button="选中这一档"
          onSubmit={(code) => level.run({ kind: 'chooseCode', code })}
        />
      ) : null}

      {state.phase === 2 && state.bits !== S2_REDUCED_BITS ? (
        <div className="op-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => level.run({ kind: 'setBits', bits: S2_REDUCED_BITS })}
          >
            降到 {S2_REDUCED_BITS} bit
          </button>
          <span className="badge">3 bit = 8 档 → 2 bit = 4 档：档位减半，误差上限翻倍</span>
        </div>
      ) : null}

      {state.phase !== 3 ? (
        <div className="sig-quant-body">
          <div className="sig-encode">
            <span className="sig-choice-label">码字（{state.bits} 位，左边是 MSB）</span>
            <BitToggles
              bits={state.bitFlags.map((bit, index) => ({
                id: `bit-${state.bits - 1 - index}`,
                value: bit,
              }))}
              onToggle={(id) => {
                const index = state.bits - 1 - Number(id.replace('bit-', ''))
                level.run({ kind: 'toggleBit', index })
              }}
              disabled={state.chosenCode === null}
            />
            <div className="sig-bit-weights">
              {weightRows.map((row) => (
                <span key={row.id}>
                  2<sup>{row.power}</sup>
                </span>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => level.run({ kind: 'commit' })}
              disabled={state.chosenCode === null}
            >
              锁存
            </button>
          </div>
        </div>
      ) : (
        <S2Summary state={state} />
      )}

      {state.committed.length > 0 ? (
        <table className="sig-table">
          <thead>
            <tr>
              <th>样本值</th>
              <th>码</th>
              <th>位深</th>
              <th>误差 / LSB</th>
            </tr>
          </thead>
          <tbody>
            {state.committed.map((item) => (
              <tr key={`commit-${item.bits}-${item.code}-${item.value}`}>
                <td>{num(item.value, 2)}</td>
                <td>{item.code}</td>
                <td>{item.bits} bit</td>
                <td>{num(item.errorLsb, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

function S2Summary({ state }: { state: S2State }) {
  const values = sine(13.37, 1024, 1024).map((value) => value / 2 + 0.5)
  return (
    <div className="sig-summary">
      <p className="hint">
        同一个满量程正弦，用不同位深量化后的实测信噪比。每多一位，多约 6 dB ——
        这是"用位数换动态范围"的汇率。
      </p>
      <table className="sig-table">
        <thead>
          <tr>
            <th>位深</th>
            <th>档位</th>
            <th>LSB</th>
            <th>实测 SNR</th>
            <th>理论上限 6.02b+1.76</th>
          </tr>
        </thead>
        <tbody>
          {[2, 3, 4, 8].map((bits) => (
            <tr key={`snr-${bits}`} className={bits === state.bits ? 'is-current' : undefined}>
              <td>{bits} bit</td>
              <td>{2 ** bits}</td>
              <td>{num(1 / 2 ** bits, 4)}</td>
              <td>{num(quantizationSnrDb(values, bits), 1)} dB</td>
              <td>{num(6.02 * bits + 1.76, 1)} dB</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        2 bit 只有 4 档，误差最大半个 LSB；8 bit 有 256
        档，波形几乎看不出台阶。位数不是"精度"，是"你能区分多小的差"。
      </p>
      <p className="hint">
        抖动（dither）：量化前加半个 LSB 的噪声，能把有规律的台阶误差打散成白噪声，
        听感/频谱上更自然；代价是底噪抬高。它不增加信息，只改变误差的分布。
      </p>
    </div>
  )
}

function S2Aside({ level }: { level: SignalDriver<S2State, S2Op> }) {
  const state = level.state
  const levels = 2 ** state.bits
  return (
    <div className="side-block">
      <h3>ADC 寄存器</h3>
      <p>
        位深 = <code>{state.bits} bit</code>，档位 = <code>{levels}</code>，LSB ={' '}
        <code>{num(1 / levels, 4)}</code>
      </p>
      <p>
        编码：<code>code = floor(value × {levels})</code>
      </p>
      <p>
        重建：<code>(code + 0.5) / {levels}</code>
      </p>
      <p className="hint">
        编码与解码必须是同一个约定。换成四舍五入，重建值会整体偏半个档 —— 一半的码都会错。
      </p>
    </div>
  )
}
