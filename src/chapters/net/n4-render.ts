/**
 * N4 · 渲染流水线 —— 你是一台浏览器的渲染引擎。
 *
 * 四段流水线，每段都要亲手算：
 *   0. 级联：5 条规则比特异性，算胜出规则序号与 width
 *   1. 布局：border-box 与 content-box 混用，算 inner 的 content 宽 / border-box 宽 / (x, y)
 *   2. 绘制：按 z-index 规则排绘制顺序（static 上的 z-index 不生效）
 *   3. 合成：translate / rotate / scale 相乘得到 matrix(a,b,c,d,e,f)
 */

import type { AssistConfig, Machine } from '../../core/machine'
import { Rng } from '../../core/prng'
import {
  type CascadeRule,
  cascadeWinner,
  composeTransforms,
  type PaintBox,
  paintOrder,
  type TransformOp,
} from '../../domains/net'
import type { LabMeta, LabState, LabView, LedgerRow, RuleRow } from '../lab/common'
import { fail, ok, referenceOf } from '../lab/common'

export const N4_BODY_MARGIN = 8
export const N4_MAIN_PADDING = 16
export const N4_MAIN_BORDER = 4

export interface N4Layout {
  readonly mainContentWidth: number
  readonly contentWidth: number
  readonly borderWidth: number
  readonly x: number
  readonly y: number
}

export interface N4State extends LabState {
  readonly viewport: number
  readonly mainWidth: number
  readonly innerPercent: number
  readonly innerPadding: number
  readonly innerBorder: number
  readonly innerMarginTop: number
  readonly rules: readonly CascadeRule[]
  readonly boxes: readonly PaintBox[]
  readonly transforms: readonly TransformOp[]
  readonly winnerIndex: number | null
  readonly winnerWidth: number | null
  readonly layout: N4Layout | null
  readonly paint: readonly number[] | null
  readonly matrix: readonly number[] | null
}

export type N4Op =
  | { readonly kind: 'cascade'; readonly index: number; readonly width: number }
  | {
      readonly kind: 'layout'
      readonly contentWidth: number
      readonly borderWidth: number
      readonly x: number
      readonly y: number
    }
  | { readonly kind: 'paint'; readonly values: readonly number[] }
  | { readonly kind: 'matrix'; readonly values: readonly number[] }

export function n4Winner(state: N4State): CascadeRule {
  return cascadeWinner(state.rules)
}

export function n4Layout(state: N4State): N4Layout {
  const mainContentWidth = state.mainWidth - 2 * N4_MAIN_PADDING - 2 * N4_MAIN_BORDER
  const contentWidth = (mainContentWidth * state.innerPercent) / 100
  const borderWidth = contentWidth + 2 * state.innerPadding + 2 * state.innerBorder
  const x = N4_BODY_MARGIN + N4_MAIN_BORDER + N4_MAIN_PADDING
  const y = x + state.innerMarginTop
  return { mainContentWidth, contentWidth, borderWidth, x, y }
}

export function n4Paint(state: N4State): number[] {
  return paintOrder(state.boxes)
}

export function n4Matrix(state: N4State): number[] {
  return [...composeTransforms(state.transforms)]
}

const WIDTH_POOL = [200, 220, 240, 260, 280, 300, 320, 340, 360] as const

function makeRules(rng: Rng): CascadeRule[] {
  const includeId = rng.nextInt(2) === 0
  const selectors = includeId
    ? ['p', '.a', '.b', '.a.b', '#lead']
    : ['p', '.a', '.b', '.a.b', '.a.b']
  const shuffled = rng.shuffle(selectors)
  const widths = rng.shuffle(WIDTH_POOL).slice(0, 5)
  // 若两个 .a.b 的宽度撞了，强制改掉后面的那个，保证平手规则也决定 width
  const rules = shuffled.map((selector, position) => ({
    index: position + 1,
    selector,
    width: widths[position] as number,
  }))
  for (let i = 0; i < rules.length; i++) {
    for (let j = 0; j < i; j++) {
      if (rules[j]?.selector === rules[i]?.selector && rules[j]?.width === rules[i]?.width) {
        const next = (((rules[i] as CascadeRule).width + 20) % 380) + 200
        rules[i] = { ...(rules[i] as CascadeRule), width: next }
      }
    }
  }
  return rules
}

