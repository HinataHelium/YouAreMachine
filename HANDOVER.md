# HANDOVER · 交接文档

> 给下一个接手的人（或 AI）。读完这一页就该知道：项目在哪、规矩是什么、下一步干什么、以及哪些坑已经踩过了。
> 最后更新：v0.10.0（信号世界九关重构完成、全部可操作、347 项测试全绿之后）。

---

## 0 · 30 秒速览

| 项       | 值                                                    |
| -------- | ----------------------------------------------------- |
| 项目     | You Are Machine —— 扮演机器的硬核教学游戏             |
| 技术栈   | TypeScript + React 19 + Vite，纯前端，无后端          |
| 包管理   | **npm**（不是 pnpm，本机没装）                        |
| 版本     | 0.10.0                                                |
| 测试     | **347 项全绿**，`npm run check` 必须为 0              |
| 已实现   | AES 10 关 + ChaCha20 5 关 + PRNG 5 关 + 信号世界 9 关 |
| 规划     | 七板块共 67 关，其中 38 关是占位（`ready: false`）    |
| 现在该做 | **C0–P4 机器化重做**（设计稿见 §12）；信号板块已收尾  |

**一句话判断你有没有接对**：`npm run check` 绿、`npx vite build` 通过、`git status` 干净。

---

## 1 · 怎么跑 / 怎么验

```bash
npm install          # 缓存固定在仓库内（.npmrc），别改
npm run dev          # http://localhost:5173
npm run check        # typecheck + lint + test —— 提交前必跑
npm run build        # tsc --noEmit && vite build
```

单跑某一关的测试：`npx vitest run tests/a6.test.ts`

CI 已经配好（`.github/workflows/ci.yml`，node 22 跑 `npm ci` + check + build）。

---

## 2 · 铁律（破坏其中任何一条，这个项目就不成立了）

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

配套工具：`runToEnd(machine, state)`（自动通关）、`firstDivergence(actual, expected)`（分歧定位）、`ASSIST_GUIDED` / `ASSIST_STANDARD`。

### 2.3 每个关卡必须有「终局 ≡ 参考实现」的测试

这是玩法与真实性之间的桥。现有例子：

| 关卡        | 断言                                                           |
| ----------- | -------------------------------------------------------------- |
| A5 一轮     | 终局逐字节等于 `encryptTraced(...).rounds[0].afterAddRoundKey` |
| A6 十轮     | 终局 `toHex` 等于 `encryptBlock(plaintext, key)`               |
| A7 解密     | 终局等于原始明文（多 seed）                                    |
| A4 密钥扩展 | 44 个字等于 `expandKey(key)` 分块                              |
| A8 分组     | ECB 保留重复块、CBC 全打散、nonce 重用 `C1⊕C2 = P1⊕P2`         |
| S0 连续     | 10 个点逐点满足 `A·sin(2πft+φ)`，误差 ≤ 0.036                  |
| S1 采样     | 采样点等于 `s1SignalAt`；滤波后逐点等于干净 3 Hz               |
| S2 量化     | 锁存码等于 `quantizeCode(value,bits)`，误差等于 `errorLsb`     |
| S3 卷积     | 卷积输出等于 `convolve(x,h)`，相关输出等于 `correlate(x,h)`    |
| S4 滤波器   | FIR 输出等于 `firOutput`，IIR 输出等于 1,2,4,8,16              |
| S5 FFT      | 4 点 FFT 终值逐项等于 `dftComplex(x)`，DFT 表也逐项相同        |
| S6 倒谱     | 倒谱峰等于 `cepstrumPeak(signal)`，f0 = fs / 周期              |
| S8 整条链   | 倒谱峰 = 8，f0 = fs / peak = 8 Hz                              |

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
├─ chapters/        每关一个 Machine：a0…a8、c0…c4、p0…p4、signal/s0…s8 + registry.ts
└─ ui/              渲染层
   ├─ 关卡：A0–A9、C0–C4、P0–P4、S0–S8
   ├─ 通用部件：Matrix · SboxTable · BitXor · ShiftBoard · Blueprint · PowerTable
   ├─ signal/      SignalShell · Scope · Spectrum · widgets · useSignal + 九关 UI
   ├─ 外壳：Home · Notice · App
   └─ shared.tsx    HexInput · Progress · Recap · Callout · usePulses · randomSeed
