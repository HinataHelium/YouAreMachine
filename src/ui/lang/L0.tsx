import {
  describeL0,
  L0_META,
  l0Expected,
  l0ListText,
  l0Subset,
} from '../../chapters/lang/l0-subset'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { indexed, ListForm, ListInput } from './shared'

export function L0Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(l0Subset, 'lang-l0', describeL0)
  const state = level.state
  const expected = l0Expected(state)

  return (
    <LabShell meta={L0_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            正则 <code>{state.pattern}</code> · 已发现 {state.subsets.length} 个子集
          </span>
          <h3>
            {expected.kind === 'start'
              ? '第一步：写出开始状态的 ε-闭包（DFA 的 0 号子集）'
              : expected.kind === 'row'
                ? `给子集 ${state.cursor} 写转移行：读 a 后的 ε-闭包、读 b 后的 ε-闭包`
                : '最后一步：写出所有含 NFA 接受态的子集编号'}
          </h3>
        </div>

        <table className="sig-table">
          <thead>
            <tr>
              <th>NFA 状态</th>
              <th>ε 转移</th>
              <th>读 a</th>
              <th>读 b</th>
            </tr>
          </thead>
          <tbody>
            {indexed(state.nfa.eps).map((entry) => (
              <tr key={entry.key}>
                <td>{entry.at === state.nfa.accept ? `★ q${entry.at}` : `q${entry.at}`}</td>
                <td>{l0ListText(entry.value)}</td>
                <td>{l0ListText(state.nfa.movesA[entry.at] ?? [])}</td>
                <td>{l0ListText(state.nfa.movesB[entry.at] ?? [])}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="hint">
          ε-闭包 = 从集合出发沿 ε 边能到的所有状态（含自身）。先转移、再闭包，结果升序去重。
        </p>

        <table className="sig-table">
          <thead>
            <tr>
              <th>DFA 子集</th>
              <th>δ(a)</th>
              <th>δ(b)</th>
              <th>接受</th>
            </tr>
          </thead>
          <tbody>
            {indexed(state.subsets).map((entry) => (
              <tr key={entry.key} className={entry.at === state.cursor ? 'is-active' : undefined}>
                <td>
                  S{entry.at} = {'{'}
                  {l0ListText(entry.value)}
                  {'}'}
                </td>
                <td>{entry.at < state.deltaA.length ? `S${state.deltaA[entry.at]}` : '—'}</td>
                <td>{entry.at < state.deltaB.length ? `S${state.deltaB[entry.at]}` : '—'}</td>
                <td>{entry.value.includes(state.nfa.accept) && state.acceptsDone ? '是' : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {expected.kind === 'start' ? (
          <ListInput
            label="开始状态的 ε-闭包（状态号，空格分隔）"
            placeholder="例如 0 1 2"
            button="确定 0 号子集"
            onSubmit={(values) => level.run({ kind: 'start', values })}
            autoFocus
          />
        ) : null}

        {expected.kind === 'row' ? (
          <ListForm
            fields={[
              {
                key: 'a',
                label: `子集 ${state.cursor} 读 a 后的 ε-闭包`,
                placeholder: '状态号，空格分隔',
              },
              {
                key: 'b',
                label: `子集 ${state.cursor} 读 b 后的 ε-闭包`,
                placeholder: '状态号，空格分隔',
              },
            ]}
            button="写入这一行"
            onSubmit={(values) => level.run({ kind: 'row', a: values.a ?? [], b: values.b ?? [] })}
          />
        ) : null}

        {expected.kind === 'accepts' ? (
          <ListInput
            label="接受子集编号（升序）"
            placeholder="例如 0 3"
            button="标出接受集合"
            onSubmit={(values) => level.run({ kind: 'accepts', values })}
            autoFocus
          />
        ) : null}
      </div>
    </LabShell>
  )
}
