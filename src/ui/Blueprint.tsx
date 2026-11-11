/**
 * 机器蓝图。
 *
 * 这张图回答的是"我现在到底在干什么"：把 AES 拆成一层层依赖，
 * 最底下是比特，最上面是十轮加密。上层永远依赖下层。
 *
 * A1 是第 0–3 层，A2 是第 4 层，A4 是第 5 层，A5 是第 6 层，A6 才是第 7 层。
 */

export interface BlueprintLayer {
  readonly index: number
  readonly id: string
  readonly title: string
  readonly formula: string
  readonly detail: string
}

/** 从最上层（整台机器）到最下层（比特地基）排列 */
export const BLUEPRINT_LAYERS: readonly BlueprintLayer[] = [
  {
    index: 7,
    id: 'cipher',
    title: 'AES 加密',
    formula: 'ARK(0) → 9 × [SB, SR, MC, ARK] → [SB, SR, ARK]',
    detail: '十轮；末轮没有列混合',
  },
  {
    index: 5,
    id: 'schedule',
    title: '密钥扩展',
    formula: 'w[i] = w[i−4] ⊕ g(w[i−1])',
    detail: 'A4 在这一层：44 个字的链，唯一的非线性来自 S-box',
  },
  {
    index: 6,
    id: 'round',
    title: '轮函数',
    formula: 'SubBytes → ShiftRows → MixColumns → AddRoundKey',
    detail: 'A5 就在这一层，它吃的是第 5 层的输出',
  },
  {
    index: 4,
    id: 'sbox',
    title: 'S-box',
    formula: 'S(a) = 仿射(a⁻¹)',
    detail: 'A2 在这一层：这张表是算出来的，不是抄来的',
  },
  {
    index: 3,
    id: 'inverse',
    title: '求逆',
    formula: 'a ⊗ a⁻¹ = 1',
    detail: 'S-box 的非线性来源',
  },
  {
    index: 2,
    id: 'multiply',
    title: '乘法',
    formula: 'a ⊗ b = ⊕ᵢ (bᵢ ? a·xⁱ : 0)',
    detail: '八轮 xtime 累加',
  },
  {
    index: 1,
    id: 'xtime',
    title: '乘 x',
    formula: 'a·x = (a ≪ 1) ⊕ (a₇ ? 0x1b : 0)',
    detail: '左移，溢出则按 m(x) 折回',
  },
  {
    index: 0,
    id: 'add',
    title: '加法',
    formula: 'a ⊕ b',
    detail: '就是异或 —— 因为特征 2，不可能进位',
  },
]

export function Blueprint({
  active,
  onToggle,
  open = true,
}: {
  active?: number
  onToggle?: () => void
  open?: boolean
}) {
  const activeLayer = BLUEPRINT_LAYERS.find((layer) => layer.index === active)

  return (
    <section className={`blueprint${open ? '' : ' is-collapsed'}`}>
      <header className="blueprint-head">
        <div>
          <span className="blueprint-title">机器蓝图</span>
          <p className="hint">上层依赖下层。你不知道自己在干嘛的时候，回来看这张图。</p>
        </div>
        {onToggle ? (
          <button type="button" className="btn btn-ghost" onClick={onToggle}>
            {open ? '收起' : '展开'}
          </button>
        ) : null}
      </header>

      {open ? (
        <>
          <ol className="blueprint-list">
            {BLUEPRINT_LAYERS.map((layer) => {
              const isActive = layer.index === active
              return (
                <li
                  key={layer.id}
                  className={`bp-layer${isActive ? ' is-active' : ''}${
                    active !== undefined && layer.index < active ? ' is-below' : ''
                  }`}
                >
                  <span className="bp-index">{layer.index}</span>
                  <div className="bp-body">
                    <div className="bp-title">
                      {layer.title}
                      {isActive ? <em className="bp-here">你在这一层</em> : null}
                    </div>
                    <code className="bp-formula">{layer.formula}</code>
                    <span className="bp-detail">{layer.detail}</span>
                  </div>
                </li>
              )
            })}
          </ol>
          <p className="hint blueprint-foot">
            ↑ 从下往上造。
            {activeLayer ? `当前：第 ${activeLayer.index} 层 —— ${activeLayer.title}` : ''}
          </p>
        </>
      ) : null}
    </section>
  )
}