function makeBoxes(rng: Rng): PaintBox[] {
  const indices = rng.shuffle([1, 2, 3, 4, 5])
  const posA = indices[0] as number
  const posB = indices[1] as number
  const staticTrap = indices[2] as number
  const zA = rng.pick([-1, 1, 2] as const)
  const zB = rng.pick([-1, 1, 2] as const)
  return [1, 2, 3, 4, 5].map((index) => {
    if (index === posA) return { index, position: 'relative' as const, zIndex: zA }
    if (index === posB) return { index, position: 'relative' as const, zIndex: zB }
    if (index === staticTrap) {
      // static 元素上的 z-index 不生效 —— 写上去也只是陷阱
      return { index, position: 'static' as const, zIndex: 9 }
    }
    return { index, position: 'static' as const, zIndex: null }
  })
}

function makeTransforms(rng: Rng): TransformOp[] {
  const tx = rng.pick([10, -10, 20, -20, 30] as const)
  const ty = rng.pick([10, 20, -20, 30, -30] as const)
  const deg = rng.pick([0, 90, 180, 270] as const)
  const s = rng.pick([1, 2] as const)
  return [
    { kind: 'translate', tx, ty },
    { kind: 'rotate', deg },
    { kind: 'scale', s },
  ]
}

function makeState(seed: string): N4State {
  const rng = new Rng(`n4:${seed}`)
  const viewport = rng.pick([800, 960, 1024, 1200] as const)
  const mainWidth = rng.pick([480, 520] as const)
  const innerPercent = rng.pick([50, 60, 80] as const)
  const innerPadding = rng.pick([6, 8, 10] as const)
  const innerBorder = rng.pick([2, 3, 4] as const)
  const innerMarginTop = rng.pick([10, 12, 16] as const)
  return {
    phase: 0,
    mistakes: 0,
    finished: false,
    delegated: 0,
    viewport,
    mainWidth,
    innerPercent,
    innerPadding,
    innerBorder,
    innerMarginTop,
    rules: makeRules(rng),
    boxes: makeBoxes(rng),
    transforms: makeTransforms(rng),
    winnerIndex: null,
    winnerWidth: null,
    layout: null,
    paint: null,
    matrix: null,
  }
}

