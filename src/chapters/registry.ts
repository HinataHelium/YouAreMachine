/**
 * 关卡注册表。UI 只认这里，加关卡不用改外壳。
 *
 * 每条都带 board 字段，首页按板块聚合。
 * ready 为 true 才可点；其余是"留坑"，只在规划区里露个名字。
 */

import { SIGNAL_LEVELS } from './signal'
import { SPEECH_LEVELS } from './speech'

export type BoardId = 'crypto' | 'net' | 'sys' | 'lang' | 'signal' | 'speech' | 'ai' | 'rec'

export interface Board {
  readonly id: BoardId
  readonly name: string
  readonly detail: string
  /** 子板块挂靠的主板块；主板块本身不设 */
  readonly parent?: BoardId
}

export const BOARDS: readonly Board[] = [
  { id: 'crypto', name: '密码学', detail: 'AES · ChaCha20 · 椭圆曲线 · PRNG' },
  { id: 'net', name: '网络世界', detail: '握手 · TLS · 事件循环' },
  { id: 'sys', name: '系统底层', detail: '内核态 · 流水线 · ROB' },
  { id: 'lang', name: '形式语法', detail: '文法 · AST · 编译器' },
  { id: 'signal', name: '信号世界', detail: '连续信号 · 采样 · FFT · 滤波器 · 倒谱' },
  {
    id: 'speech',
    name: '语音处理',
    detail: '谐波 · 共振峰 · 倒谱包络 · MFCC',
    parent: 'signal',
  },
  { id: 'ai', name: 'AI', detail: '注意力 · 反向传播 · 强化学习' },
  { id: 'rec', name: '推荐算法', detail: '协同过滤 · 矩阵分解 · 排序 · 评估' },
]

export interface LevelEntry {
  readonly id: string
  readonly board: BoardId
  readonly code: string
  readonly title: string
  readonly tagline: string
  readonly minutes: number
  readonly ready: boolean
}

