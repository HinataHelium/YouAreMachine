import { describeL3, L3_META, l3Interpreter, l3RpnOf } from '../../chapters/lang/l3-parse'
import { type ExprToken, evalRpn, tokenizeExpr, tokenKey } from '../../domains/lang'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { indexed, ListInput, TokenForm } from './shared'

export function L3Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(l3Interpreter, 'lang-l3', describeL3)
  const state = level.state
  const rpn = l3RpnOf(state)
  const run = evalRpn(rpn)
  const nextToken =
    state.stacks.length < rpn.length ? tokenKey(rpn[state.stacks.length] as ExprToken) : null

  return (
    <LabShell meta={L3_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            表达式 <code>{state.expr}</code>
          </span>
          <h3>
            {!state.tokensDone
              ? '第 1 段 · 词法：把表达式切成 token 流（多位数不能拆开）'
              : !state.rpnDone
                ? '第 2 段 · 调度场：手写中缀 → 后缀（RPN）'
                : nextToken === null
                  ? '求值完成，终值见账本'
                  : `第 3 段 · 求值：消费 RPN token ${nextToken}，写出之后的栈`}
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
              <th>RPN 序号</th>
              <th>token</th>
              <th>之后的栈（你写的）</th>
            </tr>
          </thead>
          <tbody>
            {indexed(rpn).map((entry) => {
              const done = entry.at < state.stacks.length
              return (
                <tr key={entry.key}>
                  <td>{entry.at}</td>
                  <td>{tokenKey(entry.value)}</td>
                  <td>{done ? `[${(state.stacks[entry.at] as number[]).join(',')}]` : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <p className="hint">
          优先级：* 高于 +、-。调度场：数字直接输出，运算符把栈里优先级 ≥
          自己的弹出来再入栈，括号隔离。求值：数字压栈；遇到运算符先弹的是右操作数。
        </p>

        {!state.tokensDone ? (
          <TokenForm
            label="token 流（空格隔开，如 12 + 3 * ( 4 - 1 )）"
            placeholder="用空格分隔每个 token"
            button="提交 token 流"
            charset="[0-9+\-*()\s]"
            onSubmit={(text) => level.run({ kind: 'tokens', text })}
            autoFocus
          />
        ) : null}

        {state.tokensDone && !state.rpnDone ? (
          <TokenForm
            label="后缀序列（不含括号，空格隔开）"
            placeholder="例如 3 4 + 2 *"
            button="提交 RPN"
            charset="[0-9+\-*\s]"
            onSubmit={(text) => level.run({ kind: 'rpn', text })}
            autoFocus
          />
        ) : null}

        {state.rpnDone && nextToken !== null ? (
          <ListInput
            key={`l3-stack-${state.stacks.length}`}
            label={`消费 ${nextToken} 后的操作数栈（从栈底到栈顶，空格分隔）`}
            placeholder="例如 12 3"
            button="写入栈"
            onSubmit={(values) => level.run({ kind: 'stack', values })}
            autoFocus
          />
        ) : null}

        {state.finished ? <p className="hint">终值 = {run.value}（最后一栈只剩这一个数）</p> : null}

        <p className="hint">
          账本里只摊你写过的内容；token 流与 RPN 的参考实现只在复盘后可见。
          {state.tokensDone
            ? ` 当前 token 流：${tokenizeExpr(state.expr).map(tokenKey).join(' ')}`
            : ''}
        </p>
      </div>
    </LabShell>
  )
}
