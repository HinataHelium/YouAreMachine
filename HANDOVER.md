# HANDOVER · 交接文档

> 给下一个接手的人（或 AI）。读完这一页就该知道：项目在哪、规矩是什么、下一步干什么、以及哪些坑已经踩过了。
> 最后更新：v0.10.0（信号世界九关重构完成、全部可操作、342 项测试全绿之后）。

---

## 0 · 30 秒速览

| 项       | 值                                                       |
| -------- | -------------------------------------------------------- |
| 项目     | You Are Machine —— 扮演机器的硬核教学游戏                |
| 技术栈   | TypeScript + React 19 + Vite，纯前端，无后端             |
| 包管理   | **npm**（不是 pnpm，本机没装）                           |
| 版本     | 0.10.0                                                   |
| 测试     | **342 项全绿**，`npm run check` 必须为 0                 |
| 已实现   | AES 10 关 + ChaCha20 5 关 + PRNG 5 关 + 信号世界 9 关    |
| 规划     | 七板块共 67 关，其中 38 关是占位（`ready: false`）       |
| 现在该做 | 椭圆曲线（E0–E6）或 Transformer（T0–T3）；信号板块已收尾 |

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

| 债                                                | 影响                              | 建议                                   |
| ------------------------------------------------- | --------------------------------- | -------------------------------------- |
| 没有浏览器交互测试                                | 动画与手感全靠人眼                | 有 GUI 自动化时补 Playwright           |
| `styles.css` 2833 行单文件                        | 改样式容易撞车                    | 按板块拆成 `styles/*.css`              |
| `QuadInput` / `WordInput` 在 A4/A6/A7/A8 各写一份 | 改一处要改四处                    | 抽到 `shared.tsx`                      |
| 只有 L1 引导模式                                  | `AssistConfig` 的 L2/L3/L4 没接线 | A9 考试时会需要 L4                     |
| AES / PRNG 没有撤销                               | 答错只能重来整关                  | 信号板块的 `useSignalLevel` 可直接复用 |
| 信号关卡只有 SSR 冒烟，没有点击路径测试           | 事件处理器的 bug 只能靠人眼       | 引入 jsdom / Playwright 后补           |
| 没有暂停 / 调速                                   | 动画只能看一遍                    | trace 已具备，缺播放器                 |
| `registry` 里 38 关是纯占位                       | 首页会有大量"待开放"              | 正常，是刻意的坑位                     |
| S7 / S8 的 `init` 忽略 seed                       | "换一题"只换 seed，不换数据       | 需要时把载波/脉冲周期接进 Rng          |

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

1. **Transformer（T0–T3）** —— 需要向量/softmax 部件，概念清晰；和信号板块的"点积、加权和"可以直接复用直觉。
2. **椭圆曲线（E0–E6）** —— 需要曲线绘图与大数运算，最重的一块；复平面部件可以从信号板块借一半。
3. **网络 / 系统 / 形式语法** —— 三块老规划的坑，按兴趣逐个填。
4. **AES 收尾** —— AES-192/256 分支、A6 全手算开关；价值低于新板块。

详细设计（每关玩家做什么、教学点是什么）都在 `docs/boards.md`，**动手前先读那一份**。

## 12 · 一句话给接手者

这个项目的全部难度不在算法，在于**诚实地把过程摊开**：每一格、每一轮、每一个中间值都得是真的。
你新增任何东西时，只要问一句「这条路径和参考实现逐字节对得上吗」，剩下的都好办。