export const LEVELS: readonly LevelEntry[] = [
  // ---- 密码学 · AES ----
  {
    id: 'a0',
    board: 'crypto',
    code: 'A0',
    title: '成为字节',
    tagline: '16 个字节按列主序塞进 4×4 矩阵',
    minutes: 3,
    ready: true,
  },
  {
    id: 'a1',
    board: 'crypto',
    code: 'A1',
    title: 'GF(2⁸) 实验室',
    tagline: 'xtime、有限域乘法、求逆',
    minutes: 10,
    ready: true,
  },
  {
    id: 'a2',
    board: 'crypto',
    code: 'A2',
    title: '从零推导 S-box',
    tagline: '逆元 + 仿射变换，点亮 256 格',
    minutes: 25,
    ready: true,
  },
  {
    id: 'a3',
    board: 'crypto',
    code: 'A3',
    title: '查表',
    tagline: '16×16 定位训练',
    minutes: 5,
    ready: true,
  },
  {
    id: 'a4',
    board: 'crypto',
    code: 'A4',
    title: '密钥扩展',
    tagline: '44 个字与依赖图',
    minutes: 15,
    ready: true,
  },
  {
    id: 'a5',
    board: 'crypto',
    code: 'A5',
    title: '一轮',
    tagline: 'SubBytes → ShiftRows → MixColumns → AddRoundKey',
    minutes: 12,
    ready: true,
  },
  {
    id: 'a6',
    board: 'crypto',
    code: 'A6',
    title: '十轮',
    tagline: '完整加密，末轮没有列混合',
    minutes: 25,
    ready: true,
  },
  {
    id: 'a7',
    board: 'crypto',
    code: 'A7',
    title: '解密',
    tagline: '逆操作与等价逆密码',
    minutes: 20,
    ready: true,
  },
  {
    id: 'a8',
    board: 'crypto',
    code: 'A8',
    title: '分组模式',
    tagline: 'ECB / CBC / CTR',
    minutes: 15,
    ready: true,
  },
  {
    id: 'a9',
    board: 'crypto',
    code: 'A9',
    title: '无提示全加密机',
    tagline: '40 层逐字节执行 · 无提示 · 代做记账',
    minutes: 25,
    ready: true,
  },

  // ---- 密码学 · ChaCha20 ----
  {
    id: 'c0',
    board: 'crypto',
    code: 'C0',
    title: '装配状态',
    tagline: '常量 + 密钥 + 计数器 + nonce',
    minutes: 6,
    ready: true,
  },
  {
    id: 'c1',
    board: 'crypto',
    code: 'C1',
    title: 'Quarter Round',
    tagline: '加减与旋转，没有一张表',
    minutes: 12,
    ready: true,
  },
  {
    id: 'c2',
    board: 'crypto',
    code: 'C2',
    title: '双轮',
    tagline: '列轮 + 对角轮',
    minutes: 10,
    ready: true,
  },
  {
    id: 'c3',
    board: 'crypto',
    code: 'C3',
    title: '加回原状',
    tagline: '为什么末步必须加回初始状态',
    minutes: 8,
    ready: true,
  },
  {
    id: 'c4',
    board: 'crypto',
    code: 'C4',
    title: 'ARX vs S-box',
    tagline: '查表换速度的代价',
    minutes: 10,
    ready: true,
  },

  // ---- 密码学 · 椭圆曲线 ----
  {
    id: 'e0',
    board: 'crypto',
    code: 'E0',
    title: '曲线上的点加法',
    tagline: '弦交第三点，再关于 x 轴反射',
    minutes: 10,
    ready: false,
  },
  {
    id: 'e1',
    board: 'crypto',
    code: 'E1',
    title: '有限域上的点集',
    tagline: '曲线变成一堆散点',
    minutes: 12,
    ready: false,
  },
  {
    id: 'e2',
    board: 'crypto',
    code: 'E2',
    title: '点加与倍点',
    tagline: 'mod p 手算斜率公式',
    minutes: 15,
    ready: false,
  },
  {
    id: 'e3',
    board: 'crypto',
    code: 'E3',
    title: '标量乘法',
    tagline: 'double-and-add，每一位决定加不加',
    minutes: 15,
    ready: false,
  },
  {
    id: 'e4',
    board: 'crypto',
    code: 'E4',
    title: 'ECDH',
    tagline: '双方各自算出同一个点',
    minutes: 12,
    ready: false,
  },
  {
    id: 'e5',
    board: 'crypto',
    code: 'E5',
    title: 'ECDSA',
    tagline: '签名不是加密',
    minutes: 15,
    ready: false,
  },
  {
    id: 'e6',
    board: 'crypto',
    code: 'E6',
    title: '曲线陷阱',
    tagline: 'nonce 重用 · 无效曲线 · 小子群',
    minutes: 15,
    ready: false,
  },

  // ---- 密码学 · PRNG ----
  {
    id: 'p0',
    board: 'crypto',
    code: 'P0',
    title: 'LCG',
    tagline: '一行公式的伪随机，低位很差',
    minutes: 8,
    ready: true,
  },
  {
    id: 'p1',
    board: 'crypto',
    code: 'P1',
    title: 'Xorshift',
    tagline: '三次移位异或',
    minutes: 10,
    ready: true,
  },
  {
    id: 'p2',
    board: 'crypto',
    code: 'P2',
    title: 'PCG / xoroshiro',
    tagline: '输出函数与多字状态',
    minutes: 12,
    ready: true,
  },
  {
    id: 'p3',
    board: 'crypto',
    code: 'P3',
    title: 'MT19937',
    tagline: '624 个字，tempering 之后还是可预测',
    minutes: 18,
    ready: true,
  },
  {
    id: 'p4',
    board: 'crypto',
    code: 'P4',
    title: 'CSPRNG',
    tagline: '熵池、fork 安全、ChaCha20 做 DRBG',
    minutes: 12,
    ready: true,
  },

  // ---- 网络世界 ----
  {
    id: 'n0',
    board: 'net',
    code: 'N0',
    title: '三次握手',
    tagline: 'flag 与 seq 由你决定',
    minutes: 10,
    ready: false,
  },
  {
    id: 'n1',
    board: 'net',
    code: 'N1',
    title: '四次挥手',
    tagline: '半关闭与 TIME_WAIT',
    minutes: 10,
    ready: false,
  },
  {
    id: 'n2',
    board: 'net',
    code: 'N2',
    title: 'TLS 1.3',
    tagline: '证书链与密钥派生',
    minutes: 20,
    ready: false,
  },
  {
    id: 'n3',
    board: 'net',
    code: 'N3',
    title: '事件循环',
    tagline: '微任务还是宏任务，你说了算',
    minutes: 12,
    ready: false,
  },
  {
    id: 'n4',
    board: 'net',
    code: 'N4',
    title: '渲染流水线',
    tagline: '布局、绘制、合成',
    minutes: 15,
    ready: false,
  },

  // ---- 系统底层 ----
  {
    id: 'k0',
    board: 'sys',
    code: 'K0',
    title: '陷入内核',
    tagline: 'syscall、IDT、栈切换、IRET',
    minutes: 15,
    ready: false,
  },
  {
    id: 'k1',
    board: 'sys',
    code: 'K1',
    title: '五级流水线',
    tagline: '每个周期怎么推进',
    minutes: 15,
    ready: false,
  },
  {
    id: 'k2',
    board: 'sys',
    code: 'K2',
    title: '冒险与转发',
    tagline: '该转发还是该停',
    minutes: 12,
    ready: false,
  },
  {
    id: 'k3',
    board: 'sys',
    code: 'K3',
    title: '乱序执行',
    tagline: '发射、执行、按序提交',
    minutes: 20,
    ready: false,
  },

  // ---- 形式语法 ----
  {
    id: 'l0',
    board: 'lang',
    code: 'L0',
    title: '正则到 DFA',
    tagline: '子集构造逐子集',
    minutes: 15,
    ready: false,
  },
  {
    id: 'l1',
    board: 'lang',
    code: 'L1',
    title: '推导与 PDA',
    tagline: '推导树、二义性、栈',
    minutes: 15,
    ready: false,
  },
  {
    id: 'l2',
    board: 'lang',
    code: 'L2',
    title: 'LR 分析表',
    tagline: '读表移进与归约',
    minutes: 20,
    ready: false,
  },
  {
    id: 'l3',
    board: 'lang',
    code: 'L3',
    title: 'AST 与解释执行',
    tagline: '从 token 到结果',
    minutes: 15,
    ready: false,
  },

  // ---- 信号世界 ----
  ...SIGNAL_LEVELS.map((level) => ({
    id: level.id,
    board: 'signal' as const,
    code: level.code,
    title: level.title,
    tagline: level.role,
    minutes: level.minutes,
    ready: true,
  })),
  // ---- 信号世界 · 语音处理（子板块）----
  ...SPEECH_LEVELS.map((level) => ({
    id: level.id,
    board: 'speech' as const,
    code: level.code,
    title: level.title,
    tagline: level.role,
    minutes: level.minutes,
    ready: true,
  })),
  // ---- 推荐算法 ----
  {
    id: 'm0',
    board: 'rec',
    code: 'M0',
    title: '相似度',
    tagline: '余弦与 Jaccard',
    minutes: 8,
    ready: false,
  },
  {
    id: 'm1',
    board: 'rec',
    code: 'M1',
    title: '用户协同过滤',
    tagline: '找邻居、加权预测',
    minutes: 12,
    ready: false,
  },
  {
    id: 'm2',
    board: 'rec',
    code: 'M2',
    title: '物品协同过滤',
    tagline: 'item-item 比 user-user 更稳',
    minutes: 12,
    ready: false,
  },
  {
    id: 'm3',
    board: 'rec',
    code: 'M3',
    title: '矩阵分解',
    tagline: '隐因子就是两个向量的点积',
    minutes: 10,
    ready: false,
  },
  {
    id: 'm4',
    board: 'rec',
    code: 'M4',
    title: '梯度下降',
    tagline: '误差 → 更新一步',
    minutes: 12,
    ready: false,
  },
  {
    id: 'm5',
    board: 'rec',
    code: 'M5',
    title: 'BPR',
    tagline: '只要求正样本排在负样本前面',
    minutes: 12,
    ready: false,
  },
  {
    id: 'm6',
    board: 'rec',
    code: 'M6',
    title: 'NDCG',
    tagline: 'top-k 要按 log 打折',
    minutes: 10,
    ready: false,
  },
  {
    id: 'm7',
    board: 'rec',
    code: 'M7',
    title: '工程陷阱',
    tagline: '冷启动 · 位置偏差 · 反馈循环',
    minutes: 12,
    ready: false,
  },
  // ---- AI ----
  {
    id: 't0',
    board: 'ai',
    code: 'T0',
    title: '点积与相似度',
    tagline: '方向一致程度',
    minutes: 8,
    ready: false,
  },
  {
    id: 't1',
    board: 'ai',
    code: 'T1',
    title: '单头注意力',
    tagline: 'Q/K/V 手算到 softmax',
    minutes: 20,
    ready: false,
  },
  {
    id: 't2',
    board: 'ai',
    code: 'T2',
    title: '多头与位置编码',
    tagline: '为什么要切多头',
    minutes: 15,
    ready: false,
  },
  {
    id: 't3',
    board: 'ai',
    code: 'T3',
    title: '一层前向',
    tagline: 'LN → Attn → 残差 → FFN',
    minutes: 18,
    ready: false,
  },
  {
    id: 'b0',
    board: 'ai',
    code: 'B0',
    title: '单神经元',
    tagline: '链式法则逐项',
    minutes: 12,
    ready: false,
  },
  {
    id: 'b1',
    board: 'ai',
    code: 'B1',
    title: '两层网络',
    tagline: '逐节点反向传播',
    minutes: 18,
    ready: false,
  },
  {
    id: 'b2',
    board: 'ai',
    code: 'B2',
    title: '优化器',
    tagline: 'SGD / Momentum / Adam',
    minutes: 12,
    ready: false,
  },
  {
    id: 'r0',
    board: 'ai',
    code: 'R0',
    title: '马尔可夫决策',
    tagline: '状态、动作、回报、折扣',
    minutes: 10,
    ready: false,
  },
  {
    id: 'r1',
    board: 'ai',
    code: 'R1',
    title: 'Q-learning',
    tagline: '在网格里更新 Q 表',
    minutes: 15,
    ready: false,
  },
  {
    id: 'r2',
    board: 'ai',
    code: 'R2',
    title: '策略梯度',
    tagline: '加权 log π 的直觉',
    minutes: 15,
    ready: false,
  },
]

export function levelById(id: string): LevelEntry | undefined {
  return LEVELS.find((level) => level.id === id)
}

export function levelsOfBoard(board: BoardId): readonly LevelEntry[] {
  return LEVELS.filter((level) => level.board === board)
}
