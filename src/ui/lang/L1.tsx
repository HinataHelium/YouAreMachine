import { describeL1, L1_META, l1Finished, l1Pda } from '../../chapters/lang/l1-pda'
import { pdaRun } from '../../domains/lang'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { indexed, ListInput } from './shared'

export function L1Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(l1Pda, 'lang-l1', describeL1)
  const state = level.state
  const run = pdaRun(state.input)
  const derivationPhase = state.inLanguage && state.productions === null
  const nextIndex = state.stacks.length
  const nextSym = nextIndex < state.input.length ? state.input[nextIndex] : null

  return (
    <LabShell meta={L1_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            输入 <code>{state.input}</code>
            {state.inLanguage ? '' : '（不在 S → aSb | ε 的语言里）'}
          </span>
          <h3>
            {derivationPhase
              ? '先写最左推导的产生式序列（0: S→aSb，1: S→ε）'
              : nextSym === null
                ? '输入已耗尽——判决见账本'
                : `消费第 ${nextIndex + 1} 个符号 ${nextSym === 'a' ? 'a（压 A）' : 'b（弹 A）'}：写出之后的栈`}
          </h3>
        </div>

        <div className="sig-chip-row">
          {indexed(state.input.split('')).map((entry) => (
            <span
              key={entry.key}
              className={
                entry.at === nextIndex && !l1Finished(state) ? 'sig-chip is-active' : 'sig-chip'
              }
            >
              {entry.at}: {entry.value}
            </span>
          ))}
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>符号</th>
              <th>动作</th>
              <th>之后的栈（你写的 A 个数）</th>
            </tr>
          </thead>
          <tbody>
            {indexed(state.input.split('')).map((entry) => {
              const done = entry.at < state.stacks.length
              return (
                <tr key={entry.key}>
                  <td>{entry.value}</td>
                  <td>{entry.value === 'a' ? '压 A' : '弹 A'}</td>
                  <td>{done ? (state.stacks[entry.at] as number) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <p className="hint">
          规则：读 a → 栈顶压入 A；读 b → 弹出一个 A；输入耗尽且栈空 → 接受。栈内容用 A
          的个数表示（初始为 0）。
        </p>

        {derivationPhase ? (
          <ListInput
            label="最左推导的产生式编号（0: S→aSb，1: S→ε），共 a 的个数 + 1 个"
            placeholder="例如 0 0 0 1"
            button="提交推导"
            onSubmit={(values) => level.run({ kind: 'prods', values })}
            autoFocus
          />
        ) : null}

        {!derivationPhase && nextSym !== null ? (
          <IntForm
            fields={[
              {
                key: 'size',
                label: `消费 ${nextSym === 'a' ? 'a' : 'b'} 之后的栈（A 的个数）`,
              },
            ]}
            button="写入栈"
            onSubmit={(values) => level.run({ kind: 'stack', value: values.size ?? 0 })}
          />
        ) : null}

        {l1Finished(state) ? (
          <p className="hint">
            判决：{run.accepted ? '接受（输入耗尽且栈空）' : '拒绝（栈未空——输入不在语言里）'}
          </p>
        ) : null}
      </div>
    </LabShell>
  )
}
