# HANDOVER · 交接文档

> 给下一个接手的人（或 AI）。读完这一页就该知道：项目在哪、规矩是什么、下一步干什么、以及哪些坑已经踩过了。
> 最后更新：v1.0.0（技术债清完 + release 收尾：样式拆分、共用输入、S7/S8 seed 接入、jsdom 点击路径测试、首页与 meta 打磨；72 关全部可玩、507 项测试全绿）。

---

## 0 · 30 秒速览

| 项       | 值                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 项目     | You Are Machine —— 扮演机器的游戏                                                                                               |
| 技术栈   | TypeScript + React 19 + Vite，纯前端，无后端                                                                                    |
| 包管理   | **npm**（不是 pnpm，本机没装）                                                                                                  |
| 版本     | 1.0.0                                                                                                                           |
| 测试     | **507 项全绿**（40 文件：纯域 + Machine 等价 + SSR 冒烟 + jsdom 点击路径），`npm run check` 必须为 0                            |
| 已实现   | AES 10 + ChaCha20 5 + PRNG 5 + 椭圆曲线 7 + 信号世界 9 + 语音处理 5 + 网络世界 5 + 系统底层 4 + 形式语法 4 + 推荐算法 8 + AI 10 |
| 规划     | 八板块共 72 关，**全部可玩，0 占位**（`ready: false` 已清零）                                                                   |
| 现在该做 | Release 已完成；后续可选增强见 §11（Playwright 视觉测试、AES 章撤销统一、分级提示接线）                                         |

**一句话判断你有没有接对**：`npm run check` 绿、`npm run build` 通过。

---

## 1 · 怎么跑 / 怎么验

```bash
npm install          # 缓存固定在仓库内（.npmrc），别改
npm run dev          # http://localhost:5173
npm run check        # typecheck + lint + test —— 提交前必跑
npm run build        # tsc --noEmit && vite build
```

单跑某一关的测试：`npx vitest run tests/lab-levels.test.ts`

CI 已经配好（`.github/workflows/ci.yml`，node 22 跑 `npm ci` + check + build）。

---

## 2 · 铁律（破坏其中任何一条，这个项目就不成立了）

### 2.0 设计公理（用户拍板，最高优先级）

**不是做题教人的游戏，而是让玩家作为机器，去做本来由机器做的繁琐的事。**

判据（新增或修改任何关卡时逐条对照）：

1. 玩家所有操作都作用在**看得见、会变化的状态**上（字矩阵、寄存器、位线、延迟线、缓存热图、波形），不是填答案、选选项、给概念盖章。
2. 允许繁琐、重复、机械：16 次小端装配、12 个微操作、32 次点选、16 次查表、16 拍时钟、24 级流水线 —— 这些正是「本来由机器做」的工作。
3. 规则卡只描述「当前状态 + 本条指令 → 输出 + 状态怎么变」，不出「请选择正确答案」。
4. 实验结论由机器真实跑出来并摊在账本上（例如 C3 两次 ARX 倒推、P4 的 C1⊕C2=P1⊕P2），不让玩家靠概念判断通关。
5. 可以「显式授权代做」剩余部分以控制时长，但必须在复盘里记为「机器代做」，且终局仍逐字等于参考实现。
6. **禁止纯 option 循环，禁止把概念问答作为通关闸门。**
7. **禁止「点一下就替你算完」**：推进状态的结果值必须由玩家自己算（草稿纸手算可以，且不嫌繁琐）并输入。只允许「参数选择 / 阶段开关」类按钮；机器包办的步骤要么改为手算，要么显式记为代做。界面也不许白送答案：不高亮正确格、不把中间结果直接印在题面上。
8. 通关后的 `Recap` 必须带「回主页 / 下一关」出口（`LevelNavContext` 由 `App` 提供，`nextScreenOf` 按 `LEVEL_SCREENS` 顺序取下一关）。

### 2.1 `src/domains/**` 必须是纯的

不 import React、不碰 DOM、不碰 `Date`、不碰 `Math.random`。

这条决定了：核可以在 Node 里跑测试、可以证明与标准一致、将来能换壳（Tauri/3D）不换核。
**新增任何域实现，先问：它能在 Node 里单独跑测试吗？**

### 2.2 每个关卡 = 一个 `Machine`

统一协议在 `src/core/machine.ts`：

```ts
interface Machine<S, O extends Op, E> {
  id: string
  init(seed: string, assist: AssistConfig): S // 同 seed ⇒ 同状态
  legal(state: S): readonly Op[] // 只列「可作用的目标」
  expected(state: S): O | null // 规范下一步；提示/自动演示/参考轨迹
  step(state: S, op: O): StepResult<S, E> // 纯函数，错误用返回值表达
  status(state: S): 'running' | 'solved' | 'failed'
  view(state: S): ViewModel // 纯数据
  reference(state: S): readonly O[]
}
```

