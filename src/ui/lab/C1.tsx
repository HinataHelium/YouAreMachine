import { type C1State, c1Quarter } from '../../chapters/lab/c1'
import type { LabMeta, LabView } from '../../chapters/lab/common'
import { hex32, quarterSteps } from '../../domains/chacha'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { Hex32Input, RegisterFile, WordGrid } from './widgets'

export const C1_META: LabMeta = {
  id: 'c1',
  code: 'C1',
  title: 'Quarter Round',
  role: 'ARX 执行单元',
  intro: '对初始状态真正的第 0 列 (0, 4, 8, 12) 逐条执行 12 个微操作，再让机器补完其余三列。',
  minutes: 14,
}

export function describeC1(state: C1State): LabView {
  return c1Quarter.view(state) as LabView
}

export function C1Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(c1Quarter, 'chacha-1', describeC1)
  const state = level.state
  const step =
    state.step < 12
      ? quarterSteps(
          state.initial[state.group[0]] as number,
          state.initial[state.group[1]] as number,
          state.initial[state.group[2]] as number,
          state.initial[state.group[3]] as number,
        ).steps[state.step]
      : undefined
  const target = step ? { a: 0, b: 1, c: 2, d: 3 }[step.target] : undefined
  const changed = state.words
    .map((value, index) => (value !== state.initial[index] ? index : -1))
    .filter((index) => index >= 0)

  return (
    <LabShell meta={C1_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            {state.step < 12 ? `微操作 ${state.step + 1} / 12` : '列 0 完成'}
          </span>
          <h3>{state.step < 12 ? '写入这一条指令的结果' : '把其余三列交给机器'}</h3>
        </div>

        <RegisterFile
          regs={[
            { name: 'a', value: state.regs[0] as number },
            { name: 'b', value: state.regs[1] as number },
            { name: 'c', value: state.regs[2] as number },
            { name: 'd', value: state.regs[3] as number },
          ]}
          active={target === undefined ? [] : [step?.target ?? '']}
          carries={step?.kind === 'add' ? [step.target] : []}
        />

        {state.step < 12 ? (
          <Hex32Input
            key={`qr-${state.step}`}
            label={`${step?.target ?? '?'} 的新值`}
            onSubmit={(value) => level.run({ kind: 'apply', value })}
            autoFocus
          />
        ) : (
          <div className="op-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={state.finished}
              onClick={() => level.run({ kind: 'delegateRest' })}
            >
              执行列 1 / 2 / 3（机器代做 3 组）
            </button>
          </div>
        )}

        <WordGrid words={state.words} active={state.group} changed={changed} />
        <p className="hint">
          作用列是 (c0, c4, c8, c12)：0x{hex32(state.initial[0] as number)} · 0x
          {hex32(state.initial[4] as number)} · 0x{hex32(state.initial[8] as number)} · 0x
          {hex32(state.initial[12] as number)}，随 seed 变化。
        </p>
      </div>
    </LabShell>
  )
}
