/**
 * 关卡注册表。UI 只认这里，加关卡不用改外壳。
 */

export interface LevelEntry {
  readonly id: string
  readonly code: string
  readonly title: string
  readonly tagline: string
  readonly minutes: number
  readonly ready: boolean
}

export const LEVELS: readonly LevelEntry[] = [
  {
    id: 'a0',
    code: 'A0',
    title: '成为字节',
    tagline: '16 个字节按列主序塞进 4×4 矩阵',
    minutes: 3,
    ready: true,
  },
  {
    id: 'a1',
    code: 'A1',
    title: 'GF(2⁸) 实验室',
    tagline: 'xtime、有限域乘法、求逆',
    minutes: 10,
    ready: false,
  },
  {
    id: 'a2',
    code: 'A2',
    title: '从零推导 S-box',
    tagline: '逆元 + 仿射变换，点亮 256 格',
    minutes: 25,
    ready: false,
  },
  {
    id: 'a3',
    code: 'A3',
    title: '查表',
    tagline: '16×16 定位训练',
    minutes: 5,
    ready: false,
  },
  {
    id: 'a4',
    code: 'A4',
    title: '密钥扩展',
    tagline: '44 个字与依赖图',
    minutes: 15,
    ready: false,
  },
  {
    id: 'a5',
    code: 'A5',
    title: '一轮',
    tagline: 'SubBytes → ShiftRows → MixColumns → AddRoundKey',
    minutes: 12,
    ready: true,
  },
  {
    id: 'a6',
    code: 'A6',
    title: '十轮',
    tagline: '完整加密，末轮没有列混合',
    minutes: 25,
    ready: false,
  },
  {
    id: 'a7',
    code: 'A7',
    title: '解密',
    tagline: '逆操作与等价逆密码',
    minutes: 20,
    ready: false,
  },
  {
    id: 'a8',
    code: 'A8',
    title: '分组模式',
    tagline: 'ECB / CBC / CTR',
    minutes: 15,
    ready: false,
  },
  {
    id: 'a9',
    code: 'A9',
    title: '考试',
    tagline: '随机抽样 + 计时 + 无提示',
    minutes: 10,
    ready: false,
  },
]

export function levelById(id: string): LevelEntry | undefined {
  return LEVELS.find((level) => level.id === id)
}