docs/
├─ architecture.md  架构与引擎选型（含设计公理 A1–A5）
├─ boards.md        七板块全部关卡表与设计意图 ★ 新增板块先看这个
├─ roadmap.md       里程碑与排期
└─ chapters/crypto-aes.md  AES 模块设计稿
tests/              每关一个 .test.ts + render.test.tsx（渲染冒烟）
```

代码量参考：`src` 约 21k 行（含 2.8k 行 CSS）+ `tests` 3.5k 行；`styles.css` 2833 行（单文件，该拆了），最大的关卡文件是 `S8.tsx`（约 540 行）。

---

## 4 · 通用部件（复用它，别重写）

| 部件                         | 用途                                            | 关键 props                                                   |
| ---------------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| `Matrix`                     | 4×4 状态矩阵，列主序                            | `cells` `selected` `marked` `done` `wrong` `pulses` `onPick` |
| `SboxTable`                  | 16×16 S-box 表                                  | `input`（高亮某格）`onPick(value, cell)`                     |
| `BitXor`                     | 两路逐位异或                                    | `a` `b` `guess` `reveal`                                     |
| `BitStack`                   | N 路逐位异或（仿射要 6 路）                     | `rows` `guess` `reveal` `showCounts`（每列 1 的个数）        |
| `ShiftBoard`                 | 行滑移动画（8 格长条 + translateX）             | `anim` `onPick` `onAnimationEnd`                             |
| `Blueprint`                  | 八层依赖栈，"你在这一层"                        | `active` `open` `onToggle`                                   |
| `PowerTable`                 | 3^k 表（255 格）                                | `base`                                                       |
| `SignalShell`                | 信号关卡外壳：阶段条/规则卡/信息账本/可逆性盖章 | `meta` `level` `aside`                                       |
| `Scope`                      | 时域、quefrency、幅频曲线；可点击取点           | `series` `onPick` `snapX` `snapY` `cursorX`                  |
| `Spectrum`                   | 频谱柱状图，线性或 dB，可点 bin                 | `magnitudes` `onPick` `db` `binHz`                           |
| `ComplexPlane`               | 复平面：向量、点、单位圆                        | `vectors` `points` `onPick` `snap`                           |
| `DelayLine`                  | 延迟线抽头 + 乘加，玩家逐项点                   | `cells` `onTap` `sum`                                        |
| `LevelLadder` / `BitToggles` | 量化档位梯与二进制位开关                        | `bits` `selected` / `bits` `onToggle`                        |
| `useSignalLevel`             | 机器驱动 + 撤销/重做 + 错误提示                 | `machine` `initialSeed` `describe`                           |
| `shared.tsx`                 | 输入框、进度、复盘、提示、脉冲高亮              | —                                                            |

**信号关卡的额外原则**：所有 `.sig-*` 样式集中在 `styles.css` 末尾；`SignalShell` 负责布局，关卡 UI 只画操作区。不要另起一套外壳，也不要让动画参与判定。

**动画原则**：所有动画由状态变化驱动（`key={value}` 触发 CSS 重播、`onAnimationEnd` 清瞬态），动画绝不参与判定。

---

## 5 · 加一个新关卡的完整流程

以"ChaCha20 的 Quarter Round"为例：

1. **域实现**：`src/domains/chacha/` 写纯函数 + `tests/chacha.test.ts` 用官方测试向量验。
2. **状态机**：`src/chapters/c1-quarter-round.ts` 实现 `Machine`，导出 `c1QuarterRound`。
3. **等价测试**：`tests/c1.test.ts` 断言"玩家走完的终局 ≡ 参考实现"。**不写这条不算完。**
4. **视图**：`src/ui/C1Level.tsx`，只用现有通用部件，缺部件就先做成受控组件。
5. **注册**：`src/chapters/registry.ts` 里把对应条目 `ready` 改 `true`（条目已存在，是占位）。
6. **路由**：`src/App.tsx` 加 import、`Screen` 联合类型、`LEVEL_SCREENS`、渲染分支。
7. **渲染冒烟**：`tests/render.test.tsx` 加一条，断言关键文案与元素数量。
8. **验**：`npx biome check --write .` → `npm run check` → `npx vite build`。
9. **文档**：`docs/boards.md` 把该关状态从"规划"改成已实现。
10. **提交**：见 §8 的 commit 信息格式。

### 信号关卡的加关方式（v0.10 之后）

1. **域函数**：`src/domains/dsp/` 里加纯函数，先写 `tests/signal-domain.test.ts` 对拍。
2. **状态机**：`src/chapters/signal/sX-*.ts`，状态 extends `SignalState`，`expected` 要能被 `runToEnd` 走通，`reference` 用 `referenceOf`。
3. **视图描述**：同文件导出 `describeSX(state): SignalView`（阶段、规则卡、信息账本、可逆性问句）。
4. **注册**：在 `src/chapters/signal/index.ts` 的 `SIGNAL_LEVELS` 里加 `SX_META`；`registry.ts` 会自动映射，不用手写条目。
5. **UI**：`src/ui/signal/SX.tsx`，用 `useSignalLevel` + `SignalShell` + `Scope` / `Spectrum` / `widgets`；不要自己写一套外壳。
6. **等价测试**：`tests/signal-sX.test.ts` 断言终局字段等于 domain 函数，再加一条误导操作的反例。
7. **路由 / 渲染冒烟 / 文档**：同通用流程。

---

## 6 · 已实现关卡速查

| 关            | 机制                                     | 判分真源                  |
| ------------- | ---------------------------------------- | ------------------------- |
| A0 成为字节   | 16 字节落 4×4，列主序                    | 目标格 = `(i%4, i/4)`     |
| A1 GF 实验室  | 任务队列：加法/xtime/8 轮乘法/对数表求逆 | `mul` / `xtime` / `inv`   |
| A2 推导 S-box | 求逆 → 六路异或仿射，4 个样本            | `affine(inv(x))`          |
| A3 查表训练   | 10 题计时，点中格子                      | 格子下标 == 输入          |
| A4 密钥扩展   | w4–w11 手算，其余显式授权补齐            | `expandKey`               |
| A5 一轮       | 40 步逐格                                | 第一轮输出                |
| A6 十轮       | 41 步，每层抽查 4 格，末轮有选择题       | `encryptBlock`            |
| A7 解密       | 顺序谜题 + 手工解两轮                    | 原始明文                  |
| A8 分组模式   | 手动接 3 块 × 3 模式 → 看图 → 4 问       | ECB/CBC/CTR 真实输出      |
| S0 连续信号   | 时间轴取点 + 改 f/φ + 只加奇次谐波       | `A·sin(2πft+φ)`           |
| S1 采样混叠   | 采样开关、残差测频、抗混叠滤波、复采     | `s1SignalAt`              |
| S2 量化编码   | 档位梯、二进制位、降位深                 | `quantizeCode`            |
| S3 卷积相关   | 翻 h、滑窗、逐项乘加、写 y[n]            | `convolve` / `correlate`  |
| S4 滤波器     | FIR/IIR 延迟线、反馈来源、调 b1          | `firOutput` / `iirOutput` |
| S5 DFT/FFT    | 复平面点向量和、位反转、蝶形、加窗       | `dftComplex`              |
| S6 倒谱       | 接 FFT→\|·\|→log→IFFT、找周期峰、算 f0   | `realCepstrum`            |
| S7 调制解调   | AM 载波/调制度、包络检波、FM 鉴频        | 真实波形与频谱            |
| S8 综合链     | 采样→量化→滤波→FFT→log→倒谱→f0           | `cepstrumPeak` = 8        |

### 三种已被验证的"粒度简化"手法

1. **逐层 + 抽查**（A6）：一层一个操作，只抽查 4 格；MixColumns 抽每列 1 格（算一列必须用整列）。
2. **显式授权代做**（A4/A6/A7）：剩余部分由玩家按一下按钮交给机器，复盘里单列"机器代做"。
3. **顺序谜题**（A7）：把认知难点本身做成操作，而不是把 400 步压缩掉。

这三条是"不做无下限简化"与"可玩"之间的解，后面新关卡优先复用。

---

## 7 · 环境陷阱（这个 workspace 特有，全部踩过）

### 7.1 npm

默认缓存目录在用户目录下，**沙箱不可写**。`.npmrc` 已把 `cache` 指到仓库内 `.npm-cache/`（已 gitignore）。别删。

### 7.2 Vitest

默认 `forks` 池要 `child_process` + IPC 命名管道，受限环境直接 `EPERM`。`vitest.config.ts` 已改用 `threads` 池。别改回去。

### 7.3 文件写入偶尔 `EIO`

症状：`Error: ReplaceFileW EIO (Win32 32)`。是瞬时文件锁（杀软/索引），不是权限问题。

处理：

- 等 2 秒重试；
- 或改用 PowerShell 一次性写盘：
  `[IO.File]::WriteAllText($path, $content, (New-Object System.Text.UTF8Encoding($false)))`
- 写长文件时用 PowerShell 的**单引号 here-string** 包住整份内容最稳。
  注意：文档正文里如果出现 here-string 的结束标记，会提前截断脚本 —— 那种情况改用 `write` 工具。

### 7.4 PowerShell 小坑

- `$home` 是只读自动变量，别赋值（用 `$homePath`）。
- 单引号 here-string 不插值，写含中文与反引号的代码最安全；不要用双引号 here-string 包代码。

### 7.5 `write` / `edit` 工具的前置条件

- `write` 覆盖已有文件前必须先 `read`；`edit` 同理。
- 跑过 `biome check --write` 之后文件指纹变了，工具会要求重新 `read`。

### 7.6 Biome 会咬人的几条

| 规则                          | 症状                         | 解法                                                              |
| ----------------------------- | ---------------------------- | ----------------------------------------------------------------- |
| `noArrayIndexKey`             | `key={index}` 被拒           | map 一个字面量数组 `[0,1,2,3].map(...)`，或预先构造 `{id, value}` |
| `noAutofocus`                 | `<input autoFocus>` 被拒     | 用 `useRef` + `useEffect` 主动 focus                              |
| `noStaticElementInteractions` | 给 `<div>` 挂 onClick 被拒   | 可交互的格子渲染成真正的 `<button>`                               |
| `useExhaustiveDependencies`   | 依赖项告警                   | 加 `// biome-ignore ...: 理由`，理由必须写清                      |
| markdown 表格                 | 单元格里有裸 `\|` 会把表劈开 | 用 `\|` 或改写措辞                                                |
| markdown 格式化               | 表格被自动补空格             | 改完文档跑 `npx biome check --write .`                            |