export const n4Render: Machine<N4State, N4Op, void> = {
  id: 'net.render',

  init(seed: string, _assist: AssistConfig): N4State {
    return makeState(seed)
  },

  legal(state) {
    if (state.finished) return []
    if (state.phase === 0) return [{ kind: 'cascade' }]
    if (state.phase === 1) return [{ kind: 'layout' }]
    if (state.phase === 2) return [{ kind: 'paint' }]
    return [{ kind: 'matrix' }]
  },

  expected(state) {
    if (state.finished) return null
    if (state.phase === 0) {
      const winner = n4Winner(state)
      return { kind: 'cascade', index: winner.index, width: winner.width }
    }
    if (state.phase === 1) {
      const layout = n4Layout(state)
      return {
        kind: 'layout',
        contentWidth: layout.contentWidth,
        borderWidth: layout.borderWidth,
        x: layout.x,
        y: layout.y,
      }
    }
    if (state.phase === 2) return { kind: 'paint', values: n4Paint(state) }
    return { kind: 'matrix', values: n4Matrix(state) }
  },

  step(state, op) {
    if (state.finished) return fail(state, '这一关已经做完了')

    if (state.phase === 0) {
      if (op.kind !== 'cascade') return fail(state, '现在算级联胜者')
      const winner = n4Winner(state)
      if (op.index !== winner.index) {
        return fail(
          state,
          '逐个选择器算 (id, class, type) 三元组并逐位比较；三元组完全相同时取源码里靠后的那条。写出胜出规则在列表里的序号（1 起）。',
        )
      }
      if (op.width !== winner.width) {
        return fail(state, 'width 取胜出规则里声明的那个值。')
      }
      return ok({ ...state, winnerIndex: op.index, winnerWidth: op.width, phase: 1 })
    }

    if (state.phase === 1) {
      if (op.kind !== 'layout') return fail(state, '现在算盒模型布局')
      const layout = n4Layout(state)
      if (op.contentWidth !== layout.contentWidth) {
        return fail(
          state,
          `inner 的 width: ${state.innerPercent}% 相对父元素 #main 的 content 宽度。先算 #main 的 content 宽度 = ${state.mainWidth} − 2×${N4_MAIN_PADDING}(padding) − 2×${N4_MAIN_BORDER}(border)（#main 是 border-box）。`,
        )
      }
      if (op.borderWidth !== layout.borderWidth) {
        return fail(
          state,
          '#inner 是 content-box：border-box 宽 = content 宽 + 2×padding + 2×border。',
        )
      }
      if (op.x !== layout.x) {
        return fail(
          state,
          'x = body 的 margin-left + #main 的 border-left + #main 的 padding-left（#main 没有左 margin）。',
        )
      }
      if (op.y !== layout.y) {
        return fail(
          state,
          `y = body margin-top(${N4_BODY_MARGIN}) + #main border(${N4_MAIN_BORDER}) + #main padding(${N4_MAIN_PADDING}) + inner 的 margin-top(${state.innerMarginTop})；本关忽略外边距折叠。`,
        )
      }
      return ok({ ...state, layout, phase: 2 })
    }

    if (state.phase === 2) {
      if (op.kind !== 'paint') return fail(state, '现在写绘制顺序')
      const expected = n4Paint(state)
      const matches =
        op.values.length === expected.length &&
        op.values.every((value, index) => value === expected[index])
      if (!matches) {
        return fail(
          state,
          '绘制顺序：负 z-index 的定位元素最先（z 升序，同 z 按 DOM）；然后普通流按 DOM 顺序；最后正 z-index 的定位元素（z 升序，同 z 按 DOM）。static 元素上的 z-index 不生效。',
        )
      }
      return ok({ ...state, paint: [...expected], phase: 3 })
    }

    if (op.kind !== 'matrix') return fail(state, '现在算合成矩阵')
    const expected = n4Matrix(state)
    const matches =
      op.values.length === 6 &&
      op.values.every((value, index) => Math.abs(value - (expected[index] as number)) < 1e-6)
    if (!matches) {
      const [t, r, s] = state.transforms as [TransformOp, TransformOp, TransformOp]
      const describe = (transform: TransformOp) =>
        transform.kind === 'translate'
          ? `translate(${transform.tx}px, ${transform.ty}px)`
          : transform.kind === 'rotate'
            ? `rotate(${transform.deg}deg)`
            : `scale(${transform.s})`
      return fail(
        state,
        `transform: ${describe(t)} ${describe(r)} ${describe(s)}。列表从左到右乘，越靠右越先作用在点上；matrix(a,b,c,d,e,f) 满足 x' = a·x + c·y + e、y' = b·x + d·y + f；translate=[1,0,0,1,tx,ty]、scale(s)=[s,0,0,s,0,0]、rotate(90°)=[0,1,−1,0,0,0]。`,
      )
    }
    return ok({ ...state, matrix: [...expected], finished: true })
  },

  status(state) {
    return state.finished ? 'solved' : 'running'
  },

  view(state) {
    return describeN4(state)
  },

  reference(state) {
    return referenceOf(n4Render, state)
  },
}

