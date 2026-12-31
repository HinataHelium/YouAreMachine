import {
  describeL2,
  L2_ACC,
  L2_META,
  L2_SHIFT_BASE,
  l2Parser,
  TABLE,
} from '../../chapters/lang/l2-lr'
import { LR_TERMINALS } from '../../domains/lang'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { indexed } from './shared'

export function L2Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(l2Parser, 'lang-l2', describeL2)
  const state = level.state
  const step = state.steps[state.stepIndex] as
    | { state: number; lookahead: string; action: { type: string; value: number } }
    | undefined

  return (
    <LabShell meta={L2_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            第 {state.stepIndex + 1} / {state.steps.length} 步
          </span>
          <h3>
            {step === undefined
              ? '已接受'
              : `栈顶状态 s${step.state} × 向前看 ${step.lookahead === '$' ? '$' : step.lookahead}：查表写出动作编码`}
          </h3>
        </div>

        <div className="sig-chip-row">
          {indexed(state.expr.split('')).map((entry) => (
            <span key={entry.key} className="sig-chip">
              {entry.value}
            </span>
          ))}
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>状态</th>
              {LR_TERMINALS.map((term) => (
                <th key={`act-${term}`}>{term === '$' ? '$' : term}</th>
              ))}
              <th>GOTO E</th>
              <th>GOTO T</th>
            </tr>
          </thead>
          <tbody>
            {l2Rows(TABLE).map((row) => {
              const active = step !== undefined && step.state === row.id
              return (
                <tr key={row.key} className={active ? 'is-active' : undefined}>
                  <td>s{row.id}</td>
                  {LR_TERMINALS.map((term) => {
                    const col = LR_TERMINALS.indexOf(term)
                    const action = TABLE.action[row.id]?.[col] ?? null
                    return (
                      <td key={`a-${row.id}-${term}`}>
                        {action === null
                          ? '·'
                          : action.type === 'accept'
                            ? 'acc'
                            : action.type === 'shift'
                              ? `s${action.value}`
                              : `r${action.value}`}
                      </td>
                    )
                  })}
                  <td>{TABLE.goto[row.id]?.[0] ?? '·'}</td>
                  <td>{TABLE.goto[row.id]?.[1] ?? '·'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <p className="hint">
          文法：1: E→E+T · 2: E→T · 3: T→(E) · 4: T→n。动作编码：shift sX → {L2_SHIFT_BASE}
          +X；reduce rY → Y；接受 → {L2_ACC}。reduce 时机器弹出产生式右部长度并按 GOTO 压栈。
        </p>

        <div className="sig-chip-row">
          <span className="sig-chip">
            状态栈：{state.stack.map((value) => `s${value}`).join(' ')}
          </span>
        </div>

        {step !== undefined ? (
          <IntForm
            key={`l2-step-${state.stepIndex}`}
            fields={[
              {
                key: 'code',
                label: `动作编码（当前：栈顶 s${step.state} × ${step.lookahead}）`,
              },
            ]}
            button="执行这一步"
            onSubmit={(values) => level.run({ kind: 'step', value: values.code ?? 0 })}
          />
        ) : null}
      </div>
    </LabShell>
  )
}

/** 带内容 key 的状态行（避免数组下标 key） */
function l2Rows(table: typeof TABLE): readonly { readonly key: string; readonly id: number }[] {
  return Array.from({ length: table.stateCount }, (_, id) => ({
    key: `s${id}:${(table.action[id] ?? [])
      .map((action) => (action === null ? '·' : `${action.type}${action.value}`))
      .join(',')}:${table.goto[id]?.[0]},${table.goto[id]?.[1]}`,
    id,
  }))
}