**注意 `legal` 的返回类型是 `readonly Op[]` 而不是 `readonly O[]`** —— 因为"填一个字节"有 256 种取值，不可能当合法操作枚举出来。`legal` 只负责"哪些目标现在可作用"，取值由 `step` 校验。这个选择在代码里有注释，别改回去。

### 2.3 每个关卡必须有「终局 ≡ 参考实现」的测试

| 关卡        | 断言                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 逐位 ALU | 终局 `results` 逐项等于 `^` / `xtime` / `mul` / `inv`                                                                                                |
| A2 S-box    | 终局 `table` 逐字节等于 `SBOX`                                                                                                                       |
| A3 查表     | 终局 `outputs` 逐字节等于 `subBytes`                                                                                                                 |
| A4 密钥扩展 | 44 个字等于 `expandKey(key)` 分块                                                                                                                    |
| A5 一轮     | 终局逐字节等于 `encryptTraced(...).rounds[0].afterAddRoundKey`                                                                                       |
| A6 十轮     | 终局 `toHex` 等于 `encryptBlock(plaintext, key)`，行程表 40 步无分支                                                                                 |
| A7 解密     | 终局等于原始明文（多 seed），7 步手工逆运算 + 1 步授权代做                                                                                           |
| A8 分组     | ECB 保留重复块、CBC 全打散、`C1⊕C2 = P1⊕P2`、只有第 0 块密文变化                                                                                     |
| A9 全加密   | 40 层逐层写出后等于 `encryptBlock`；`delegateRest` 记账为机器代做                                                                                    |
| S0–S8       | 各关终局逐点等于对应 DSP 域函数；`revProbe.verdict` 由残差算出来                                                                                     |
| C0          | 16 字逐字等于 `initialState(key, counter, nonce)`                                                                                                    |
| C1          | 终局 16 字等于 `columnRound(initial)`，起点为真实列 (0,4,8,12)                                                                                       |
| C2          | 终局 16 字等于 `doubleRound(initial)`                                                                                                                |
| C3          | block 等于 `chachaRounds(...).block`；两次倒推实验结论相反                                                                                           |
| C4          | 热图等于 `index >> 6` 统计；ARX 路径缓存访问为 0                                                                                                     |
| P0          | 16 拍等于 `lcgSequence`；低位交替；8 位暴力解出 a,c                                                                                                  |
| P1          | 12 级等于 `xorshift32×4`；逆运算回到起点                                                                                                             |
| P2          | 8 拍置换输出等于 `pcgOutput`；状态等于 `lcgNext×8`                                                                                                   |
| P3          | 4 步等于 `temper`；8 字等于 `untemper(output)`；代做 616 字                                                                                          |
| P4          | 密钥流等于 `chachaBlock`；C1⊕C2=P1⊕P2；fork 相同；ratchet 换钥                                                                                       |
| K0–K3       | 终局门描述符/栈帧/EAX/IRET、流水线寄存器与退休序列、冒险转发与 stall、ROB 依赖/完成/提交/冲刷逐项等于域函数                                          |
| L0–L3       | 终局子集/转移/接受集合等于 `subsetConstruct`；PDA 栈轨迹等于 `pdaRun`；动作序列等于 `lrParse`；token/RPN/栈轨迹等于 `tokenizeExpr`/`toRpn`/`evalRpn` |

**没有这条断言的关卡不算做完。**

### 2.4 确定性

随机性只能来自 `src/core/prng.ts` 的 `Rng`（cyrb128 + sfc32）。UI 层可以用 `Math.random`（仅限生成 seed，见 `shared.tsx` 的 `randomSeed`）。

### 2.5 文案与代码风格

- 界面、注释、文档：**中文**。标识符、commit message 前缀：**英文**。
- 换行符：全仓库 LF（`.gitattributes` 强制），只有 `*.bat/*.cmd` 是 CRLF。
- 格式：Biome 管到底，**包括 markdown**。改完文档要跑 `npx biome check --write .`。

---

## 3 · 目录地图