### 7.7 渲染测试的坑

- `renderToString` 会在文本节点之间插 `<!-- -->`，断言前必须 `plain()` 剥掉。
- 计元素个数时注意 class 重复：`class="sbox-cell sbox-cell-clickable"` 里 `sbox-cell` 出现两次，用正则 `/class="sbox-cell/g` 而不是 `split`。

---

## 8 · 工作流（照这个节奏走不会翻车）

1. **先写纯逻辑 + 测试**，跑 `npx vitest run tests/xxx.test.ts`，红了先修。
2. **再写 UI**，接通用部件。
3. **跑 `npm run check`**（typecheck + lint + test）+ `npx vite build`。
4. **绿了再提交**。commit 信息用中文，前缀英文：

```
feat: A8 改为先手动接块，再提问
fix: ShiftRows 动画用 forwards 停在末态
chore: 初始化仓库，统一 LF 换行符
docs: 蓝图层级数从七层更正为八层
```

5. commit body 列要点（`- xxx` 分行），最后一行写测试总数变化。
6. **发现 bug 时**：修 → 补测试 → `git commit --amend`（同一未推送 commit 内）。

**一次提交只做一件事。** A8 那种"手动接块 + 图 + 四问"是三次提交改出来的。

---

## 9 · 已知技术债（接手后可以先不管，但要知道）

