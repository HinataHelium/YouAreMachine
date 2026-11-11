# You Are Machine

> You don't play a machine. You _are_ the machine.

一个"扮演机器"的硬核解谜/教学游戏。玩家不是操作界面的人，而是那台正在运行的机器本身：

- 你是 AES 加密机 —— 你就是那个在 10 轮里反复做 SubBytes / ShiftRows / MixColumns / AddRoundKey 的状态机，16 个字节在你手里一格一格变。
- 你是 TCP 协议栈 —— 下一个报文带什么 flag、什么 seq，由你决定。
- 你是乱序执行的核心 —— 由你在 ROB 里按序提交、在分支预测失败时冲刷。
- 你是图灵机/下推自动机 —— 归约、移进、推导，一步都不能跳。

## 核心原则

1. **不无底线简化**。查表、进位、同余、陷阱门、流水线冒险、双重步进，全部按真实原理走。
2. **简化只发生在"操作粒度"上**。可以让你一次操作一整行，不会让你跳过列混合的数学。
3. **第一次带你走，之后可以跳过**。跳过是可审计的：复盘时明确区分"你亲手做的"和"机器代做的"。
4. **确定性**。同一个 seed 得到同一关卡、同一轨迹 —— 换来的能力是：撤回、重放、存档、种子分享、自动演示、以及精确到第一步的错误定位。

## 四大板块

| 板块     | 内容                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------- |
| 密码学   | AES（GF(2⁸)、S-box、密钥扩展、十轮）、RSA（同余、欧拉定理、扩展欧几里得、OAEP）、Enigma（插线板、转子、反射器、双重步进） |
| 网络世界 | 三次握手、四次挥手、TIME_WAIT、TLS 证书链、浏览器事件循环与任务队列                                                       |
| 系统底层 | 用户态/内核态、陷入与 IDT、五级流水线与冒险、ROB 与乱序提交                                                               |
| 形式语法 | 0/1/2/3 型文法、DFA/PDA/LBA/图灵机、词法分析、LR 分析表、AST、解释执行                                                    |

## 现状

- [x] 仓库初始化、LF 换行符规范
- [x] 架构与引擎定稿：TypeScript + React + Vite，2D 技术蓝图风格
- [x] 统一机器协议（`src/core/machine.ts`）+ 确定性 PRNG，玩具机器测试通
- [x] AES 纯逻辑核：GF(2⁸)、S-box 现算、密钥扩展、加解密、逐轮 trace
- [x] FIPS-197 附录 B/C 向量测试全绿
- [ ] AES 交互关卡 A0–A9（进行中）
- [ ] 密码学 · RSA
- [ ] 密码学 · Enigma
- [ ] 网络世界
- [ ] 系统底层
- [ ] 形式语法

## 开发

```bash
npm install        # 缓存固定在仓库内，见 .npmrc
npm run dev        # http://localhost:5173
npm run check      # typecheck + lint + test
npm run build
```

两条本机环境注意事项：

- npm 默认缓存目录在用户目录下，受限环境不可写，故 `.npmrc` 把 cache 指向仓库内 `.npm-cache/`（已 gitignore）。
- Vitest 用 `threads` 池：默认的 `forks` 池需要 `child_process` + IPC 命名管道，受限环境会 `EPERM`。

## 测试

`tests/` 下的向量测试是本项目"真实性"的唯一验收标准，改核心逻辑后必须全绿：

- FIPS-197 Appendix C.1 / C.2 / C.3：AES-128 / 192 / 256 加解密
- FIPS-197 Appendix B：完整示例
- FIPS-197 Appendix A.1：密钥扩展前两轮
- GF(2⁸) 全域性质、S-box 置换性与非线性

## 文档

- [架构与引擎选型](docs/architecture.md)
- [开发路线图](docs/roadmap.md)
- [AES 模块设计](docs/chapters/crypto-aes.md)

## 仓库约定

- 换行符：除 `*.bat` / `*.cmd`（cmd.exe 需要 CRLF）外，一律 **LF**，由 `.gitattributes` 强制。
- 编码：UTF-8 无 BOM。
- 缩进：2 空格（批处理 4 空格）。