export function describeN4(state: N4State): LabView {
  const phases = [
    { title: '级联', detail: '比特异性选胜出规则' },
    { title: '布局', detail: 'border-box / content-box 盒模型' },
    { title: '绘制', detail: 'z-index 与 DOM 顺序' },
    { title: '合成', detail: '变换列表 → matrix' },
  ]
  const layout = n4Layout(state)
  const rule: RuleRow[] = []
  if (state.phase === 0) {
    rule.push(
      { label: '当前状态', value: '元素 <p id="lead" class="a b"> 匹配 5 条规则（见下表）' },
      { label: '本步输入', value: '手写胜出规则的序号与 width' },
      { label: '输出', value: '规则序号 + 宽度 px' },
      { label: '状态怎么变', value: '特异性 (id, class, type) 逐位比较，平手取靠后的' },
    )
  } else if (state.phase === 1) {
    rule.push(
      {
        label: '当前状态',
        value: `视口 ${state.viewport}px，body margin ${N4_BODY_MARGIN}px，#main 宽 ${state.mainWidth}px（border-box，padding ${N4_MAIN_PADDING}，border ${N4_MAIN_BORDER}）`,
      },
      {
        label: '本步输入',
        value: '手写 inner 的 content 宽、border-box 宽、border-box 左上角 x 与 y',
      },
      { label: '输出', value: '4 个数（px）' },
      {
        label: '状态怎么变',
        value: `inner 是 content-box，宽 ${state.innerPercent}%、padding ${state.innerPadding}、border ${state.innerBorder}、margin-top ${state.innerMarginTop}；忽略外边距折叠`,
      },
    )
  } else if (state.phase === 2) {
    rule.push(
      { label: '当前状态', value: '5 个盒子按 DOM 顺序 1..5，其中两个定位并带 z-index' },
      { label: '本步输入', value: '手写绘制顺序（5 个下标的排列）' },
      { label: '输出', value: '绘制顺序列表' },
      { label: '状态怎么变', value: '负 z 最先，普通流次之，正 z 最后；同组按 z 升序、再按 DOM' },
    )
  } else {
    rule.push(
      {
        label: '当前状态',
        value: `合成层 transform：${state.transforms.map((t) => (t.kind === 'translate' ? `translate(${t.tx},${t.ty})` : t.kind === 'rotate' ? `rotate(${t.deg}°)` : `scale(${t.s})`)).join(' ')}`,
      },
      { label: '本步输入', value: '手写合并后的 matrix(a,b,c,d,e,f)' },
      { label: '输出', value: '6 个数' },
      { label: '状态怎么变', value: '列表从左到右乘，右边先作用' },
    )
  }

  const ledger: LedgerRow[] = [
    {
      label: '级联胜者',
      value:
        state.winnerIndex === null ? '待算' : `规则 ${state.winnerIndex} · ${state.winnerWidth}px`,
      tone: state.winnerIndex === null ? 'observe' : 'hand',
    },
    { label: '#main content 宽', value: `${layout.mainContentWidth}px`, tone: 'observe' },
    {
      label: 'inner 布局',
      value:
        state.layout === null
          ? '待算'
          : `content ${layout.contentWidth} · border-box ${layout.borderWidth} · (${layout.x}, ${layout.y})`,
      tone: state.layout === null ? 'observe' : 'hand',
    },
    {
      label: '绘制顺序',
      value: state.paint === null ? '待算' : state.paint.join(' → '),
      tone: state.paint === null ? 'observe' : 'hand',
    },
    {
      label: '合成矩阵',
      value: state.matrix === null ? '待算' : `matrix(${state.matrix.join(', ')})`,
      tone: state.matrix === null ? 'observe' : 'hand',
    },
  ]

  return {
    phase: Math.min(state.phase, 3),
    phases,
    rule,
    ledger,
    progress: { done: state.finished ? 4 : state.phase, total: 4 },
    completed: state.finished,
    delegated: state.delegated,
  }
}

export const N4_META: LabMeta = {
  id: 'n4',
  code: 'N4',
  title: '渲染流水线',
  role: '你是一台浏览器渲染引擎',
  intro: '级联比特异性、盒模型算布局、z-index 排绘制顺序、变换列表合成矩阵。四段流水线全部手算。',
  minutes: 15,
  series: '网络世界',
}