```
src/
├─ core/            machine.ts（协议）· prng.ts（确定性随机）· hex.ts
├─ domains/aes/     纯实现：gf · sbox · keyexp · cipher · polynomial
├─ domains/dsp/     纯实现：wave · quantize · transform · linear · window · modulation
├─ domains/chacha/  纯实现：ARX、双轮、逆运算、缓存行映射
├─ domains/prng/    纯实现：LCG、Xorshift、PCG、MT19937、逆位运算、玩具 MT
├─ domains/         另含 speech / net / lang / rec / ai / ecc 纯域实现
├─ chapters/        每关一个 Machine：a0…a9、signal/s0…s8、speech/v0…v4、net/n0…n4、sys/k0…k3、lang/l0…l3、rec/m0…m7、ai/t0…t3+b0…b2+r0…r2、ecc/e0…e6、lab/c0…c4 + p0…p4 + registry.ts
├─ styles/          分段样式：base · home · core · aes · cipher · board · chacha · signal · lab · picker · responsive（由 styles.css @import 依次汇总）
└─ ui/
   ├─ 关卡：A0–A9、S0–S8（signal/）、V0–V4（speech/）、N0–N4（net/）、K0–K3（sys/）、L0–L3（lang/）、M0–M7（rec/）、T/B/R（ai/）、E0–E6（ecc/）、C0–C4 + P0–P4（lab/）
   ├─ 通用部件：Matrix · SboxTable · BitXor · ShiftBoard · Blueprint · PowerTable · inputs（WordInput）
   ├─ signal/      SignalShell · Scope · Spectrum · widgets · useSignal + 九关 UI
   ├─ lab/         LabShell · useLab · widgets（WordGrid/RegisterFile/BitLane/Hex32Input）+ 十关 UI
   └─ 外壳：Home · Notice · App
docs/
├─ architecture.md  架构与引擎选型（含设计公理 A1–A5）
├─ boards.md        全部板块关卡表与设计意图
├─ roadmap.md       里程碑与排期
└─ chapters/crypto-aes.md  AES 模块设计稿
tests/              每关一个 .test.ts + render.test.tsx（SSR 冒烟）+ interactions.test.tsx（jsdom 点击路径）
```

---

## 4 · 通用部件（复用它，别重写）

| 部件                                                   | 用途                                                  | 关键 props                                                   |
| ------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------ |
| `Matrix`                                               | 4×4 状态矩阵，列主序                                  | `cells` `selected` `marked` `done` `wrong` `pulses` `onPick` |
| `SboxTable`                                            | 16×16 S-box 表（只列数据，不高亮、不算给玩家看）      | `onPick(value, cell)` `disabled`                             |
| `BitXor` / `BitStack`                                  | 两路 / N 路逐位异或                                   | `rows` `guess` `reveal` `showCounts`                         |
| `ShiftBoard`                                           | 行滑移动画（8 格长条 + translateX）                   | `anim` `onPick` `onAnimationEnd`                             |
| `Blueprint`                                            | 八层依赖栈，"你在这一层"                              | `active` `open` `onToggle`                                   |
| `PowerTable`                                           | 3^k 表（255 格）                                      | `base`                                                       |
| `SignalShell`                                          | 信号关卡外壳：阶段条/规则卡/信息账本                  | `meta` `level` `aside`                                       |
| `LabShell` / `useLabLevel`                             | C/P 章机器外壳：阶段条/规则卡/状态账本/撤销重做       | `meta` `level` `onExit` `children`                           |
| `WordGrid` / `RegisterFile` / `BitLane` / `Hex32Input` | 32 位字矩阵、寄存器、位线、十六进制输入               | 见 `src/ui/lab/widgets.tsx`                                  |
| `shared.tsx`                                           | 输入框、进度、复盘（含回主页/下一关）、提示、脉冲高亮 | —                                                            |
| `nav.tsx`                                              | `LevelNavContext` / `useLevelNav`：复盘里的出口       | `home` `next` `nextLabel`                                    |

**动画原则**：所有动画由状态变化驱动（`key={value}` 触发 CSS 重播、`onAnimationEnd` 清瞬态），动画绝不参与判定。

---

## 5 · 加一个新关卡的完整流程

1. **域实现**：`src/domains/**` 写纯函数 + 测试用官方向量验（纯、无 DOM）。
2. **状态机**：`src/chapters/lab/xN-*.ts` 或 `src/chapters/signal/sX-*.ts` 实现 `Machine`；`expected` 能驱动 `runToEnd`，`reference` 用 `referenceOf`。
3. **视图描述**：同文件导出 `describeXN(state): LabView`（阶段、规则卡、状态账本）。
4. **等价测试**：`tests/lab-*.test.ts` 断言终局字段等于 domain 函数，再加一条错误操作的反例测试。**不写这条不算完。**
5. **UI**：`src/ui/lab/XN.tsx`，用 `useLabLevel` + `LabShell` + 通用部件，不自己写外壳。
6. **注册**：`src/chapters/registry.ts` 把对应条目 `ready` 改 `true`。
7. **路由**：`src/App.tsx` 加 import、`Screen` 联合类型、`LEVEL_SCREENS`、渲染分支。
8. **渲染冒烟**：`tests/render.test.tsx` 加一条，断言关键文案与元素数量。
9. **验**：`npx biome check --write .` → `npm run check` → `npm run build`。
10. **文档**：`docs/boards.md` 把该关状态从"规划"改成已实现。

---

## 6 · 已实现关卡速查