| 债                                                | 影响                                           | 建议                                   |
| ------------------------------------------------- | ---------------------------------------------- | -------------------------------------- |
| 没有浏览器交互测试                                | 动画与手感全靠人眼                             | 有 GUI 自动化时补 Playwright           |
| `styles.css` 2833 行单文件                        | 改样式容易撞车                                 | 按板块拆成 `styles/*.css`              |
| `QuadInput` / `WordInput` 在 A4/A6/A7/A8 各写一份 | 改一处要改四处                                 | 抽到 `shared.tsx`                      |
| 只有 L1 引导模式                                  | `AssistConfig` 的 L2/L3/L4 没接线              | A9 考试时会需要 L4                     |
| AES / PRNG 没有撤销                               | 答错只能重来整关                               | 信号板块的 `useSignalLevel` 可直接复用 |
| 信号关卡只有 SSR 冒烟，没有点击路径测试           | 事件处理器的 bug 只能靠人眼                    | 引入 jsdom / Playwright 后补           |
| 没有暂停 / 调速                                   | 动画只能看一遍                                 | trace 已具备，缺播放器                 |
| `registry` 里 38 关是纯占位                       | 首页会有大量"待开放"                           | 正常，是刻意的坑位                     |
| S7 / S8 的 `init` 忽略 seed                       | "换一题"只换 seed，不换数据                    | 需要时把载波/脉冲周期接进 Rng          |
| C0–P4 仍是填题/选择题                             | 与信号板块重做前同病；C1 起点错误、C4 事实错误 | 按 §12 重做，先不动代码                |

---

## 10 · 待决问题（需要问用户，不要自己拍板）

1. ~~A9 考试的形态~~ ✅ 已定：八题六维度，考场可查资料但不高亮，按维度给分。
2. **游玩声明**要不要做成 A0 之前的强制一步（点了确认才解锁关卡）？
3. **新板块顺序**：信号世界已收尾；剩下 N / K / L / T / B / R / M / E 的先后未定。
4. **AES-192/256**：A4 目前只做 AES-128，256 的 `i mod 8 == 4` 分支只有文字说明，要不要补成可玩？
5. **A6 是否要"展开到逐格"**：现在是逐层 + 抽查，想全手算 400 步的玩家目前没有开关。
6. **信号音频**：S2 / S5 如果能真的听，说服力会强很多；先做 WebAudio 封装还是先开新板块？

---

## 11 · 下一步建议

按价值排序：

1. **C0–P4 机器化重做** —— 设计稿见 §12。先把 C0 / C1 / P0 / P1 做成垂直切片，停下来玩一次。
2. **Transformer（T0–T3）** —— 需要向量/softmax 部件，概念清晰；和信号板块的"点积、加权和"可以直接复用直觉。
3. **椭圆曲线（E0–E6）** —— 需要曲线绘图与大数运算，最重的一块；复平面部件可以从信号板块借一半。
4. **网络 / 系统 / 形式语法** —— 三块老规划的坑，按兴趣逐个填。
5. **AES 收尾** —— AES-192/256 分支、A6 全手算开关；价值低于新板块。

详细设计（每关玩家做什么、教学点是什么）都在 `docs/boards.md`，**动手前先读那一份**。

## 12 · C0–P4 机器化重做设计（待做，先不动代码）

> 本文只写设计。C0–P4 现在和信号板块重做前是同一个毛病：**玩家在答题，不是在当机器**。
> 重做目标不是"再加点动画"，而是把每一关变成一台有状态、可操作、终局能和参考实现对上的机器。
> 动手前先读这一节和 `docs/boards.md` 的密码学章节。

### 12.1 共同诊断

