import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import App, { nextScreenOf } from '../src/App'
import type { SignalState } from '../src/chapters/signal/common'
import { s0Continuous } from '../src/chapters/signal/s0-continuous'
import { s2Quantize } from '../src/chapters/signal/s2-quantize'
import { s3Convolution } from '../src/chapters/signal/s3-convolution'
import { s4Filter } from '../src/chapters/signal/s4-filter'
import { s5Fft } from '../src/chapters/signal/s5-fft'
import { s6Cepstrum } from '../src/chapters/signal/s6-cepstrum'
import { s8Chain } from '../src/chapters/signal/s8-chain'
import type { Machine, Op } from '../src/core/machine'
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
import {
  B0Level,
  B1Level,
  B2Level,
  R0Level,
  R1Level,
  R2Level,
  T0Level,
  T1Level,
  T2Level,
  T3Level,
} from '../src/ui/AiLevels'
import { E0Level, E1Level, E2Level, E3Level, E4Level, E5Level, E6Level } from '../src/ui/EccLevels'
import {
  C0Level,
  C1Level,
  C2Level,
  C3Level,
  C4Level,
  P0Level,
  P1Level,
  P2Level,
  P3Level,
  P4Level,
} from '../src/ui/LabLevels'
import { L0Level, L1Level, L2Level, L3Level } from '../src/ui/LangLevels'
import { N0Level, N1Level, N2Level, N3Level, N4Level } from '../src/ui/NetLevels'
import { LevelNavContext } from '../src/ui/nav'
import {
  M0Level,
  M1Level,
  M2Level,
  M3Level,
  M4Level,
  M5Level,
  M6Level,
  M7Level,
} from '../src/ui/RecLevels'
import {
  S0Level,
  S1Level,
  S2Level,
  S3Level,
  S4Level,
  S5Level,
  S6Level,
  S7Level,
  S8Level,
} from '../src/ui/SignalLevels'
import { V0Level, V1Level, V2Level, V3Level, V4Level } from '../src/ui/SpeechLevels'
import { K0Level, K1Level, K2Level, K3Level } from '../src/ui/SysLevels'
import { Recap } from '../src/ui/shared'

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

  it('首页：板块可点选，一次只显示一个板块的关卡；关卡卡片带主题封面', () => {
    const html = plain(renderToString(<App />))
    expect(html).toContain('信号世界')
    expect(html).toContain('语音处理')
    expect(html).toContain('5 / 5 可玩')
    expect(html).toContain('AI')
    expect(html).toContain('关卡全览')
    expect(html).toContain('board-panel')
    expect(count(html, 'class="card')).toBe(8)
    // 默认只显示被选中的密码学板块的关卡，不把全部关卡堆在一起
    expect(html).toContain('成为字节')
    expect(html).not.toContain('采样与混叠')
    // 封面：主题名 + 板块属性
    expect(html).toContain('level-cover')
    expect(html).toContain('level-cover-theme')
    expect(count(html, 'data-board="crypto"')).toBeGreaterThanOrEqual(20)
    // 规划中的关卡以坑位列在板块面板里（全部 72 关已实现，没有坑位）
    expect(count(html, 'class="planned-chip"')).toBe(0)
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

  it('A1：逐位运算单元，寄存器与位线可见，可授权代做', () => {
    const html = plain(renderToString(<A1Level onExit={() => {}} />))
    expect(html).toContain('GF(2⁸) 逐位运算单元')
    expect(html).toContain('寄存器 a')
    expect(html).toContain('进位 carry')
    expect(html).toContain('0/45')
    expect(html).toContain('授权机器代做剩余')
    expect(count(html, 'bitlane-row')).toBeGreaterThanOrEqual(3)
  })

  it('A2：S-box 生成流水线，256 格表从空开始逐格填', () => {
    const html = plain(renderToString(<A2Level onExit={() => {}} />))
    expect(html).toContain('S-box 生成流水线')
    expect(html).toContain('求逆')
    expect(html).toContain('0/1536')
    expect(html).toContain('已生成')
    expect(countMatches(html, /class="sbox-cell/g)).toBe(256)
    expect(count(html, 'is-current')).toBeGreaterThanOrEqual(1)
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

  it('A3：SubBytes 查表执行器，256 格表可点，输出缓冲可见', () => {
    const html = plain(renderToString(<A3Level onExit={() => {}} />))
    expect(html).toContain('SubBytes 查表执行器')
    expect(html).toContain('0/64')
    expect(countMatches(html, /class="sbox-cell/g)).toBe(256)
    expect(html).toContain('输出缓冲')
    expect(html).toContain('字节游标')
  })

  it('A6：十轮从初始轮密钥加开始，共 40 步，无末轮选择题', () => {
    const html = plain(renderToString(<A6Level onExit={() => {}} />))
    expect(html).toContain('十轮')
    expect(html).toContain('AddRoundKey')
    expect(html).toContain('0/40')
    expect(html).toContain('轮密钥 0')
    expect(html).not.toContain('要不要列混合')
    // 十轮的圆点条
    expect(count(html, 'round-dot')).toBe(10)
  })

  it('A7：解密执行单元，直接开始逆运算，没有顺序谜题', () => {
    const html = plain(renderToString(<A7Level onExit={() => {}} />))
    expect(html).toContain('解密执行单元')
    expect(html).toContain('InvMixColumns')
    expect(html).not.toContain('排出解密顺序')
    expect(count(html, 'order-slot')).toBe(0)
    expect(html).toContain('0/8')
  })

  it('S0–S8：信号世界九关都能渲染，而且第一屏就是可操作的机器', () => {
    const s0 = plain(renderToString(<S0Level onExit={() => {}} />))
    expect(s0).toContain('连续信号')
    expect(s0).toContain('你是一台函数求值器')
    expect(s0).toContain('描点 · 0/10')
    expect(count(s0, 'sig-scope-button')).toBe(1)
    expect(count(s0, 'sig-grid')).toBeGreaterThan(10)
    expect(s0).toContain('函数求值器')

    const s1 = plain(renderToString(<S1Level onExit={() => {}} />))
    expect(s1).toContain('采样与混叠')
    expect(s1).toContain('你是一个采样开关')
    expect(s1).toContain('采样开关 · 0/10')
    expect(s1).toContain('闭合开关')
    expect(count(s1, 'sig-scope')).toBeGreaterThanOrEqual(1)

    const s2 = plain(renderToString(<S2Level onExit={() => {}} />))
    expect(s2).toContain('量化与编码')
    expect(s2).toContain('你是一台 ADC')
    expect(s2).toContain('选中这一档')
    expect(s2).not.toContain('sig-level')
    expect(countMatches(s2, /class="sig-bit[ "]/g)).toBe(3)
    expect(s2).toContain('锁存')

    const s3 = plain(renderToString(<S3Level onExit={() => {}} />))
    expect(s3).toContain('卷积与相关')
    expect(s3).toContain('你是一台滑动乘加器')
    expect(s3).toContain('翻转 h')
    expect(countMatches(s3, /class="sig-delay-cell[ "]/g)).toBeGreaterThanOrEqual(2)
    expect(s3).toContain('写入输出')

    const s4 = plain(renderToString(<S4Level onExit={() => {}} />))
    expect(s4).toContain('滤波器')
    expect(s4).toContain('你是一台差分方程状态机')
    expect(s4).toContain('FIR')
    expect(countMatches(s4, /class="sig-delay-cell[ "]/g)).toBe(3)

    const s5 = plain(renderToString(<S5Level onExit={() => {}} />))
    expect(s5).toContain('DFT 与 FFT')
    expect(s5).toContain('你是一个蝶形运算单元')
    expect(s5).toContain('4 点 DFT')
    expect(count(s5, 'sig-plane-button')).toBe(1)
    expect(s5).toContain('W_4')

    const s6 = plain(renderToString(<S6Level onExit={() => {}} />))
    expect(s6).toContain('倒谱')
    expect(s6).toContain('你是一条变换链')
    expect(s6).toContain('搭变换链')
    expect(count(s6, 'sig-chain-node')).toBe(4)
    expect(s6).toContain('FFT')

    const s7 = plain(renderToString(<S7Level onExit={() => {}} />))
    expect(s7).toContain('调制与解调')
    expect(s7).toContain('你是一台混频器')
    expect(s7).toContain('载波')
    expect(count(s7, 'sig-spectrum')).toBeGreaterThanOrEqual(1)

    const s8 = plain(renderToString(<S8Level onExit={() => {}} />))
    expect(s8).toContain('综合信号链')
    expect(s8).toContain('你是整条链')
    expect(countMatches(s8, /class="sig-phase[ "]/g)).toBe(10)
    expect(s8).toContain('采样 64 点')
    expect(count(s8, 'sig-scope-button')).toBe(0)
  })

  it('V0–V4：语音处理子板块五关都能渲染，第一屏是手算输入', () => {
    const v0 = plain(renderToString(<V0Level onExit={() => {}} />))
    expect(v0).toContain('信号世界 · 语音处理 · V0')
    expect(v0).toContain('谐波与基频')
    expect(v0).toContain('你是一台谐波合成器的控制单元')
    expect(v0).toContain('基频 f0 / Hz')
    expect(v0).not.toContain('>查看<')

    const v1 = plain(renderToString(<V1Level onExit={() => {}} />))
    expect(v1).toContain('共振峰')
    expect(v1).toContain('二阶共振器')
    expect(v1).toContain('极点半径 r（小数）')
    expect(v1).toContain('余弦查表')

    const v2 = plain(renderToString(<V2Level onExit={() => {}} />))
    expect(v2).toContain('倒谱包络')
    expect(v2).toContain('同态解卷积')
    expect(v2).toContain('基音周期 T（样本数）')

    const v3 = plain(renderToString(<V3Level onExit={() => {}} />))
    expect(v3).toContain('Mel 滤波器组')
    expect(v3).toContain('把 1000 Hz 压到 Mel 刻度上')
    expect(v3).toContain('mel(1000)')

    const v4 = plain(renderToString(<V4Level onExit={() => {}} />))
    expect(v4).toContain('MFCC')
    expect(v4).toContain('把 8 个频带能量逐个取自然对数')
    expect(v4).toContain('能量 E[k]')
  })

  it('N0–N4：网络世界五关都能渲染，第一屏就是要手写的字段', () => {
    const n0 = plain(renderToString(<N0Level onExit={() => {}} />))
    expect(n0).toContain('网络世界 · N0')
    expect(n0).toContain('三次握手')
    expect(n0).toContain('你是一台 TCP 端点')
    expect(n0).toContain('第 1 / 4 段')
    expect(n0).toContain('flags（2 位十六进制）')

    const n1 = plain(renderToString(<N1Level onExit={() => {}} />))
    expect(n1).toContain('四次挥手')
    expect(n1).toContain('你是一台要关闭全双工连接的主机')
    expect(n1).toContain('第 1 / 5 段')

    const n2 = plain(renderToString(<N2Level onExit={() => {}} />))
    expect(n2).toContain('TLS 1.3')
    expect(n2).toContain('你是一台 TLS 客户端')
    expect(n2).toContain('写 ClientHello 记录头（5 字节）')
    expect(n2).toContain('显示下标')
    expect(n2).toContain('16 0303')

    const n3 = plain(renderToString(<N3Level onExit={() => {}} />))
    expect(n3).toContain('事件循环')
    expect(n3).toContain('你是一台 JS 引擎的调度器')
    expect(n3).toContain('已输出 0 /')

    const n4 = plain(renderToString(<N4Level onExit={() => {}} />))
    expect(n4).toContain('渲染流水线')
    expect(n4).toContain('你是一台浏览器渲染引擎')
    expect(n4).toContain('级联：算 5 条规则的特异性')
    expect(n4).toContain('胜出规则序号')
  })

  it('K0–K3：系统底层四关都能渲染，第一屏就是要手写的字段', () => {
    const k0 = plain(renderToString(<K0Level onExit={() => {}} />))
    expect(k0).toContain('系统底层 · K0')
    expect(k0).toContain('陷入内核')
    expect(k0).toContain('你是一颗要响应 int 0x80 的 CPU')
    expect(k0).toContain('查 IDT：算门地址')
    expect(k0).toContain('门地址（4 位十六进制）')

    const k1 = plain(renderToString(<K1Level onExit={() => {}} />))
    expect(k1).toContain('系统底层 · K1')
    expect(k1).toContain('五级流水线')
    expect(k1).toContain('你是一颗 5 级顺序流水线的控制单元')
    expect(k1).toContain('写出本拍 WB 退休的指令号与写回值')
    expect(k1).toContain('本拍退休指令号（空泡写 0）')

    const k2 = plain(renderToString(<K2Level onExit={() => {}} />))
    expect(k2).toContain('系统底层 · K2')
    expect(k2).toContain('冒险与转发')
    expect(k2).toContain('写本拍 EX 级指令号、转发后的 a/b、是否 stall')
    expect(k2).toContain('stall（0 或 1）')

    const k3 = plain(renderToString(<K3Level onExit={() => {}} />))
    expect(k3).toContain('系统底层 · K3')
    expect(k3).toContain('乱序执行')
    expect(k3).toContain('依赖检查：I2..I5 的第一个源寄存器由哪条指令产生')
    expect(k3).toContain('第一个源寄存器的 producer 编号')
  })

  it('L0–L3：形式语法四关都能渲染，第一屏就是要手写的字段', () => {
    const l0 = plain(renderToString(<L0Level onExit={() => {}} />))
    expect(l0).toContain('形式语法 · L0')
    expect(l0).toContain('子集构造')
    expect(l0).toContain('你是把 ε-NFA 确定化成 DFA 的子集构造器')
    expect(l0).toContain('NFA 状态')
    expect(l0).toContain('开始状态的 ε-闭包')

    const l1 = plain(renderToString(<L1Level onExit={() => {}} />))
    expect(l1).toContain('形式语法 · L1')
    expect(l1).toContain('下推自动机')
    expect(l1).toContain('你是识别 a^k b^k 的 PDA 栈控制器')
    expect(l1).toContain('压 A')
    expect(l1).toContain('最左推导的产生式编号')

    const l2 = plain(renderToString(<L2Level onExit={() => {}} />))
    expect(l2).toContain('形式语法 · L2')
    expect(l2).toContain('SLR 分析表')
    expect(l2).toContain('你是 LR 分析器的驱动程序')
    expect(l2).toContain('GOTO E')
    expect(l2).toContain('动作编码')

    const l3 = plain(renderToString(<L3Level onExit={() => {}} />))
    expect(l3).toContain('形式语法 · L3')
    expect(l3).toContain('表达式解释器')
    expect(l3).toContain('第 1 段 · 词法：把表达式切成 token 流（多位数不能拆开）')
    expect(l3).toContain('token 流')
  })

  it('M0–M7：推荐算法八关都能渲染，第一屏就是要手写的字段', () => {
    const m0 = plain(renderToString(<M0Level onExit={() => {}} />))
    expect(m0).toContain('推荐算法 · M0')
    expect(m0).toContain('相似度')
    expect(m0).toContain('把余弦与 Jaccard 拆成整数部件')
    expect(m0).toContain('点积')

    const m1 = plain(renderToString(<M1Level onExit={() => {}} />))
    expect(m1).toContain('推荐算法 · M1')
    expect(m1).toContain('用户协同过滤')
    expect(m1).toContain('邻居用户编号')

    const m2 = plain(renderToString(<M2Level onExit={() => {}} />))
    expect(m2).toContain('推荐算法 · M2')
    expect(m2).toContain('物品协同过滤')
    expect(m2).toContain('邻居物品编号')

    const m3 = plain(renderToString(<M3Level onExit={() => {}} />))
    expect(m3).toContain('推荐算法 · M3')
    expect(m3).toContain('矩阵分解')
    expect(m3).toContain('只会点积的预测器')

    const m4 = plain(renderToString(<M4Level onExit={() => {}} />))
    expect(m4).toContain('推荐算法 · M4')
    expect(m4).toContain('梯度下降')
    expect(m4).toContain('误差 e = r − p·q')

    const m5 = plain(renderToString(<M5Level onExit={() => {}} />))
    expect(m5).toContain('推荐算法 · M5')
    expect(m5).toContain('BPR')
    expect(m5).toContain('正样本要排在负样本前面')
    expect(m5).toContain('σ(x)')

    const m6 = plain(renderToString(<M6Level onExit={() => {}} />))
    expect(m6).toContain('推荐算法 · M6')
    expect(m6).toContain('NDCG')
    expect(m6).toContain('log2(k+1)')

    const m7 = plain(renderToString(<M7Level onExit={() => {}} />))
    expect(m7).toContain('推荐算法 · M7')
    expect(m7).toContain('工程陷阱')
    expect(m7).toContain('全库平均分')
    expect(m7).toContain('反馈循环')
  })

  it('AI 十关（T0–T3 / B0–B2 / R0–R2）都能渲染', () => {
    const t0 = plain(renderToString(<T0Level onExit={() => {}} />))
    expect(t0).toContain('AI · T0')
    expect(t0).toContain('点积与相似度')
    expect(t0).toContain('q·k0')

    const t1 = plain(renderToString(<T1Level onExit={() => {}} />))
    expect(t1).toContain('AI · T1')
    expect(t1).toContain('单头注意力')
    expect(t1).toContain('e^0=1')

    const t2 = plain(renderToString(<T2Level onExit={() => {}} />))
    expect(t2).toContain('AI · T2')
    expect(t2).toContain('多头与位置编码')
    expect(t2).toContain('sin(1)=0.841')

    const t3 = plain(renderToString(<T3Level onExit={() => {}} />))
    expect(t3).toContain('AI · T3')
    expect(t3).toContain('一层前向')
    expect(t3).toContain('LayerNorm')

    const b0 = plain(renderToString(<B0Level onExit={() => {}} />))
    expect(b0).toContain('AI · B0')
    expect(b0).toContain('单神经元')
    expect(b0).toContain('σ(0)=0.5')

    const b1 = plain(renderToString(<B1Level onExit={() => {}} />))
    expect(b1).toContain('AI · B1')
    expect(b1).toContain('两层网络')
    expect(b1).toContain('ReLU')

    const b2 = plain(renderToString(<B2Level onExit={() => {}} />))
    expect(b2).toContain('AI · B2')
    expect(b2).toContain('优化器')
    expect(b2).toContain('偏修正 ROM')

    const r0 = plain(renderToString(<R0Level onExit={() => {}} />))
    expect(r0).toContain('AI · R0')
    expect(r0).toContain('马尔可夫决策')
    expect(r0).toContain('折扣回报')

    const r1 = plain(renderToString(<R1Level onExit={() => {}} />))
    expect(r1).toContain('AI · R1')
    expect(r1).toContain('Q-learning')
    expect(r1).toContain('s3（终局）')

    const r2 = plain(renderToString(<R2Level onExit={() => {}} />))
    expect(r2).toContain('AI · R2')
    expect(r2).toContain('策略梯度')
    expect(r2).toContain('e^2=7.389')
  })

  it('椭圆曲线七关（E0–E6）都能渲染', () => {
    const e0 = plain(renderToString(<E0Level onExit={() => {}} />))
    expect(e0).toContain('椭圆曲线 · E0')
    expect(e0).toContain('曲线上的点加法')
    expect(e0).toContain('y² = x³')

    const e1 = plain(renderToString(<E1Level onExit={() => {}} />))
    expect(e1).toContain('椭圆曲线 · E1')
    expect(e1).toContain('有限域上的点集')
    expect(e1).toContain('平方剩余')

    const e2 = plain(renderToString(<E2Level onExit={() => {}} />))
    expect(e2).toContain('椭圆曲线 · E2')
    expect(e2).toContain('点加与倍点')
    expect(e2).toContain('模 17 逆元表')

    const e3 = plain(renderToString(<E3Level onExit={() => {}} />))
    expect(e3).toContain('椭圆曲线 · E3')
    expect(e3).toContain('标量乘法')
    expect(e3).toContain('double-and-add')

    const e4 = plain(renderToString(<E4Level onExit={() => {}} />))
    expect(e4).toContain('椭圆曲线 · E4')
    expect(e4).toContain('ECDH')
    expect(e4).toContain('Alice a')

    const e5 = plain(renderToString(<E5Level onExit={() => {}} />))
    expect(e5).toContain('椭圆曲线 · E5')
    expect(e5).toContain('ECDSA')
    expect(e5).toContain('s⁻¹')

    const e6 = plain(renderToString(<E6Level onExit={() => {}} />))
    expect(e6).toContain('椭圆曲线 · E6')
    expect(e6).toContain('曲线陷阱')
    expect(e6).toContain('nonce 重用')
  })

  it('信号关卡的后半段（编码、相关、调系数、蝶形、倒谱、综合链）也能渲染', () => {
    const restoreS2 = withSignalState(s2Quantize, (state) => state.phase === 1)
    try {
      const html = plain(renderToString(<S2Level onExit={() => {}} />))
      expect(html).toContain('把档位编号写成二进制码')
      expect(html).toContain('锁存')
    } finally {
      restoreS2()
    }

    const restoreS3 = withSignalState(s3Convolution, (state) => state.phase === 2)
    try {
      const html = plain(renderToString(<S3Level onExit={() => {}} />))
      expect(html).toContain('相关不翻转 h；窗口直接滑过 x')
      expect(html).toContain('y[0] 你算出的和')
      expect(html).not.toContain('切到相关模式')
    } finally {
      restoreS3()
    }

    const restoreS4 = withSignalState(s4Filter, (state) => state.phase === 2)
    try {
      const html = plain(renderToString(<S4Level onExit={() => {}} />))
      expect(html).toContain('fs/4 的增益正好是 DC 的一半')
      expect(count(html, 'sig-scope')).toBeGreaterThanOrEqual(1)
    } finally {
      restoreS4()
    }

    const restoreS5 = withSignalState(s5Fft, (state) => state.phase === 1 && state.reversed)
    try {
      const html = plain(renderToString(<S5Level onExit={() => {}} />))
      expect(html).toContain('一个复数乘加，两个输出')
      expect(countMatches(html, /class="sig-butterfly[ "]/g)).toBe(1)
      expect(html).toContain('W_2')
    } finally {
      restoreS5()
    }

    const restoreS6 = withSignalState(s6Cepstrum, (state) => state.phase === 1)
    try {
      const html = plain(renderToString(<S6Level onExit={() => {}} />))
      expect(html).toContain('第一个明显的周期峰')
      expect(count(html, 'sig-scope-button')).toBe(1)
    } finally {
      restoreS6()
    }

    const restoreS8Filter = withSignalState(s8Chain, (state) => state.phase === 2)
    try {
      const html = plain(renderToString(<S8Level onExit={() => {}} />))
      expect(html).toContain('截止频率')
      expect(count(html, 'sig-spectrum-pair')).toBe(1)
    } finally {
      restoreS8Filter()
    }

    const restoreS8Peak = withSignalState(s8Chain, (state) => state.phase === 7)
    try {
      const html = plain(renderToString(<S8Level onExit={() => {}} />))
      expect(html).toContain('quefrency（样本）')
      expect(count(html, 'sig-scope-button')).toBe(1)
    } finally {
      restoreS8Peak()
    }
  })

  it('信号关卡最后一段是逆回放，不是三选一的可逆性问答', () => {
    const restoreReady = withSignalState(s0Continuous, (state) => state.phase === 3)
    try {
      const html = plain(renderToString(<S0Level onExit={() => {}} />))
      expect(html).toContain('把输出送回输入，跑一遍逆运算')
      expect(html).toContain('逆回放')
      expect(html).not.toContain('能，精确重建')
      expect(html).not.toContain('部分能')
    } finally {
      restoreReady()
    }

    const restoreProbed = withSignalState(s0Continuous, (state) => state.finished)
    try {
      const html = plain(renderToString(<S0Level onExit={() => {}} />))
      expect(html).toContain('逆回放实测')
      expect(html).toContain('不可逆')
      expect(html).toContain('残差')
    } finally {
      restoreProbed()
    }
  })

  it('P0–P4：五台随机数机器都能渲染', () => {
    const p0 = plain(renderToString(<P0Level onExit={() => {}} />))
    expect(p0).toContain('LCG')
    expect(p0).toContain('时钟 0 / 16')

    const p1 = plain(renderToString(<P1Level onExit={() => {}} />))
    expect(p1).toContain('Xorshift')
    expect(p1).toContain('级 0 / 12')

    const p2 = plain(renderToString(<P2Level onExit={() => {}} />))
    expect(p2).toContain('PCG')
    expect(p2).toContain('时钟 0 / 8')

    const p3 = plain(renderToString(<P3Level onExit={() => {}} />))
    expect(p3).toContain('MT19937')
    expect(p3).toContain('tempering 1 / 4')

    const p4 = plain(renderToString(<P4Level onExit={() => {}} />))
    expect(p4).toContain('CSPRNG')
    expect(p4).toContain('输出 0 块')
  })

  it('C0/C1/C2/C3/C4：五关都能渲染', () => {
    const c0 = plain(renderToString(<C0Level onExit={() => {}} />))
    expect(c0).toContain('装配状态')
    expect(c0).toContain('槽位 c0 / c15')

    const c1 = plain(renderToString(<C1Level onExit={() => {}} />))
    expect(c1).toContain('Quarter Round')
    expect(c1).toContain('微操作 1 / 12')

    const c2 = plain(renderToString(<C2Level onExit={() => {}} />))
    expect(c2).toContain('双轮')
    expect(count(c2, 'lab-word-cell')).toBe(16)

    const c3 = plain(renderToString(<C3Level onExit={() => {}} />))
    expect(c3).toContain('加回原状')
    expect(c3).toContain('加回 0 / 16')

    const c4 = plain(renderToString(<C4Level onExit={() => {}} />))
    expect(c4).toContain('ARX vs S-box')
    expect(c4).toContain('查表 0 / 16')
  })

  it('A9：无提示全加密机，40 层逐字节执行，无考试与选项', () => {
    const html = plain(renderToString(<A9Level onExit={() => {}} />))
    expect(html).toContain('无提示全加密机')
    expect(html).toContain('0/40')
    expect(html).toContain('16 个输出字节')
    expect(html).toContain('授权机器代做剩余 40 层')
    expect(html).not.toContain('考试')
  })

  it('A8：一进来就是手动接块，图与接线图同时可见', () => {
    const html = plain(renderToString(<A8Level onExit={() => {}} />))
    expect(html).toContain('分组模式执行台')
    expect(html).toContain('ECB · 每块各干各的')
    expect(html).toContain('第 0 块')
    expect(html).toContain('原样送进 AES')
    expect(html).toContain('0/44')
    // 图从一开始就在：16×16 = 256 个像素，且当前块高亮
    expect(count(html, 'img-pixel')).toBe(256)
    expect(count(html, 'is-current')).toBeGreaterThanOrEqual(16)
    expect(html).toContain('rgb(214, 214, 214)')
    expect(html).toContain('rgb(34, 34, 34)')
    // 接线图也在
    expect(html).toContain('flow-box')
  })

  it('P 章：不再有「一按就替玩家算完」的按钮，要自己填 32 位结果', () => {
    const p0 = plain(renderToString(<P0Level onExit={() => {}} />))
    expect(p0).toContain('下一拍的 x（自己乘、自己截断）')
    expect(p0).not.toContain('拨一个时钟')

    const p1 = plain(renderToString(<P1Level onExit={() => {}} />))
    expect(p1).toContain('这一级之后的 32 位值')
    expect(p1).not.toContain('逆运算 × 4')

    const p2 = plain(renderToString(<P2Level onExit={() => {}} />))
    expect(p2).toContain('之后的值')
    expect(p2).not.toContain('执行 advance')

    const p4 = plain(renderToString(<P4Level onExit={() => {}} />))
    expect(p4).toContain('授权机器 generate')
    expect(p4).not.toContain('>执行下一条')
  })

  it('A0 / A5：不替玩家把答案标出来', () => {
    const a0 = plain(renderToString(<A0Level onExit={() => {}} />))
    expect(a0).toContain('默认是关的')

    const a5 = plain(renderToString(<A5Level onExit={() => {}} />))
    expect(a5).not.toContain('引导模式')
    expect(a5).not.toContain('sbox-hit')
  })

  it('信号章：S1 采样要手填（带 18° 正弦表），S8 阶段标明授权机器代做', () => {
    const s1 = plain(renderToString(<S1Level onExit={() => {}} />))
    expect(s1).toContain('18° 正弦表')
    expect(s1).toContain('开关闭合，记录')
    expect(s1).not.toContain('拟合残差')

    const s8 = plain(renderToString(<S8Level onExit={() => {}} />))
    expect(s8).toContain('授权机器采样 64 点（记 1 次代做）')
  })

  it('通关复盘带「回主页」和「下一关」，下一关由 App 的关卡顺序算出来', () => {
    const html = plain(
      renderToString(
        <LevelNavContext.Provider
          value={{ home: () => {}, next: () => {}, nextLabel: 'A1 GF(2⁸) 实验室' }}
        >
          <Recap rows={[{ label: '错误次数', value: '0' }]} onReplay={() => {}} onNew={() => {}} />
        </LevelNavContext.Provider>,
      ),
    )
    expect(html).toContain('回主页')
    expect(html).toContain('下一关 · A1 GF(2⁸) 实验室')

    const bare = plain(renderToString(<Recap rows={[]} onReplay={() => {}} onNew={() => {}} />))
    expect(bare).not.toContain('回主页')

    expect(nextScreenOf('a0')).toEqual({ screen: 'a1', label: 'A1 GF(2⁸) 实验室' })
    expect(nextScreenOf('s8')).toEqual({ screen: 'v0', label: 'V0 谐波与基频' })
    expect(nextScreenOf('v4')).toEqual({ screen: 'n0', label: 'N0 三次握手' })
    expect(nextScreenOf('n4')).toEqual({ screen: 'k0', label: 'K0 陷入内核' })
    expect(nextScreenOf('k3')).toEqual({ screen: 'l0', label: 'L0 子集构造' })
    expect(nextScreenOf('l3')).toEqual({ screen: 'm0', label: 'M0 相似度' })
    expect(nextScreenOf('m7')).toEqual({ screen: 't0', label: 'T0 点积与相似度' })
    expect(nextScreenOf('t3')).toEqual({ screen: 'b0', label: 'B0 单神经元' })
    expect(nextScreenOf('b2')).toEqual({ screen: 'r0', label: 'R0 马尔可夫决策' })
    expect(nextScreenOf('r2')).toEqual({ screen: 'e0', label: 'E0 曲线上的点加法' })
    expect(nextScreenOf('e6')).toBeNull()
  })
})

function plain(html: string): string {
  return html.replace(/<!-- -->/g, '')
}

/**
 * 渲染测试只能从初始状态开始，但很多关卡的关键操作在第二、第三段。
 * 这里临时替换 machine.init，用 expected 把状态推进到目标阶段，渲染完再还原。
 * 它不替代交互测试，只保证"后半段的 JSX 不会炸"。
 */
function withSignalState<S extends SignalState, O extends Op>(
  machine: Machine<S, O, void>,
  predicate: (state: S) => boolean,
): () => void {
  const original = machine.init
  machine.init = (seed, assist) => {
    let state = original(seed, assist)
    for (let step = 0; step < 200; step++) {
      if (predicate(state)) break
      if (machine.status(state) !== 'running') break
      const op = machine.expected(state)
      if (op === null) break
      const result = machine.step(state, op)
      if (!result.ok) break
      state = result.state
    }
    return state
  }
  return () => {
    machine.init = original
  }
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1
}

function countMatches(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0
}
