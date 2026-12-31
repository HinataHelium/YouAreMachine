import { useState } from 'react'
import { describeN3, N3_META, n3EventLoop } from '../../chapters/net/n3-eventloop'
import { type LoopTask, loopLabelCount } from '../../domains/net'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'

export function N3Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(n3EventLoop, 'net-n3', describeN3)
  const state = level.state

  return (
    <LabShell meta={N3_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            已输出 {state.output.length} / {loopLabelCount(state.script)}
          </span>
          <h3>写出下一个要输出的 log 标签</h3>
        </div>

        <div className="lab-subhead">脚本</div>
        <div className="lab-script">
          {state.script.sync.map((label) => (
            <div key={`sync-${label}`} className="lab-script-line">
              log('{label}')　<span className="hint">同步</span>
            </div>
          ))}
          {state.script.initial.map((task) => (
            <TaskLine key={`task-${task.id}`} task={task} depth={0} />
          ))}
        </div>

        <div className="sig-chip-row">
          <span className="sig-chip">
            同步剩余 {Math.max(0, state.script.sync.length - state.syncDone)}
          </span>
          <span className="sig-chip">微任务队列 {state.micro.length}</span>
          <span className="sig-chip">计时器 {state.timers.length}</span>
        </div>

        <p className="hint">已输出：{state.output.length === 0 ? '—' : state.output.join(' ')}</p>

        {state.finished ? (
          <p className="hint">脚本跑完了：输出顺序与参考事件循环一致。</p>
        ) : (
          <LabelForm
            key={`label-${state.output.length}`}
            onSubmit={(label) => level.run({ kind: 'log', label })}
          />
        )}
      </div>
    </LabShell>
  )
}

function TaskLine({ task, depth }: { readonly task: LoopTask; readonly depth: number }) {
  const head =
    task.kind === 'timer'
      ? `setTimeout(() => log('${task.id}'), ${task.delay ?? 0})`
      : `Promise.resolve().then(() => log('${task.id}'))`
  return (
    <>
      <div className="lab-script-line" style={{ paddingLeft: depth * 18 }}>
        {'↳ '.repeat(depth)}
        {head}
      </div>
      {(task.enqueues ?? []).map((child) => (
        <TaskLine key={`${task.id}-${child.id}`} task={child} depth={depth + 1} />
      ))}
    </>
  )
}

function LabelForm({ onSubmit }: { readonly onSubmit: (label: string) => boolean }) {
  const [text, setText] = useState('')
  const label = text.trim().toUpperCase()
  return (
    <form
      className="lab-hex-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (label.length !== 1) return
        if (onSubmit(label)) setText('')
      }}
    >
      <label className="hex-field">
        <span>下一个输出的标签（单个字母）</span>
        <input
          className="hex-input hex-input-wide"
          value={text}
          placeholder="A"
          spellCheck={false}
          onChange={(event) =>
            setText(
              event.target.value
                .replace(/[^A-Za-z]/g, '')
                .slice(0, 1)
                .toUpperCase(),
            )
          }
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={label.length !== 1}>
        输出这个标签
      </button>
    </form>
  )
}