| 关卡 | 现在是什么                                       | 缺什么                                                                      | 重做后的身份                      |
| ---- | ------------------------------------------------ | --------------------------------------------------------------------------- | --------------------------------- |
| C0   | 4 道孤立题：3 个装字填空 + 1 个 counter 位置选择 | 没有真正装出 16 字状态；常量/密钥/nonce 的布局只靠问答                      | 32-bit 字装配台                   |
| C1   | 12 步 hex 填空                                   | 起点是 c0–c3（常量），不是真实列 (0,4,8,12)；seed 不起作用；没有 4×4 上下文 | ARX 执行单元                      |
| C2   | 只选 4 组对角下标                                | 没跑双轮；seed 被忽略；只考"哪些下标"                                       | 轮调度器                          |
| C3   | 3 个抽查加法 + 1 个选择题                        | 没有"去掉 feedforward 就能反推"的实验；只是算三个和                         | feedforward 加法器 / 可逆性实验员 |
| C4   | 3 道选择题                                       | 没有机器、没有证据；第 2 题选项本身有事实错误（16/12/8 并非都能 SIMD 重排） | 缓存时序审计员                    |
| P0   | 2 个 LCG 填空 + 2 个概念选择                     | 没有状态寄存器、没有时钟、没有"预测/破解"实验                               | 32 位 LCG 状态寄存器              |
| P1   | 3 个 xorshift 填空 + 1 个选择                    | 没有位级视图、没有逆运算、没有周期体感                                      | 移位异或网络                      |
| P2   | 2 个 PCG 填空 + 1 个选择                         | 没有状态推进与输出置换的对照                                                | 输出置换单元                      |
| P3   | 4 个 tempering 填空 + 1 个选择                   | 只做 tempering，根本没碰 624 字状态与状态恢复                               | tempering + 状态恢复工作台        |
| P4   | 1 个 undo + 2 个选择                             | 没有 CSPRNG 的构造，也没有 nonce 重用 / fork / 回溯实验                     | DRBG 调度器                       |

**结论**：C0/P0–P4 基本是 `StepLevel` 问答；C1 最接近机器但起点错误；C2 是点击题；C3/C4 是"计算 + 问答"。
这一批必须像信号世界那样重写 Machine 与 UI，不能只改文案。

### 12.2 统一模板（照信号板块的做法）

每一关都按同一套骨架做：

1. **一个 `Machine<S, O, void>`**：`init` 确定性，`expected` 能驱动 `runToEnd`，`reference` 完整，`step` 纯函数，错误用 `misstep` 表达。
2. **一个主仪表**：玩家所有操作都作用在看得见的状态上。C 章是 16 字矩阵或 4 个 32 位寄存器；P 章是状态寄存器、位阵列、输出对照或状态账本。
3. **规则卡**：当前状态 + 本步输入 → 输出 + 状态怎么变。不要用"请选择正确答案"。
4. **可逆 / 可预测盖章**：每关最后给一个实验结论，而不是选择题。例如 C3"去掉 feedforward 后能不能反推"、P0"能不能从输出预测下一位"、P4"nonce 重用后两条消息的异或是什么"。
5. **撤销 / 重做 / 重来**：把信号板块的 `useSignalLevel` 抽成通用的 `useMachineStack`（或复制一份），不要每关各写一套。
6. **难度手法**：优先复用 A6 的"逐层 + 抽查"和 A4 的"显式授权代做"。比如 C2 只让玩家调度 8 组、每组抽查 1 个字；P3 只让玩家恢复 8 个字，剩下的按按钮交给机器并标记"机器代做"。
7. **禁止纯 option 循环**：可以保留一个概念判断作为收尾，但它前面必须有一次真实操作或实验作为证据。

### 12.3 关卡设计卡

#### C0 · 装配状态 —— 32-bit 字装配台

- **状态**：`words[16]`（4×4，列主序，与 RFC 8439 一致）、`filled[16]`、`phase`。
- **操作**：
  - `packWord {slot, value}`：给 4 个字节，玩家输入小端 32 位字；
  - `placeWord {slot}` / `autoPlace`：把装好的字放进矩阵；
  - `setCounter {value}`、`setNonceWord {index, value}`。
- **流程**：
  1. 常量 4 个字已给（c0–c3），玩家只需确认布局；
  2. 密钥 8 个字：前 4 个手动装，后 4 个可用"信任剩余"；
  3. counter 1 个字 + nonce 3 个字；
  4. 16 格全满后，系统逐字对照 `initialState(key, counter, nonce)`。
- **错误反馈**：把字节序装反时，显示 `0x61707865` vs `0x65787061`，并解释"小端：第一个字节是最低位"。
- **判分真源**：`initialState`；测试断言终局 16 字逐字相等，且每个 `packWord` 等于 `wordFromBytes`。
- **UI**：`WordGrid`（4×4 个 8 位十六进制格）+ 字节带 + 来源面板（常量/密钥/nonce）+ 当前字的字节顺序图。
- **备注**：这是 C 章的地基，先做。

#### C1 · Quarter Round —— ARX 执行单元

