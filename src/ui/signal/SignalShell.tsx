/**
 * 信号关卡的统一外壳。
 *
 * 每一关都长这样：
 *   左上时域 / 右上频域 / 中间机器状态 / 侧栏规则卡 + 信息账本
 *   底部：撤销、重做、重来；通关后是逆回放实测与复盘
 *
 * 具体操作区由各关自己渲染，外壳只管"机器协议 + 展示框架"。
 *
 * 关于可逆性：这里没有三选一。可逆与否是机器把输出送回输入、跑一遍逆运算、
 * 再和原始输入逐项比对量出来的。外壳只负责按一下"逆回放"、把残差摊出来。
 */

import type { ReactNode } from 'react'
import type { SignalMeta, SignalState, SignalView } from '../../chapters/signal/common'
import { VERDICT_LABEL } from '../../chapters/signal/common'
import type { Op } from '../../core/machine'
import { Callout, Recap } from '../shared'
import type { SignalDriver } from './useSignal'

export function SignalShell<S extends SignalState, O extends Op>({
  meta,
  level,
  onExit,
  children,
  aside,
  footer,
}: {
  readonly meta: SignalMeta
  readonly level: SignalDriver<S, O>
  readonly onExit: () => void
  readonly children: ReactNode
  readonly aside?: ReactNode
  readonly footer?: ReactNode
}) {
  const view: SignalView = level.view
  const delegated = level.state.delegated ?? 0
  const percent = Math.max(
    0,
    Math.min(100, Math.round((view.progress.done / Math.max(1, view.progress.total)) * 100)),
  )
  const phaseIndex = Math.min(view.phase, view.phases.length - 1)

  return (
    <section className="level sig-shell">
      <header className="level-head">
        <div>
          <p className="eyebrow">
            {meta.series ?? '信号世界'} · {meta.code}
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
            <button type="button" className="btn btn-ghost" onClick={onExit}>
              返回
            </button>
          </div>
          <span className="sig-badge">
            错误 {level.state.mistakes} · 操作 {level.steps}
            {delegated > 0 ? ` · 代做 ${delegated}` : ''}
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
          {footer}
          <ReverseBench level={level} view={view} />
          {view.completed ? (
            <Recap
              rows={[
                { label: '角色', value: meta.role },
                { label: '阶段', value: `${view.phases.length} 段全部走完` },
                { label: '操作次数', value: String(level.steps) },
                { label: '机器代做', value: `${delegated} 步` },
                { label: '错误次数', value: String(level.state.mistakes) },
                { label: 'seed', value: level.seed },
              ]}
              onReplay={level.restart}
              onNew={level.newSeed}
            />
          ) : null}
        </div>
        <aside className="side">
          <RuleCard view={view} />
          <LossLedger view={view} />
          {aside}
        </aside>
      </div>
    </section>
  )
}

function ReverseBench<S extends SignalState, O extends Op>({
  level,
  view,
}: {
  readonly level: SignalDriver<S, O>
  readonly view: SignalView
}) {
  if (!view.revReady) return null
  const probe = view.revProbe
  if (probe) {
    return (
      <Callout tone="ok" title={`逆回放实测 · ${VERDICT_LABEL[probe.verdict]}`}>
        <dl className="sig-probe">
          <div>
            <dt>送出</dt>
            <dd>{probe.sent}</dd>
          </div>
          <div>
            <dt>逆回放</dt>
            <dd>{probe.back}</dd>
          </div>
          <div>
            <dt>残差</dt>
            <dd>{probe.residual}</dd>
          </div>
        </dl>
        <p>{view.revExplain}</p>
      </Callout>
    )
  }
  return (
    <div className="task-card sig-rev">
      <div className="task-head">
        <span className="task-index">这一关的最后一道工序</span>
        <h3>把输出送回输入，跑一遍逆运算</h3>
      </div>
      <p className="hint">{view.revExplain}</p>
      <p className="hint">
        逆回放是机器规模的运算（逐点插值/重建 + 残差），不是手算 —— 点下去记为 1 次「机器代做」。
      </p>
      <div className="op-row">
        <button
          type="button"
          className="btn"
          onClick={() => level.run({ kind: 'reverse' } as unknown as O)}
        >
          逆回放 · 授权机器跑逆运算（记 1 次代做）
        </button>
      </div>
    </div>
  )
}

function RuleCard({ view }: { readonly view: SignalView }) {
  return (
    <div className="side-block sig-rule-card">
      <h3>规则卡 · 状态机</h3>
      <dl>
        {view.rule.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function LossLedger({ view }: { readonly view: SignalView }) {
  return (
    <div className="side-block sig-loss">
      <h3>信息账本</h3>
      <ul>
        {view.losses.map((loss) => (
          <li key={`${loss.domain}-${loss.detail}`} className={`is-${loss.tone}`}>
            <span>{loss.domain}</span>
            <p>{loss.detail}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