| 关                | 玩家身份 / 机制                                                                                                                                                                                                                                                                           | 判分真源                                                                    | 符合设计公理？               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------- |
| A0 成为字节       | 16 字节落 4×4，列主序（默认不标正确格，勾选才高亮）                                                                                                                                                                                                                                       | 目标格 = `(i%4, i/4)`                                                       | ✅                           |
| A1 GF 逐位运算    | 45 步微操作：逐位异或门、左移带进位、8 轮门控累加、查 3^k 表                                                                                                                                                                                                                              | `^` / `xtime` / `mul` / `inv`                                               | ✅ 重做（原为填答案）        |
| A2 S-box 流水线   | 1536 步：256 输入 ×（求逆 → 4 路 rotl 异或 → ⊕0x63），填满 16×16                                                                                                                                                                                                                          | `SBOX`                                                                      | ✅ 重做（原为 4 样本填空）   |
| A3 查表执行器     | 64 步：地址译码（行/列）→ 读数据写输出缓冲，2 块 × 16 字节                                                                                                                                                                                                                                | `subBytes`                                                                  | ✅ 重做（原为 10 题点格子）  |
| A4 密钥扩展       | w4–w11 手算，其余显式授权补齐                                                                                                                                                                                                                                                             | `expandKey`                                                                 | ✅                           |
| A5 一轮           | 40 步逐格，S-box 不高亮答案、MixColumns 只给四项不给结果                                                                                                                                                                                                                                  | 第一轮输出                                                                  | ✅                           |
| A6 十轮           | 40 层行程表（末轮直接 `sub → shift → ark`，无分支）                                                                                                                                                                                                                                       | `encryptBlock`                                                              | ✅ 重做（删末轮选择题）      |
| A7 解密           | 固定逆层规格 `ark → invmix → invshift → invsub` ×2 轮，7 步手工 + 1 步代做                                                                                                                                                                                                                | 原始明文                                                                    | ✅ 重做（删顺序谜题）        |
| A8 分组模式       | 12 步接块 + 16 步 `C1⊕C2` 逐字节异或 + 16 步逐块差异定位                                                                                                                                                                                                                                  | ECB/CBC/CTR 真实输出 + 异或账本                                             | ✅ 重做（删 4 道选择题）     |
| A9 无提示全加密   | 40 层逐字节写出 16 字节，无高亮/提示，可授权代做并记账                                                                                                                                                                                                                                    | `encryptBlock`                                                              | ✅ 重做（原为纯考试）        |
| S0–S8             | 可手算的都是玩家填（S1 采样值+18° 正弦表、测频；S5 蝶形；S6 f0）；机器规模步骤显式记为代做                                                                                                                                                                                                | 各关 DSP 域函数 + 残差算出的 `revProbe`                                     | ✅ 逆回放/FFT 等记 delegated |
| V0–V4（语音）     | 手写 f0/谐波/bin/Nyquist 上限；r/θ/F/冲激响应；倒谱 c 表算包络点+找峰；mel/步长/权重/能量；8 个 ln 能量 + c0/c1/c2                                                                                                                                                                        | `src/domains/speech` 纯函数 + 残差算出的 `revProbe`                         | ✅ 逆回放记 delegated        |
| N0–N4（网络）     | 手写 TCP flags/seq/ack（回绕）、FIN 占序号 + 2MSL；TLS 记录头/证书链/SAN/HkdfLabel 长度（HMAC 记 delegated）；事件循环逐标签输出；级联特异性/盒模型/z-index/变换矩阵                                                                                                                      | `src/domains/net` 纯函数（含 SHA-256/HMAC/HKDF、参考事件循环）              | ✅                           |
| K0–K3（系统）     | 手写 IDT 门地址/selector/handler、内核栈帧 5 个槽与顺序、syscall 返回 EAX、IRET 三值；逐拍写 WB 退休指令号与 ALU 写回值；写 EX 指令号/转发操作数/stall；写依赖 producer、完成周期、提交周期、冲刷条目与目标 PC                                                                            | 各关纯函数 + 顺序执行等价寄存器 + 恒定拍数断言                              | ✅                           |
| M0–M7（推荐）     | 手写点积/范数平方/Jaccard 交并（M0）；邻居编号 + 加权分子分母 + 预测（M1 行点积、M2 列点积）；点积→预测→误差（M3）；误差 + 四个新分量（M4，η·e 先算）；x + 查 σ 表 + 六个新分量（M5）；五个 gain + DCG/IDCG/NDCG（M6，log2 查表）；全库均值 + IPS 分子分母与校正 CTR + 反馈循环增量（M7） | 终局与 `src/domains/rec` 纯函数逐项相等（误差/预测带容差）                  | ✅                           |
| L0–L3（形式语法） | 手写 ε-闭包与逐子集 δ(a)/δ(b) 行、接受集合；最左推导产生式 + 逐符号 PDA 栈；按 SLR 表手写动作编码（shift 100+X / reduce 产生式号 / acc 9）；手写 token 流、RPN、逐 token 操作数栈                                                                                                         | `subsetConstruct` / `pdaRun` / `lrParse` / `tokenizeExpr`/`toRpn`/`evalRpn` | ✅                           |
| T0–T3（AI·T）     | 三个 q·k 点积 + 排序（T0）；原始分数→÷√4→exp 表 softmax→加权 V（T1）；每头点积 + sin/cos 表写 PE(1) + emb+PE（T2）；单 token 一层前向 LN→恒等注意力→残差→ReLU FFN（T3，全程整数）                                                                                                         | `scoreKeys`/`softmaxTwo`/`attendOut`/`posEncode`/`layerNorm`                | ✅                           |
| B0–B2（AI·B）     | 单神经元链式法则 δ = 2(a−t)·a(1−a) + 三梯度 + SGD（B0）；2-1-1 网络逐节点反向（B1，含 ReLU 关断变体）；SGD/Momentum/Adam 第 2 步五连填（B2，偏修正与 √ 查表）                                                                                                                             | `neuronBackward`/`mlp211Forward`/`mlp211Backward`/`adamStep`                | ✅                           |
| R0–R2（AI·R）     | 折扣回报 G + Bellman 备份 + 贪心动作（R0，γ=0.5 可整除）；Q 表三条经验逐条更新（R1，α=γ=0.5）；softmax π + 奖励加权 ∂logπ + logits 更新（R2）                                                                                                                                             | `discountedReturn`/`bellmanBackup`/`qUpdate`/`policyGrads`                  | ✅                           |
| E0–E6（椭圆曲线） | 实数弦 m/x3/y3（E0）；F17 逐 x 数 y 解 + 仿射点数 + 群阶（E1）；P+Q 与 2R 的 inv/m/x3/y3（E2）；double-and-add 三步六坐标（E3）；ECDH 四点八坐标（E4）；ECDSA r/w/s/ws/u1/u2 + 两验证点相加（E5）；nonce 重用反解 k、d + 曲线判定 + 2P 与阶（E6）                                         | `src/domains/ecc`（点加/倍点/标量乘/枚举/阶/ECDSA/nonce 恢复/实数弦）       | ✅                           |
| C0 装配状态       | 16 次小端装配 32-bit 字                                                                                                                                                                                                                                                                   | `initialState`                                                              | ✅                           |
| C1 Quarter Round  | 真列 (0,4,8,12) 12 微操作 + 3 列代做                                                                                                                                                                                                                                                      | `columnRound`                                                               | ✅                           |
| C2 双轮           | 8 组 × 4 次点选，点满即执行 QR                                                                                                                                                                                                                                                            | `doubleRound`                                                               | ✅                           |
| C3 加回原状       | 16 次 feedforward 加法 + 两次 ARX 倒推实验                                                                                                                                                                                                                                                | `chachaRounds.block` + 逆变换                                               | ✅                           |
| C4 缓存审计       | 16 次查表算缓存行 + ARX 对照                                                                                                                                                                                                                                                              | `index >> 6` 热图 / ARX 0 访问                                              | ✅                           |
| P0 LCG            | 16 拍逐拍手算 `(1664525·x+1013904223) mod 2³²` 并填 32 位结果 + 8 位暴力破解                                                                                                                                                                                                              | `lcgSequence` / `lcgSolve8`                                                 | ✅ 重做（原为点按钮）        |
| P1 Xorshift       | 12 级移位异或 + 4 轮倒推，每一步手填 32 位结果                                                                                                                                                                                                                                            | `xorshift32` / `xorshiftInverse`                                            | ✅ 重做（原为点按钮）        |
| P2 PCG            | 8 时钟 × 3 级，advance / shift / rotate 每级手填结果                                                                                                                                                                                                                                      | `pcgOutput` / `lcgNext×8`                                                   | ✅ 重做（原为点按钮）        |
| P3 MT19937        | 4 步 temper + 8 字逆推 + 616 字代做                                                                                                                                                                                                                                                       | `temper` / `untemper`                                                       | ✅                           |
| P4 CSPRNG         | 手算 C1⊕C2 前 4 字（16 字节）+ 授权机器生成 ChaCha 块（代做 6 次）                                                                                                                                                                                                                        | `chachaBlock` / 异或恒等式                                                  | ✅ 重做（原为点按钮）        |