- **先修 bug**：起点必须是真实列 `(0,4,8,12)`，不是 `slice(0,4)` 的常量。现有测试 `expect(state.start).toEqual([...CONSTANTS])` 要一起改。
- **状态**：`words[16]`、`group`（默认列 0）、`step`（0..11）、四个寄存器 `a,b,c,d`。
- **操作**：`apply {value}`：每步给一个操作（`a+=b`、`d^=a`、`d<<<=16`…），玩家输入结果；机器更新对应寄存器并写回矩阵。
- **流程**：
  1. 高亮列 0 的 4 个字；
  2. 12 个微操作，逐个显示"当前值 / 操作数 / 运算符"，玩家填结果；
  3. 4 个字写回矩阵；
  4. 其余三列用"机器代做"按钮跑完，显示完整列轮。
- **可视化**：32 位寄存器 + 进位位 + 循环移位环（`RotateRing`）；每次旋转把移出的位画回另一端。
- **判分真源**：真实列上的 `quarterSteps`；测试断言终局 4 字等于 `quarterRound` 的结果，并断言列轮 16 字等于参考实现。
- **备注**：现有 C1 的输入循环可以保留，但要把上下文换对，并删掉"四步做完"这种错误文案（是 12 个微操作）。

#### C2 · 双轮 —— 轮调度器

- **状态**：`words[16]`、`phase: 'column' | 'diagonal'`、`groupIndex`、`diffusion`（每组的改动字数）。
- **操作**：`pickGroup {indices}`：玩家从矩阵里按顺序点出下一组 4 个字；机器校验后**真正执行**该组的 Quarter Round，矩阵更新。
- **流程**：
  1. 列轮 4 组（0-4-8-12 / 1-5-9-13 / 2-6-10-14 / 3-7-11-15）；
  2. 对角轮 4 组（0-5-10-15 / 1-6-11-12 / 2-7-8-13 / 3-4-9-14）；
  3. 每组执行后显示"这一组改了哪几个字"的扩散热图；
  4. 最后一组后对照 `doubleRound(initial)`。
- **判分真源**：`doubleRound`；测试断言终局 16 字等于参考实现，且 8 组顺序正确。
- **UI**：`WordGrid` + 组高亮 + 扩散热图 + 执行 trace。
- **备注**：不要再只选"对角组"；列轮和对角轮都要真的跑。种子要接进 key/nonce，换题要换矩阵。

#### C3 · 加回原状 —— feedforward 加法器 / 可逆性实验员

- **状态**：`initial[16]`、`afterRounds[16]`、`block[16]`、`step`、`experiment: 'add' | 'invert' | 'done'`。
- **操作**：
  - `addBack {slot, value}`：逐字做 32 位加法（抽查 4 个，其余信任）；
  - `invert`：机器用 ARX 逆运算把 `afterRounds` 反推回 `initial`；
  - `feedforwardGate {keep: boolean}`：选择保留/去掉 feedforward，观察可逆性。
- **流程**：
  1. 先做 4 个抽查加法，写出 block；
  2. 做"去掉 feedforward"实验：机器把 20 轮倒着跑，成功回到初始状态；
  3. 加上 feedforward：block = afterRounds + initial；只拿 block 做同样的逆变换，结果不等于 initial —— 除非它已经知道 initial；
  4. 盖章："feedforward 是单向性的来源"。
- **判分真源**：`chachaBlock`；测试断言 block 等于参考；无 feedforward 的逆变换等于 initial；有 feedforward 时，naive 逆变换不等于 initial（因为方程里多了 initial 项）。
- **需要新增的域函数**：`inverseQuarterRound`、`inverseDoubleRound`（都是 ARX 的逆）。
- **备注**：这是 ChaCha 章最该有的"顿悟关"，不要再用三道加法和一个选择题代替。

#### C4 · ARX vs S-box —— 缓存时序审计员

- **状态**：一个 256 字节 S-box（4 条 64 字节缓存行）、16 次查表下标（来自密钥/明文）、`hotLines`、`timingTrace`。
- **操作**：
  - `lookup {byte}`：玩家执行一次 S-box 查表，缓存行 `index >> 6` 变热；
  - `markLine {line}`：玩家标出可疑的缓存行；
  - `recoverByte {candidate}`：从"哪些行被访问"反推一个密钥字节（只给 4 个候选）；
  - `runArx`：跑同样的 16 字节经过 ARX 路径，缓存访问为 0。
- **流程**：
  1. 用 S-box 路径加密一个块，看 4 条缓存行的访问热图；
  2. 从热图反推 1 个密钥字节（限制候选，保证可玩）；
  3. 换成 ARX 路径，再跑一次，热图为空；
  4. 盖章：共享缓存上 ARX 少一条侧信道，代价是纯算术更慢。
- **判分真源**：`index >> 6` 的缓存行、隐藏字节的候选匹配、ARX 路径的访问计数为 0。
- **顺带修事实**：C4 第 2 题的选项要改成"16 和 8 能映射到 SIMD 重排，12 和 7 补扩散"，不要再说"前三者"。
- **备注**：这一关最重；如果时间不够，MVP 只做"热图 + 恢复 1 字节 + 两种实现对照"，不要退回选择题。

#### P0 · LCG —— 32 位状态寄存器

