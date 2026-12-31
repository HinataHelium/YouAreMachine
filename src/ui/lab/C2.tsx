import { ALL_GROUPS, type C2State, c2Scheduler } from '../../chapters/lab/c2'
import type { LabMeta, LabView } from '../../chapters/lab/common'
import { LabShell } from './LabShell'
import { useLabLevel } from './useLab'
import { NumberListInput, WordGrid } from './widgets'

export const C2_META: LabMeta = {
  id: 'c2',
  code: 'C2',
  title: '双轮',
  role: '轮调度器',
  intro:
    '按列轮 4 组 → 对角轮 4 组的顺序，逐组写出 Quarter Round 的 4 个下标；一组写完立刻执行，矩阵与扩散热图随之更新。',
  minutes: 12,
}

export function describeC2(state: C2State): LabView {
  return c2Scheduler.view(state) as LabView
}

export function C2Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(c2Scheduler, 'chacha-2', describeC2)
  const state = level.state
  const group = ALL_GROUPS[state.groupIndex]
  const heat = state.heat
  const hot = heat.map((count, index) => (count > 0 ? index : -1)).filter((index) => index >= 0)

  return (
    <LabShell meta={C2_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">
            第 {Math.min(state.groupIndex + 1, 8)} / 8 组 ·{' '}
            {state.groupIndex < 4 ? '列轮' : '对角轮'}
          </span>
          <h3>
            {group
              ? `写出第 ${state.groupIndex + 1} 组的 4 个下标（${state.groupIndex < 4 ? '列轮' : '对角轮'}）`
              : '双轮 8 组全部执行完毕'}
          </h3>
        </div>

        <WordGrid words={state.words} active={[]} changed={hot} />

        {group ? (
          <>
            <NumberListInput
              key={`group-${state.groupIndex}`}
              label={`第 ${state.groupIndex + 1} 组 (a, b, c, d) 的 4 个下标`}
              onSubmit={(indices) => level.run({ kind: 'pickGroup', indices })}
              autoFocus
            />
            <div className="op-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => level.run({ kind: 'trustRest' })}
              >
                信任剩余 {8 - state.groupIndex} 组（机器代做）
              </button>
            </div>
          </>
        ) : null}

        <p className="hint">
          一组写完立刻执行该组 Quarter Round；琥珀色边框标出被改动过的字。列轮 4 组依次是 (0,4,8,12)
          起，每次整体 +1；对角轮 4 组依次是 (0,5,10,15) 起，每次整体 +1（模 16）。
        </p>
      </div>
    </LabShell>
  )
}
