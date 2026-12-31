/** AI 关卡共用：按序手填一串数字的通用组件。 */

import type { ReactNode } from 'react'
import type { NumLevelState, NumOp } from '../../chapters/ai/common'
import type { LabMeta, LabView } from '../../chapters/lab/common'
import type { Machine } from '../../core/machine'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { IntForm } from '../net/shared'
import { FloatForm } from '../rec/shared'

export function NumLevel<S extends NumLevelState>({
  meta,
  machine,
  seed,
  keys,
  prompts,
  integer = false,
  onExit,
  header,
}: {
  readonly meta: LabMeta
  readonly machine: Machine<S, NumOp, void>
  readonly seed: string
  readonly keys: readonly string[]
  readonly prompts: Readonly<Record<string, string>>
  /** 整数关用整数输入框，其余用小数框 */
  readonly integer?: boolean
  readonly onExit: () => void
  /** 关卡数据展示（向量、矩阵、ROM 表），能拿到当前状态 */
  readonly header?: (state: S) => ReactNode
}) {
  const level = useLabLevel<S, NumOp>(machine, seed, (state) => machine.view(state) as LabView)
  const state = level.state
  const done = state.nums.length >= keys.length
  const nextKey = done ? null : (keys[state.nums.length] as string)
  const prompt =
    nextKey === null
      ? '所有中间值都齐了——终局与参考实现逐项对拍'
      : (prompts[nextKey] ?? `写出 ${nextKey}`)

  return (
    <LabShell meta={meta} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">{meta.code} · 逐个手填，错了不给答案</span>
          <h3>{prompt}</h3>
        </div>
        {header ? header(state) : null}
        <table className="sig-table">
          <thead>
            <tr>
              <th>中间量</th>
              <th>值（你写的）</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key, at) => (
              <tr key={`num-${key}`}>
                <td>{key}</td>
                <td>{at < state.nums.length ? (state.nums[at] as number) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {nextKey !== null ? (
          integer ? (
            <IntForm
              fields={[{ key: 'value', label: prompt }]}
              button="写入"
              onSubmit={(values) => level.run({ kind: 'num', value: values.value ?? 0 })}
            />
          ) : (
            <FloatForm
              fields={[{ key: 'value', label: prompt }]}
              button="写入"
              onSubmit={(values) => level.run({ kind: 'num', value: values.value ?? 0 })}
            />
          )
        ) : null}
      </div>
    </LabShell>
  )
}