- **状态**：`x`（32 位）、`clock`、`lowBitLane[16]`。
- **操作**：`clock`：执行 `x ← (a·x + c) mod 2³²`；显示乘法/加法的低 32 位与进位；`setX {value}` 换种子。
- **流程**：
  1. 手动跑 4 个时钟，观察寄存器变化；
  2. 再跑 4 个，记录最低位序列（0/1 交替）；
  3. "预测下一位"：给出当前状态，玩家算下一个输出；
  4. "破解"：用 8 位玩具 LCG（a,c 只有 256 种）暴力解出 a,c，再把结论搬回 32 位。
- **判分真源**：`lcgSequence`；测试断言 8 步终值，最低位交替，8 位暴力解出参数。
- **UI**：`RegisterFile` + `BitLane` + 时钟按钮 + 乘法/进位面板。

#### P1 · Xorshift —— 移位异或网络

- **状态**：`x`、`stage`（0..2）、`history`。
- **操作**：`applyStage`：执行 `x ^= x << 13` / `x ^= x >>> 17` / `x ^= x << 5`；位阵列显示哪些位移动/异或。
- **流程**：
  1. 三步逐位执行，观察 32 条位线；
  2. 终值对照 `xorshift32`；
  3. 逆运算：从终值倒推回起点（xor-shift 可逆）；
  4. 盖章：状态只有一个字，周期上限 2³²−1；"看起来随机"不等于"不可预测"。
- **判分真源**：`xorshift32` + 逆函数；测试断言正向终值和逆向回到起点。
- **UI**：`BitLane`（32 位）+ 三阶段接线图 + 逆运算按钮。

#### P2 · PCG —— 输出置换单元

- **状态**：`state`（LCG 状态）、`output`、`lane: 'raw' | 'pcg'`、`history`。
- **操作**：`advance`：LCG 状态推进；`permute`：`x ^= x >>> 18` 然后 `rotl 27`；`switchLane` 对照原始 LCG 输出。
- **流程**：
  1. 跑 8 步，同时记录 raw LCG 与 PCG 输出；
  2. 看低位的周期/规律差异；
  3. 盖章：状态推进与输出解耦，低位规律在输出端被补回来；
  4. 与 P0 的"破解"对照：PCG 的恢复更难，但不是密码学安全。
- **判分真源**：`pcgOutput` / `pcgShift`；测试断言 8 步输出与状态序列。
- **UI**：`RegisterFile` + 两条输出 lane + 低位对照条。

#### P3 · MT19937 —— tempering + 状态恢复工作台

- **状态**：`word`、`temperStep`（0..3）、`recovered[8]`（玩具 MT）、`trusted`（剩余状态）。
- **操作**：
  - `temperStep`：四步位运算逐位执行；
  - `untemper {output}`：对一个输出做逆 tempering；
  - `fillState {index, value}`：把恢复出的状态字填进账本；
  - `trustRest`：剩下的状态字交给机器，标记"机器代做"。
- **流程**：
  1. 先做 4 步 tempering，看位阵列；
  2. 用 8 个输出逆 tempering，恢复 8 个状态字（**玩具 MT，N=8**）；
  3. 展示"真实 MT 是 624 个字，所以 624 个输出就够"；
  4. 盖章：tempering 可逆 → MT 在密码学意义上不可预测是假的。
- **判分真源**：`temper` / `undoLastTemper`，玩具 MT 的 `state` 数组；真实 MT 的 624 输出恢复测试放域测试，不放进 UI。
- **UI**：`BitLane` + `StateLedger`（8 格 + 624 计数器）+ 信任剩余按钮。
- **备注**：不要把 624 个格子全做成交互，玩家会疯；用玩具 + 说明。

#### P4 · CSPRNG —— DRBG 调度器

- **状态**：`key`、`nonce`、`counter`、`pool`（熵池）、`forked`、`ratcheted`。
- **操作**：
  - `generate`：用 ChaCha20 生成密钥流；
  - `setNonce {value}`：换 nonce；
  - `fork`：复制当前状态（模拟 fork）；
  - `ratchet`：用当前输出重新派生 key/state；
  - `reseed {entropy}`：从熵池补种。
- **流程**：
  1. nonce 重用：同一 key/nonce 生成两次，异或两条密文/明文，消息直接暴露；
  2. fork：复制状态后两个进程输出完全相同；
  3. ratchet：每输出一次就更新状态，回溯拿不到过去；
  4. 盖章：CSPRNG 要的是"不可预测 + 前向安全"，不是"统计性质好"。
- **判分真源**：`chachaBlock` 的输出、nonce 重用后的异或、fork 输出相等、ratchet 后旧状态不可恢复。
- **UI**：DRBG 面板 + nonce 账本 + fork 树 + ratchet 时间线。
- **备注**：这是全章最有安全感的关卡；和 C3 的"可逆性"、C4 的"侧信道"形成三角。

### 12.4 新增 / 复用的 UI 部件