> 所有关卡通关后的 `Recap` 都有「回主页 / 下一关」；`下一关` 由 `App` 的 `nextScreenOf` 按 `LEVEL_SCREENS` 顺序给出（最后一关为 `E6`，没有下一关）。

---

## 7 · 环境陷阱（这个 workspace 特有，全部踩过）

### 7.1 npm

默认缓存目录在用户目录下，**沙箱不可写**。`.npmrc` 已把 `cache` 指到仓库内 `.npm-cache/`（已 gitignore）。别删。

### 7.2 Vitest

默认 `forks` 池要 `child_process` + IPC 命名管道，受限环境直接 `EPERM`。`vitest.config.ts` 已改用 `threads` 池。别改回去。

### 7.3 文件写入偶尔 `EIO`

症状：`Error: ReplaceFileW EIO (Win32 32)`。是瞬时文件锁（杀软/索引），不是权限问题。

处理：等 2 秒重试；或用 PowerShell 一次性写盘：
`[IO.File]::WriteAllText($path, $content, (New-Object System.Text.UTF8Encoding($false)))`。

### 7.4 PowerShell 小坑

- `$home` 是只读自动变量，别赋值（用 `$homePath`）。
- 单引号 here-string 不插值，写含中文与反引号的代码最安全。

### 7.5 `write` / `edit` 工具的前置条件

