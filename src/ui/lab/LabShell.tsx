/**
 * 机器关卡的统一外壳：阶段条 + 规则卡 + 状态账本 + 撤销/重做/重来。
 * 只展示状态，不提问、不判概念选项。
 */

import type { ReactNode } from 'react'
import type { LabMeta, LabState, LabView } from '../../chapters/lab/common'
import type { Op } from '../../core/machine'
import { Callout, Recap } from '../shared'
import type { LabDriver } from './useLab'

export function LabShell<S extends LabState, O extends Op>({
  meta,
  level,
  onExit,
  children,
  aside,
}: {
  readonly meta: LabMeta
  readonly level: LabDriver<S, O>
  readonly onExit: () => void
  readonly children: ReactNode
  readonly aside?: ReactNode
}) {
  const view: LabView = level.view
  const percent = Math.max(
    0,
    Math.min(100, Math.round((view.progress.done / Math.max(1, view.progress.total)) * 100)),
  )
  const phaseIndex = Math.min(view.phase, view.phases.length - 1)

  return (
    <section className="level sig-shell lab-shell">
      <header className="level-head">
        <div>
          <p className="eyebrow">
            {meta.series ?? '机器执行'} · {meta.code}
          </p>
          <h2>{meta.title}</h2>
          <p className="sig-role">{meta.role}</p>
          <p className="hint">{meta.intro}</p>
        </div>
        <div className="level-head-right">
          <div className="sig-progress">
            <div className="sig-progress-bar">
              <div className="sig-progress-fill" style={{ width: `${percent}%` }} />
            </div>
            <span className="sig-progress-text">
              {phaseIndex + 1}/{view.phases.length} 段 · {percent}%
            </span>
          </div>
          <div className="op-row">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={level.undo}
              disabled={!level.canUndo}
            >
              撤销
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={level.redo}
              disabled={!level.canRedo}
            >
              重做
            </button>
            <button type="button" className="btn btn-ghost" onClick={level.restart}>
              重来
            </button>
            <button type="button" className="btn btn-ghost" onClick={level.newSeed}>
              换题
            </button>
            <button type="button" className="btn btn-ghost" onClick={onExit}>
              返回
            </button>
          </div>
          <span className="sig-badge">
            错误 {level.state.mistakes} · 操作 {level.steps}
          </span>
        </div>
      </header>

      <ol className="sig-phases">
        {view.phases.map((phase, index) => {
          const stateClass =
            index === phaseIndex ? 'is-active' : index < phaseIndex ? 'is-done' : ''
          return (
            <li key={phase.title} className={`sig-phase ${stateClass}`}>
              <span className="sig-phase-index">{String(index + 1).padStart(2, '0')}</span>
              <span className="sig-phase-title">{phase.title}</span>
              <span className="sig-phase-detail">{phase.detail}</span>
            </li>
          )
        })}
      </ol>

      {level.error ? <Callout tone="error">{level.error}</Callout> : null}

      <div className="level-body">
        <div className="stage">
          {children}
          {view.completed ? (
            <Recap
              rows={[
                { label: '执行单元', value: meta.role },
                { label: '阶段', value: `${view.phases.length} 段全部走完` },
                { label: '亲手操作', value: String(level.steps) },
                { label: '机器代做', value: String(view.delegated) },
                { label: '错误次数', value: String(level.state.mistakes) },
                { label: 'seed', value: level.seed },
              ]}
              onReplay={level.restart}
              onNew={level.newSeed}
            />
          ) : null}
        </div>
        <aside className="side">
          <div className="side-block sig-rule-card">
            <h3>规则卡 · 当前指令</h3>
            <dl>
              {view.rule.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="side-block sig-loss">
            <h3>状态账本</h3>
            <ul>
              {view.ledger.map((row) => (
                <li key={row.label} className={row.tone ? `is-${row.tone}` : undefined}>
                  <span>{row.label}</span>
                  <p>{row.value}</p>
                </li>
              ))}
            </ul>
          </div>
          {aside}
        </aside>
      </div>
    </section>
  )
}
