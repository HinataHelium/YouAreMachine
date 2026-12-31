import {
  describeN4,
  N4_BODY_MARGIN,
  N4_MAIN_BORDER,
  N4_MAIN_PADDING,
  N4_META,
  n4Render,
} from '../../chapters/net/n4-render'
import { LabShell } from '../lab/LabShell'
import { useLabLevel } from '../lab/useLab'
import { NumberListInput } from '../lab/widgets'
import { IntForm } from './shared'

export function N4Level({ onExit }: { onExit: () => void }) {
  const level = useLabLevel(n4Render, 'net-n4', describeN4)
  const state = level.state

  return (
    <LabShell meta={N4_META} level={level} onExit={onExit}>
      <div className="lab-card">
        <div className="lab-card-head">
          <span className="task-index">第 {Math.min(state.phase + 1, 4)} / 4 段</span>
          <h3>
            {state.phase === 0
              ? '级联：算 5 条规则的特异性，找出胜出者'
              : state.phase === 1
                ? '布局：content-box 与 border-box 混用'
                : state.phase === 2
                  ? '绘制：按 z-index 规则排出顺序'
                  : '合成：把变换列表乘成矩阵'}
          </h3>
        </div>

        {state.phase === 0 ? (
          <>
            <p className="hint">
              目标元素：&lt;p id="lead" class="a b"&gt;，5 条规则全部匹配，按列表顺序层叠。
            </p>
            <table className="sig-table">
              <thead>
                <tr>
                  <th>序号</th>
                  <th>选择器</th>
                  <th>width</th>
                </tr>
              </thead>
              <tbody>
                {state.rules.map((rule) => (
                  <tr key={`rule-${rule.index}-${rule.selector}-${rule.width}`}>
                    <td>{rule.index}</td>
                    <td>
                      <code>{rule.selector}</code>
                    </td>
                    <td>{rule.width}px</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <IntForm
              fields={[
                { key: 'index', label: '胜出规则序号（1–5）' },
                { key: 'width', label: '胜出规则声明的 width（px）' },
              ]}
              button="写入级联结果"
              onSubmit={(values) =>
                level.run({ kind: 'cascade', index: values.index ?? 0, width: values.width ?? 0 })
              }
            />
          </>
        ) : null}

        {state.phase === 1 ? (
          <>
            <table className="sig-table">
              <thead>
                <tr>
                  <th>元素</th>
                  <th>box-sizing</th>
                  <th>width</th>
                  <th>padding</th>
                  <th>border</th>
                  <th>margin</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>body</td>
                  <td>content-box</td>
                  <td>auto（视口 {state.viewport}px）</td>
                  <td>0</td>
                  <td>0</td>
                  <td>{N4_BODY_MARGIN}px（四边）</td>
                </tr>
                <tr>
                  <td>#main</td>
                  <td>border-box</td>
                  <td>{state.mainWidth}px</td>
                  <td>{N4_MAIN_PADDING}px（四边）</td>
                  <td>{N4_MAIN_BORDER}px（四边）</td>
                  <td>0</td>
                </tr>
                <tr>
                  <td>#inner</td>
                  <td>content-box</td>
                  <td>{state.innerPercent}%（父 content 宽）</td>
                  <td>{state.innerPadding}px（四边）</td>
                  <td>{state.innerBorder}px（四边）</td>
                  <td>top {state.innerMarginTop}px</td>
                </tr>
              </tbody>
            </table>
            <IntForm
              fields={[
                { key: 'contentWidth', label: '#inner 的 content 宽度（px）' },
                { key: 'borderWidth', label: '#inner 的 border-box 宽度（px）' },
                { key: 'x', label: '#inner border-box 左上角 x（px）' },
                { key: 'y', label: '#inner border-box 左上角 y（px）' },
              ]}
              button="写入布局"
              onSubmit={(values) =>
                level.run({
                  kind: 'layout',
                  contentWidth: values.contentWidth ?? 0,
                  borderWidth: values.borderWidth ?? 0,
                  x: values.x ?? 0,
                  y: values.y ?? 0,
                })
              }
            />
          </>
        ) : null}

        {state.phase === 2 ? (
          <>
            <table className="sig-table">
              <thead>
                <tr>
                  <th>盒子（DOM 顺序）</th>
                  <th>position</th>
                  <th>z-index</th>
                </tr>
              </thead>
              <tbody>
                {state.boxes.map((box) => (
                  <tr key={`box-${box.index}`}>
                    <td>{box.index}</td>
                    <td>{box.position}</td>
                    <td>{box.zIndex === null ? 'auto' : box.zIndex}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <NumberListInput
              label="绘制顺序（5 个下标，从先画到后画）"
              placeholder="例如 5 1 3 4 2"
              onSubmit={(values) => level.run({ kind: 'paint', values })}
              autoFocus
            />
          </>
        ) : null}

        {state.phase === 3 ? (
          <>
            <p className="hint">
              合成层 transform：
              <code>
                {state.transforms
                  .map((transform) =>
                    transform.kind === 'translate'
                      ? `translate(${transform.tx}px, ${transform.ty}px)`
                      : transform.kind === 'rotate'
                        ? `rotate(${transform.deg}deg)`
                        : `scale(${transform.s})`,
                  )
                  .join(' ')}
              </code>
            </p>
            <NumberListInput
              label="matrix(a b c d e f) 六个分量"
              placeholder="例如 1 0 0 1 0 0"
              onSubmit={(values) => level.run({ kind: 'matrix', values })}
              autoFocus
            />
            <p className="hint">
              matrix(a,b,c,d,e,f)：x' = a·x + c·y + e，y' = b·x + d·y +
              f。列表从左到右乘，右边那项先作用。
            </p>
          </>
        ) : null}
      </div>
    </LabShell>
  )
}