- `write` 覆盖已有文件前必须先 `read`；`edit` 同理。
- 跑过 `biome check --write` 之后文件指纹变了，工具会要求重新 `read`。

### 7.6 Biome 会咬人的几条

| 规则                          | 症状                         | 解法                                                          |
| ----------------------------- | ---------------------------- | ------------------------------------------------------------- |
| `noArrayIndexKey`             | `key={index}` 被拒           | map 字面量数组 `[0,1,2,3].map(...)`，或预先构造 `{id, value}` |
| `noAutofocus`                 | `<input autoFocus>` 被拒     | 用 `useRef` + `useEffect` 主动 focus                          |
| `noStaticElementInteractions` | 给 `<div>` 挂 onClick 被拒   | 可交互的格子渲染成真正的 `<button>`                           |
| `useIterableCallbackReturn`   | `forEach(() => expect(...))` | 改用 `for...of`                                               |
| `useJsxKeyInIterable`         | 数组里的 JSX 元素没有 key    | 给每个元素加 `key`                                            |
| markdown 表格                 | 单元格里有裸 `\|` 会把表劈开 | 用 `\|` 或改写措辞                                            |
| markdown 格式化               | 表格被自动补空格             | 改完文档跑 `npx biome check --write .`                        |

### 7.7 渲染测试的坑

- `renderToString` 会在文本节点之间插 `<!-- -->`，断言前必须 `plain()` 剥掉。
- 计元素个数时注意 class 重复：`class="sbox-cell sbox-cell-clickable"` 里 `sbox-cell` 出现两次，用正则 `/class="sbox-cell/g` 而不是 `split`。

---

## 8 · 工作流

1. **先写纯逻辑 + 测试**，跑对应测试文件，红了先修。
2. **再写 UI**，接通用部件。
3. **跑 `npm run check`**（typecheck + lint + test）+ `npm run build`。
4. **绿了再提交**。commit 信息用中文，前缀英文：

   ```
   feat: C0–P4 十关改为无选择题的机器操作
   fix: C1 起点改为真实列 (0,4,8,12)
   docs: 更新交接文档的审计结论
   ```
5. commit body 列要点（`- xxx` 分行），最后一行写测试总数变化。
6. **发现 bug 时**：修 → 补测试 → `git commit --amend`（同一未推送 commit 内）。

**一次提交只做一件事。**

---

## 9 · 已知技术债（v1.0.0 已清一轮）

| 债                                             | 状态          | 说明                                                                                                                                            |
| ---------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 没有浏览器交互测试                             | ✅ 已补 jsdom | `tests/interactions.test.tsx`：首页选板块/全览/进关、M0/E0/L0/S7 点击路径、WordInput；Playwright 视觉/动画测试仍可选                            |
| `styles.css` 3600+ 行单文件                    | ✅ 已拆       | `src/styles/` 10 个分段文件（base/home/core/aes/cipher/board/chacha/signal/lab/picker），入口只留 `@import`；拆完 build 产物 CSS 哈希与拆前一致 |
| `QuadInput` / `WordInput` 在 A4/A6/A7 各写一份 | ✅ 已抽       | 统一到 `src/ui/inputs.tsx` 的 `WordInput`（`previewHint` / `ready` 可选）                                                                       |
| 只有 L1 引导模式                               | 保留          | `AssistConfig` 的 L2/L3/L4 没接线；想做分级提示时再接                                                                                           |
| AES / PRNG 没有旧版撤销                        | 保留          | 新 lab 关卡已有 `useLabLevel` 撤销/重做；AES 章可复用                                                                                           |
| 信号关卡只有 SSR 冒烟                          | ✅ 已补       | S7 全流程点击到逆回放 + 复盘按钮；其余关卡仍有纯 Machine 等价测试                                                                               |
| 没有暂停 / 调速                                | 保留          | 动画只能看一遍；trace 已具备，缺播放器                                                                                                          |
| `registry` 里 7 关是纯占位（ECC E0–E6）        | ✅ 已清零     | 72 关全部可玩；首页「规划中」段落在 0 关时自动隐藏                                                                                              |
| S7 / S8 的 `init` 忽略 seed                    | ✅ 已接入     | S7：fm 由 seed 选 2/3 Hz，目标 β 由卡森带宽规则导出；S8：噪声初相由 seed 选，采样值与首个量化码随题变化；主峰仍稳在 8                           |
| 信号章的 FFT / 逆回放 / 最小二乘是机器规模运算 | 设计如此      | 显式「授权机器代做」并记入 delegated；想更硬核可把 FFT 拆成蝶形逐步手填                                                                         |

