import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import App from '../src/App'
import { A0Level } from '../src/ui/A0Level'
import { A1Level } from '../src/ui/A1Level'
import { A2Level } from '../src/ui/A2Level'
import { A3Level } from '../src/ui/A3Level'
import { A4Level } from '../src/ui/A4Level'
import { A5Level } from '../src/ui/A5Level'
import { A6Level } from '../src/ui/A6Level'
import { A7Level } from '../src/ui/A7Level'
import { A8Level } from '../src/ui/A8Level'
import { A9Level } from '../src/ui/A9Level'
import { C0Level, C1Level, C2Level, C3Level, C4Level } from '../src/ui/ChaChaLevels'
import { P0Level, P1Level, P4Level } from '../src/ui/PrngLevels'
import { S0Level, S2Level, S6Level } from '../src/ui/SignalLevels'

/**
 * 渲染冒烟测试。
 *
 * 不需要 jsdom：直接服务端渲染成字符串。只要组件树里有一个 undefined 访问、
 * 一个非法 hook 用法、一个写错的属性，这里就会当场炸。
 * 它证明不了"动画好看"，但能证明"页面不会白屏"。
 */
describe('界面渲染', () => {
  it('首页：标题、板块、关卡入口都在', () => {
    const html = plain(renderToString(<App />))
    expect(html).toContain('YOU ARE MACHINE')
    expect(html).toContain('密码学')
    expect(html).toContain('成为字节')
    expect(html).toContain('一轮')
  })

  it('首页：游玩声明在最前面，讲清枯燥是设计的一部分', () => {
    const html = plain(renderToString(<App />))
    expect(html).toContain('游玩声明')
    expect(html).toContain('手算 2^65536')
    expect(html).toContain('这份枯燥是刻意的')
    // 声明必须排在板块概览之前
    expect(html.indexOf('游玩声明')).toBeLessThan(html.indexOf('信号世界'))
  })

  it('首页：六个板块概览，规划中的关卡以坑位形式列出', () => {
    const html = plain(renderToString(<App />))
    expect(html).toContain('信号世界')
    expect(html).toContain('AI')
    expect(html).toContain('规划中的')
    expect(count(html, 'class="card')).toBe(7)
    expect(count(html, 'planned-chip')).toBeGreaterThan(30)
  })

  it('首页：AES 自检徽章显示与 FIPS-197 一致', () => {
    const html = plain(renderToString(<App />))
    expect(html).toContain('与 FIPS-197 附录 B 一致')
  })

  it('A0：矩阵 16 格全空，进度从 0 开始', () => {
    const html = plain(renderToString(<A0Level onExit={() => {}} />))
    expect(html).toContain('成为字节')
    expect(count(html, 'cell-empty')).toBe(16)
    expect(html).toContain('0/16')
    expect(count(html, 'buffer-byte')).toBe(16)
  })

  it('A5：四个阶段、轮密钥、S-box 表都渲染出来', () => {
    const html = plain(renderToString(<A5Level onExit={() => {}} />))
    expect(html).toContain('SubBytes')
    expect(html).toContain('ShiftRows')
    expect(html).toContain('MixColumns')
    expect(html).toContain('AddRoundKey')
    expect(html).toContain('0/40')
    expect(countMatches(html, /class="sbox-cell/g)).toBe(256)
    // 起点三件套：明文 / 轮密钥 0 / 起点
    expect(html).toContain('起点 = 明文 ⊕ 轮密钥 0')
  })

  it('A1：蓝图、任务卡、代数推导都在', () => {
    const html = plain(renderToString(<A1Level onExit={() => {}} />))
    expect(html).toContain('GF(2⁸) 实验室')
    expect(html).toContain('机器蓝图')
    expect(html).toContain('你在这一层')
    expect(html).toContain('为什么是这两种运算')
    expect(html).toContain('第 1 / 6 题')
    expect(count(html, 'bitxor-row')).toBeGreaterThanOrEqual(3)
  })

  it('A2：推导任务卡与蓝图高亮在第 4 层', () => {
    const html = plain(renderToString(<A2Level onExit={() => {}} />))
    expect(html).toContain('从零推导 S-box')
    expect(html).toContain('求逆元')
    expect(html).toContain('0/8')
    // 求逆阶段要能看到 3^k 表
    expect(count(html, 'power-cell')).toBeGreaterThan(200)
  })

  it('A4：密钥扩展停在 w4 的 RotWord，轮密钥表显示种子', () => {
    const html = plain(renderToString(<A4Level onExit={() => {}} />))
    expect(html).toContain('密钥扩展')
    expect(html).toContain('RotWord')
    expect(html).toContain('4/44')
    expect(html).toContain('种子')
    // 蓝图第 5 层是密钥扩展，且被高亮
    expect(html).toContain('w[i] = w[i−4] ⊕ g(w[i−1])')
  })

  it('A3：输入提示与 256 格表', () => {
    const html = plain(renderToString(<A3Level onExit={() => {}} />))
    expect(html).toContain('查表训练')
    expect(html).toContain('0/10')
    expect(countMatches(html, /class="sbox-cell/g)).toBe(256)
    expect(html).toContain('prompt-value')
  })

  it('A6：十轮从初始轮密钥加开始，共 41 步', () => {
    const html = plain(renderToString(<A6Level onExit={() => {}} />))
    expect(html).toContain('十轮')
    expect(html).toContain('AddRoundKey')
    expect(html).toContain('0/41')
    expect(html).toContain('轮密钥 0')
    // 十轮的圆点条
    expect(count(html, 'round-dot')).toBe(10)
  })

  it('A7：先出解密顺序谜题，四个空位 + 四个候选', () => {
    const html = plain(renderToString(<A7Level onExit={() => {}} />))
    expect(html).toContain('解密')
    expect(html).toContain('排出解密顺序')
    expect(html).toContain('InvMixColumns')
    expect(count(html, 'order-slot')).toBe(4)
    expect(count(html, 'order-palette')).toBe(1)
    // 还没进入逆运算阶段，状态矩阵不该出现
    expect(html).toContain('0/11')
  })

  it('S0/S2/S6：信号世界能渲染，且波形图真的画出来了', () => {
    const s0 = plain(renderToString(<S0Level onExit={() => {}} />))
    expect(s0).toContain('周期与采样率')
    expect(count(s0, 'wave-line')).toBe(1)

    const s2 = plain(renderToString(<S2Level onExit={() => {}} />))
    expect(s2).toContain('采样与混叠')
    expect(s2).toContain('0/4')
    // 混叠的图是可数的：40 个采样点连成一条线
    expect(count(s2, 'wave-line')).toBe(1)
    expect(count(s2, ',')).toBeGreaterThan(29)

    const s6 = plain(renderToString(<S6Level onExit={() => {}} />))
    expect(s6).toContain('蝶形与 FFT')
    expect(s6).toContain('0/5')
  })

  it('P0/P1/P4：LCG、Xorshift、CSPRNG 都能渲染', () => {
    const p0 = plain(renderToString(<P0Level onExit={() => {}} />))
    expect(p0).toContain('LCG')
    expect(p0).toContain('0/4')

    const p1 = plain(renderToString(<P1Level onExit={() => {}} />))
    expect(p1).toContain('Xorshift')
    expect(p1).toContain('0/4')

    const p4 = plain(renderToString(<P4Level onExit={() => {}} />))
    expect(p4).toContain('CSPRNG')
    expect(p4).toContain('0/3')
  })

  it('C0/C1/C2/C3/C4：五关都能渲染', () => {
    const c0 = plain(renderToString(<C0Level onExit={() => {}} />))
    expect(c0).toContain('装配状态')
    expect(c0).toContain('0/4')

    const c1 = plain(renderToString(<C1Level onExit={() => {}} />))
    expect(c1).toContain('Quarter Round')
    expect(c1).toContain('0/12')

    const c2 = plain(renderToString(<C2Level onExit={() => {}} />))
    expect(c2).toContain('对角轮')
    expect(count(c2, 'chacha-cell')).toBe(16)

    const c3 = plain(renderToString(<C3Level onExit={() => {}} />))
    expect(c3).toContain('加回原状')
    expect(c3).toContain('0/4')

    const c4 = plain(renderToString(<C4Level onExit={() => {}} />))
    expect(c4).toContain('ARX vs S-box')
    expect(c4).toContain('0/3')
  })

  it('A9：考试开头是第 1 题，参考资料可查', () => {
    const html = plain(renderToString(<A9Level onExit={() => {}} />))
    expect(html).toContain('考试')
    expect(html).toContain('0/8')
    expect(html).toContain('参考资料')
    expect(html).toContain('交卷')
  })

  it('A8：一进来就是手动接块，图与接线图同时可见', () => {
    const html = plain(renderToString(<A8Level onExit={() => {}} />))
    expect(html).toContain('分组模式')
    expect(html).toContain('ECB · 每块各干各的')
    expect(html).toContain('第 0 块')
    expect(html).toContain('原样送进 AES')
    expect(html).toContain('0/16')
    // 图从一开始就在：16×16 = 256 个像素，且当前块高亮
    expect(count(html, 'img-pixel')).toBe(256)
    expect(count(html, 'is-current')).toBeGreaterThanOrEqual(16)
    expect(html).toContain('rgb(214, 214, 214)')
    expect(html).toContain('rgb(34, 34, 34)')
    // 接线图也在
    expect(html).toContain('flow-box')
  })
})

function plain(html: string): string {
  return html.replace(/<!-- -->/g, '')
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1
}

function countMatches(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0
}
