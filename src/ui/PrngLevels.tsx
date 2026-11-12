import { PRNG_LEVELS } from '../chapters/prng-steps'
import { StepLevel } from './StepLevel'

/** P4 通关后给一张"谁可预测"的对照 */
function PredictabilityTable() {
  return (
    <section className="word-table">
      <div className="reveal-head">
        <h3>四个发生器对照</h3>
        <p className="hint">周期、状态大小、可预测性 —— 三者不是同一件事。</p>
      </div>
      <table className="mode-table">
        <thead>
          <tr>
            <th>发生器</th>
            <th>状态</th>
            <th>周期上限</th>
            <th>输出够多能否反解状态</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>LCG</td>
            <td>1 个字</td>
            <td>2³²</td>
            <td>两个输出就能解出 a 与 c</td>
          </tr>
          <tr>
            <td>Xorshift</td>
            <td>1 个字</td>
            <td>2³² − 1</td>
            <td>能（逆运算直接求）</td>
          </tr>
          <tr>
            <td>PCG</td>
            <td>1 个字</td>
            <td>2⁶⁴ / 2¹²⁸</td>
            <td>能（输出函数让恢复更难直接利用）</td>
          </tr>
          <tr>
            <td>MT19937</td>
            <td>624 个字</td>
            <td>2¹⁹⁹³⁷ − 1</td>
            <td>能 —— 624 个输出就是 624 个方程</td>
          </tr>
          <tr>
            <td>ChaCha20</td>
            <td>密钥 + 计数器</td>
            <td>——</td>
            <td>不能（除非拿到密钥）</td>
          </tr>
        </tbody>
      </table>
    </section>
  )
}

function level(index: number) {
  const meta = PRNG_LEVELS[index]
  if (!meta) throw new Error('关卡不存在')
  return meta
}

export function P0Level({ onExit }: { onExit: () => void }) {
  return <StepLevel meta={{ ...level(0), eyebrow: 'PRNG' }} onExit={onExit} />
}
export function P1Level({ onExit }: { onExit: () => void }) {
  return <StepLevel meta={{ ...level(1), eyebrow: 'PRNG' }} onExit={onExit} />
}
export function P2Level({ onExit }: { onExit: () => void }) {
  return <StepLevel meta={{ ...level(2), eyebrow: 'PRNG' }} onExit={onExit} />
}
export function P3Level({ onExit }: { onExit: () => void }) {
  return <StepLevel meta={{ ...level(3), eyebrow: 'PRNG' }} onExit={onExit} />
}
export function P4Level({ onExit }: { onExit: () => void }) {
  return (
    <StepLevel
      meta={{ ...level(4), eyebrow: 'PRNG' }}
      onExit={onExit}
      extra={<PredictabilityTable />}
    />
  )
}
