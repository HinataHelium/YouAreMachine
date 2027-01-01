// @vitest-environment jsdom
/**
 * 点击路径测试：真的点 DOM —— 首页选板块 / 关卡全览 / 进关卡、数值关与语言关的填值-报错-通过、
 * 信号关一路点到逆回放并走复盘按钮、共用 WordInput 的行为。
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { e0Chord } from '../src/chapters/ecc/e0-chord'
import { l0Expected, l0Subset } from '../src/chapters/lang/l0-subset'
import { m0Similarity } from '../src/chapters/rec/m0-similarity'
import { s7Modulation, s7TargetBeta } from '../src/chapters/signal/s7-modulation'
import { ASSIST_GUIDED } from '../src/core/machine'
import { E0Level } from '../src/ui/EccLevels'
import { WordInput } from '../src/ui/inputs'
import { L0Level } from '../src/ui/LangLevels'
import { LevelNavContext } from '../src/ui/nav'
import { M0Level } from '../src/ui/rec/M0'
import { S7Level } from '../src/ui/SignalLevels'

afterEach(cleanup)

describe('首页点击路径', () => {
  it('点板块切换关卡面板，点关卡卡片进入关卡', () => {
    render(<App />)
    // 默认选中密码学
    expect(screen.getByText('点一个板块，看它的关卡 · 密码学')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /语音处理/ }))
    expect(screen.getByText('点一个板块，看它的关卡 · 语音处理')).toBeTruthy()
    expect(screen.getByRole('button', { name: /V0 · 语音处理/ })).toBeTruthy()

    // 点关卡卡片 → 进入 V0
    fireEvent.click(screen.getByRole('button', { name: /V0 · 语音处理/ }))
    expect(screen.getByText('信号世界 · 语音处理 · V0')).toBeTruthy()

    // 返回首页
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(screen.getByText('选板块')).toBeTruthy()
  })

  it('「关卡全览」显示全部 72 关，可收起回板块视图', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '关卡全览' }))
    expect(screen.getByRole('heading', { name: '关卡全览' })).toBeTruthy()
    expect(document.querySelectorAll('.level-card').length).toBe(72)
    expect(screen.getByText(/72 关 · 全部是逐层推进/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '收起，回到板块视图' }))
    expect(screen.getByText('点一个板块，看它的关卡 · 密码学')).toBeTruthy()
  })
})

describe('关卡点击路径', () => {
  it('M0：错值报规则提示，写对推进到下一问', () => {
    render(<M0Level onExit={() => {}} />)
    const prompt = '点积：逐位相乘再求和（0 乘任何数都是 0）'
    const input = screen.getByLabelText(prompt)
    fireEvent.change(input, { target: { value: '-999' } })
    fireEvent.click(screen.getByRole('button', { name: '写入部件' }))
    expect(screen.getByText(/点积 = 逐位相乘再求和/)).toBeTruthy()

    const init = m0Similarity.init('rec-m0', ASSIST_GUIDED)
    const expected = m0Similarity.expected(init)
    if (expected === null || expected.kind !== 'stat') throw new Error('expected')
    fireEvent.change(input, { target: { value: String(expected.value) } })
    fireEvent.click(screen.getByRole('button', { name: '写入部件' }))
    // 下一问出现
    expect(screen.getAllByText(/范数平方/).length).toBeGreaterThan(0)
  })

  it('E0：手填斜率，答对后推进到第三交点', () => {
    render(<E0Level onExit={() => {}} />)
    const init = e0Chord.init('ecc-e0', ASSIST_GUIDED)
    const first = e0Chord.expected(init)
    if (first === null || first.kind !== 'num') throw new Error('expected')
    const input = screen.getByLabelText('斜率 m = (y2 − y1)/(x2 − x1)')
    fireEvent.change(input, { target: { value: String(first.value + 1) } })
    fireEvent.click(screen.getByRole('button', { name: '写入' }))
    expect(screen.getAllByText('斜率 m = (y2 − y1)/(x2 − x1)。').length).toBeGreaterThan(0)
    // 改成正确值再写
    fireEvent.change(input, { target: { value: String(first.value) } })
    fireEvent.click(screen.getByRole('button', { name: '写入' }))
    expect(screen.getAllByText(/第三交点横坐标/).length).toBeGreaterThan(0)
  })

  it('L0：手写开始状态的 ε-闭包，答对后进入转移行', () => {
    render(<L0Level onExit={() => {}} />)
    const init = l0Subset.init('lang-l0', ASSIST_GUIDED)
    const first = l0Expected(init)
    if (first.kind !== 'start') throw new Error('expected start')
    const input = screen.getByLabelText('开始状态的 ε-闭包（状态号，空格分隔）')
    fireEvent.change(input, { target: { value: first.values.join(' ') } })
    fireEvent.click(screen.getByRole('button', { name: '确定 0 号子集' }))
    expect(screen.getAllByText(/写转移行/).length).toBeGreaterThan(0)
  })

  it('S7：一路点到逆回放，复盘里「回主页 / 下一关」可点', () => {
    const home = vi.fn()
    const next = vi.fn()
    render(
      <LevelNavContext.Provider value={{ home, next, nextLabel: 'S8 综合信号链' }}>
        <S7Level onExit={() => {}} />
      </LevelNavContext.Provider>,
    )
    const init = s7Modulation.init('signal-s7', ASSIST_GUIDED)
    const targetBeta = s7TargetBeta(init.fm)

    // 载波 20
    fireEvent.change(screen.getByLabelText(/载波 \/ Hz/), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: '设定载波' }))
    // 调制度 1
    fireEvent.change(screen.getByLabelText(/调制度 m/), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: '设定 m' }))
    // 包络检波
    fireEvent.click(screen.getByRole('button', { name: /包络检波/ }))
    // 切到 FM
    fireEvent.click(screen.getByRole('button', { name: /切到 FM/ }))
    // β 取目标档
    fireEvent.change(screen.getByLabelText(/调制指数 β/), { target: { value: String(targetBeta) } })
    fireEvent.click(screen.getByRole('button', { name: '设定 β' }))
    // 鉴频器
    fireEvent.click(screen.getByRole('button', { name: /鉴频器/ }))
    // 逆回放
    fireEvent.click(screen.getByRole('button', { name: /逆回放 · 授权机器跑逆运算/ }))
    expect(screen.getByText(/逆回放实测/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '回主页' }))
    expect(home).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /下一关 · S8 综合信号链/ }))
    expect(next).toHaveBeenCalledTimes(1)
  })
})

function WordInputHarness({ onFill }: { readonly onFill: (value: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <WordInput
      label="测试字"
      value={value}
      onChange={setValue}
      onSubmit={() => onFill(value)}
      previewHint="八位十六进制"
    />
  )
}

describe('共用输入组件', () => {
  it('WordInput：不满 8 位禁用，输入非法字符被过滤，满 8 位可提交', () => {
    const onFill = vi.fn()
    render(<WordInputHarness onFill={onFill} />)
    const button = screen.getByRole('button', { name: '填入' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    const input = screen.getByLabelText('测试字') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'zz12 34' } })
    expect(input.value).toBe('1234')
    expect((button as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'a1b2c3d4e5' } })
    expect(input.value).toBe('a1b2c3d4')
    expect((button as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(button)
    expect(onFill).toHaveBeenCalledTimes(1)
    expect(onFill.mock.calls[0]?.[0]).toBe('a1b2c3d4e5')
  })
})