---

## 10 · 现有关卡设计审计结论（v0.11.0）

按 §2.0 六条判据逐关检查 29 个可玩关卡；**审计出的问题已全部修复**，当前状态：

| 分类           | 关卡                                     | 结论                                                                     |
| -------------- | ---------------------------------------- | ------------------------------------------------------------------------ |
| **按公理重做** | A1、A2、A3、A6、A7、A8、A9、C0–C4、P0–P4 | 全部是「看得见的状态 + 繁琐微操作 + 终局 ≡ 参考实现」                    |
| **尾部重做**   | S0–S8                                    | 尾部三选一「可逆性盖章」改为**逆回放实验**：机器跑逆运算、量残差、算判决 |
| **原样保留**   | A4                                       | 本来就符合公理                                                           |

**已修复的前人问题**：

- C1 起点从 `slice(0,4)`（四个常量）改为真实列 `(0,4,8,12)`；
- C2 从只选对角下标改为列轮 + 对角轮全部真实执行；
- C4 删除事实错误的 SIMD 选项（原来说 16/12/8 都能重排，实际 12 和 7 补扩散）；
- P0–P4 全部脱离 `makeStepMachine` 问答引擎，改用各自的状态寄存器与位运算；
- 删除 `src/core/steps.ts`、`src/ui/StepLevel.tsx`、`src/ui/WavePlot.tsx` 等旧问答路径；
- A6 删除末轮「要不要再做 MixColumns」选择题，调度表直接 `sub → shift → ark`；
- A7 删除顺序谜题，逆层顺序写成执行规格 `INVERSE_LAYER_ORDER`；
- A8 删除 4 道概念选择题，改为逐字节异或 + 逐块差异定位（结论摊在账本）；
- A9 从「八题六维度考试」整体重写为「无提示 40 层全加密机」；
- A1/A2/A3 从「填答案 / 点格子」重写为逐位运算单元 / S-box 生成流水线 / 查表执行器；
- S0–S8 删除 `{kind:'reversibility', value}` 三选一操作码，换成 `{kind:'reverse'}`；判决由残差算出。
- 信号章收尾：`SignalState.delegated` 记账；九关尾部的逆回放 + S1 的分离实验 + S8 的采样/量化/滤波/FFT/幅度/log/IFFT 都显式标为「授权机器代做（记 1 次）」；S1 采样值改为玩家手填（相位取 36° 倍数 + 界面 18° 正弦表，容差 0.02），测频由候选按钮改为手填；报错不再给出表观频率/正确码。
- C 章收尾：C3 两次 20 轮倒推、C4 的 ARX 对照改为「授权机器代做」并记入 delegated；C4 缓存行由 4 个按钮改为手填十六进制行号。
- 再收紧：S3 卷积完自动进相关模式（删掉「切到相关」单键）且延迟线不再显示乘积；S4 也不显示乘积；C2 从点格子改为一次写一组 4 个下标（pickGroup）；C4 查表要同时手写缓存行号和 S-box 字节（界面给出 S-box 表）；S5 删掉窗函数指标答案表。
- 信号章再收紧：S2 档位码、S3 翻转后的 h 序列、S4 的 b1、S5 位反转下标顺序与旋转因子指数、S7 载波/调制度/β 全部改为手写数值（NumberField / NumberListField），删掉会泄露答案的提示与候选按钮。
- P0/P1/P2/P4 从「按一下就替你算完」改为逐拍手填 32 位结果（P0 16 拍、P1 12 级 + 4 轮倒推、P2 24 级）；P4 的 ChaCha20 块显式记为机器代做（delegated 6），玩家手算 C1⊕C2 前 4 个字；报错信息不直接给出正确值。
- A0 正确格高亮改为默认关闭；A5 删掉 S-box 命中格高亮、表头 `S[x] = y`、MixColumns 的 `= 结果` 列，`SboxTable` 不再接受 `input`。
- 所有关卡 Recap 增加「回主页 / 下一关」出口（`src/ui/nav.tsx` + `App.nextScreenOf`）。
- 网络世界 N0–N4 落地：`src/domains/net` 提供 SHA-256 / HMAC-SHA256 / HKDF / HKDF-Expand-Label、事件循环参考实现、选择器特异性 / 绘制顺序 / 2D 矩阵；五关全部走 `LabShell`（`LabMeta.series` 支持板块名）。
- 语音处理子板块 V0–V4 落地：纯域在 `src/domains/speech`（mel 刻度、二阶共振器、倒谱 lifter、Mel 滤波器组、未归一化 DCT-II）；五关全部是手填数值 + 授权机器逆回放记 delegated，终局与域函数逐项对拍。
- 系统底层 K0–K3 落地：`src/chapters/sys` 四关（陷入内核 / 五级流水线 / 冒险转发 / 乱序提交），全部是逐拍写中间值（门地址、栈帧槽、EAX、写回值、转发操作数、stall、ROB 依赖/完成/提交/冲刷），不提供一键推进；`tests/sys.test.ts` 对拍纯函数与顺序执行结果。
- 形式语法 L0–L3 落地：纯域在 `src/domains/lang`（Thompson 正则→ε-NFA、子集构造、a^k b^k PDA、SLR(1) 表构造与解析、词法/调度场/栈式求值）；四关分别是 L0 子集构造（手写 ε-闭包与逐子集转移行）、L1 PDA（推导产生式 + 逐符号栈，含拒绝样例）、L2 SLR 驱动（分析表只读，手写动作编码）、L3 表达式解释器（token 流 → RPN → 栈式求值）。终局与域函数逐项对拍。
- 推荐算法 M0–M7 落地：纯域在 `src/domains/rec`（cosine/jaccard、user/item-CF 预测、MF 点积预测、一步 SGD、一步 BPR、NDCG、IPS 校正、全库均值、反馈循环）；八关全部手填中间值：M0 把相似度拆成五个整数部件，M1/M2 邻居编号 + 加权分子分母 + 预测，M3 点积→预测→误差，M4 误差 + 四个新分量，M5 x + 查 σ 表 + 六个新分量，M6 五个 gain + DCG/IDCG/NDCG（log2 查表），M7 全库均值 + IPS 校正 CTR + 反馈循环增量。终局与域函数逐项对拍（带容差）。
- AI 板块十关落地：纯域在 `src/domains/ai`（打分排序、softmax/exp ROM、attendOut、多头切分、正弦 PE、layerNorm、单神经元/2-1-1 网络反向、SGD/Momentum/Adam、折扣回报/Bellman 备份/Q 更新、策略梯度）；T 组注意力与前向、B 组链式法则（含 ReLU 关断变体）、R 组回报与更新，全部手填中间值，σ/exp/sin/偏修正/√ 都是界面 ROM 表；固定参数变体保证手算友好（整数、半整数、0.125 的倍数）。
- 椭圆曲线七关落地：纯域在 `src/domains/ecc`（mod/inv、F17 点加/倍点/标量乘、点枚举、阶、实数弦、ECDSA 签名/验证、nonce 重用恢复）；E0 实数弦 → E1 F17 逐 x 计数 → E2 割线/切线 → E3 double-and-add → E4 ECDH → E5 ECDSA（签名 w=k⁻¹ 与验证 ws=s⁻¹ 分开填）→ E6 三个陷阱。全部手填数值，模 17 / 模 19 逆元表为界面 ROM。踩坑：ECDSA 验证误用 k⁻¹ 应当用 s⁻¹，补 ws 一步并换掉 s≡0 的退化变体。
- 移动端适配：新增 `src/styles/responsive.css`（最后加载），断点 900 / 760 / 640 / 420 + `pointer: coarse`；≤640 表单单列、输入框 16px 防 iOS 缩放、按钮整行、S-box 16×16 收进一屏、卡片与阶段两列、宽表在卡片内横向滑动；≤420 板块/关卡单列。同时修掉一个历史类名碰撞：`picker.css` 里关卡卡片内部的 `.level-body` 曾全局覆盖关卡页的两栏网格，现已限定为 `.level-card .level-body`（桌面关卡页恢复 stage + aside 两栏）。用无头 Chrome 在 390 / 1280 视口实测 `scrollWidth === innerWidth` 且无元素溢出。

## 11 · 下一步建议

现存关卡已全部对齐 §2.0，**八个板块 72 关全部可玩，占位清零**；v1.0.0 已把 §9 技术债清掉一轮（样式拆分、共用输入、S7/S8 seed、jsdom 点击路径测试、首页与 meta 收尾、移动端适配）。

后续可选增强（不影响 1.0.0 可发布）：

1. Playwright 视觉/动画测试（当前点击路径覆盖首页与四类关卡代表）。
2. AES 章旧 UI 统一到 `useLabLevel` 的撤销/重做；`AssistConfig` 分级提示接线；信号动画播放器（暂停/调速）。
3. 以后新增任何关卡仍**一律按 §2.0 设计公理实现，禁止再做问答关**。

---

## 12 · 一句话给接手者

这个项目的全部难度不在算法，在于**诚实地把机器本来要做的繁琐工作摊开给玩家亲手做**：
每一格、每一轮、每一个中间值都得是真的，终局必须和参考实现逐字对得上。
你新增任何东西时，只要问两句：「这是机器在做它本来做的事，还是玩家在答题？」以及「这条路径和参考实现逐字节对得上吗？」