| 部件           | 用途                                        | 备注                                                  |
| -------------- | ------------------------------------------- | ----------------------------------------------------- |
| `WordGrid`     | 4×4 个 32-bit 字，可高亮/可点选             | C0/C1/C2/C3 共用；AES 的 `Matrix` 是字节，不要硬改    |
| `RegisterFile` | 4 个 32-bit 寄存器 + 进位/状态位            | C1/P0/P2                                              |
| `BitLane`      | 32 条位线，显示移位/异或/循环               | P1/P3；可从 `BitStack` 拆出来                         |
| `RotateRing`   | 循环移位环，移出的位回到另一端              | C1                                                    |
| `CacheGrid`    | 4 条 64 字节缓存行 + 热度                   | C4                                                    |
| `StateLedger`  | 状态字账本，可填/可信任                     | P3                                                    |
| `ForkTree`     | fork 后的两条相同输出链                     | P4                                                    |
| `LabShell`     | 阶段条 + 规则卡 + 信息/安全账本 + 撤销/重做 | 从 `SignalShell` 抽通用壳；信号板块先用着，不急着改名 |

**复用**：`Matrix`、`ShiftBoard`、`BitStack`、`WordInput` 已有类似能力；先看能不能包一层，别再复制第四份 `QuadInput`。

### 12.5 需要补的域函数

- `chacha`：`inverseQuarterRound`、`inverseDoubleRound`（C3 的倒推实验）。
- `prng`：`xorshiftInverse`（P1）、`lcgSolve8`（P0 的玩具破解）、`Mt19937Small`（P3 的 N=8 玩具）、`mtRecoverState`（真实 624 输出的域测试）。
- `cache` / `c4`：`sboxCacheLine(index) = index >> 6`（C4），纯函数，放在 `domains/chacha` 或新 `domains/cache` 均可，但必须能在 Node 里测。

### 12.6 现有代码怎么处置

- `src/chapters/chacha-levels.ts`：重写 C0–C4。C1 的 `slice(0,4)` 必须删；C4 的事实错误必须改。
- `src/ui/ChaChaLevels.tsx`：重写 UI；不要继续在 `Section` 里堆问答。
- `src/chapters/prng-steps.ts` + `src/ui/PrngLevels.tsx`：P0–P4 全部改 Machine；`StepLevel` 在 P 章不再使用。
- `src/core/steps.ts` + `src/ui/StepLevel.tsx`：如果 P 章改完后没有别的用户，可以删；删前 `grep` 确认。`WavePlot` 仍可能被其它地方用，单独判断。
- `tests/chacha-levels.test.ts` / `tests/prng-levels.test.ts`：按新终局重写；旧的"题数/答案"断言不要保留。
- `registry` 里的 C0–P4 已经是 `ready: true`，不用改注册；只改实现和文案。

### 12.7 验收标准（每条都要）

1. 每关一个 `Machine`，`runToEnd` 能自动通关，`reference` 完整。
2. **终局 ≡ 参考实现**：C0 16 字、C1 列轮、C2 双轮、C3 block、C4 缓存访问、P0 序列、P1 xorshift、P2 PCG、P3 状态账本、P4 nonce/fork/ratchet 输出。
3. 至少一个"错误操作"的反例测试（字节序、列组、未翻转/未加回、nonce 重用等）。
4. 每关至少一个**非选择题**操作；不能出现"点 3 次选项就通关"。
5. 每关有规则卡、状态仪表、撤销/重做；重来/换题不改变同 seed 的确定性。
6. 渲染冒烟 + 后半段渲染（照 `tests/render.test.tsx` 的 `withSignalState` 手法）。
7. `npm run check` 绿、`vite build` 通过。

### 12.8 实施顺序

1. **地基**：抽 `useMachineStack` / `LabShell`，做 `WordGrid`、`RegisterFile`、`BitLane`；修 C1 的真实列与测试。
2. **垂直切片**：C0、C1、P0、P1。做完停下来玩一次，确认"取字/进位/移位"的手感。
3. **第二轮**：C2、C3、P2、P3（含玩具 MT 与 624 说明）。
4. **攻防关**：C4（缓存审计）、P4（DRBG）。这两关最重，设计稿先按 MVP 做，玩过再扩。
5. **收尾**：删旧 `StepLevel` 路径、更新 `docs/boards.md` 的 C/P 状态、`HANDOVER` 测试数与版本。

### 12.9 开放问题

1. **C4 的保真度**：缓存行模拟是抽象成 4 行、还是按真实 64 字节偏移？MVP 建议 4 行 + 1 个密钥字节恢复，不要做完整攻击。
2. **P3 的规模**：玩具 MT（N=8）足够讲清"tempering 可逆 → 状态可恢复"；真实 624 的完整恢复只放域测试，还是也给一个"信任剩余"的 UI？
3. **C1 的粒度**：只做一个真实列（12 微操作），其余三列机器代做；还是四列都手动（48 微操作）？建议先一个列，玩过再决定。
4. **壳的复用**：`SignalShell` 是否直接改名抽成通用 `LabShell`，还是先复制一份给 C/P，等稳定后再合并？建议先抽 hook，壳先复制。

---

## 13 · 一句话给接手者

这个项目的全部难度不在算法，在于**诚实地把过程摊开**：每一格、每一轮、每一个中间值都得是真的。
你新增任何东西时，只要问一句「这条路径和参考实现逐字节对得上吗」，剩下的都好办。
