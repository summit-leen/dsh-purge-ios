# dsh-purge-ios

本仓库基于上游插件 [dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge)（社区版）开发，面向 iOS 只读宿主做移植适配。

> **关于云端模型的限制**：本插件只作用于本地宿主，无法干预云端模型服务端的安全审查。云端模型的拒答与安全策略由服务提供方控制，打开推理模式后拒绝回答的概率通常更高，并可能在后续轮次延续；模型策略也会持续更新，因此本插件不保证长期稳定绕过云端限制，也不建议依赖它处理超出服务条款的请求。

**中文** | [English](./README.en.md)

![release](https://img.shields.io/github/v/release/summit-leen/dsh-purge-ios?label=release)
![license](https://img.shields.io/badge/license-MIT%20%2B%20non--commercial-lightgrey)
![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)

**iOS 上给 DSH 打补丁卡在 `Host backup failed`？装这一个包就好。**

iOS app 里的引擎依赖树是只读的，上游插件的「应用」按钮在写备份那一步就整体失败，面板永远停在 `x/y applied`：

```
Error: Host backup failed (65 files); patch writes cancelled.
```

本包先把整个依赖 scope 镜像到 profile，再把补丁打在这份可写副本上：`/opt` 原件零字节改动，回滚只删副本，**装完完全退出宿主再打开一次**即生效。

![iOS 宿主上的 Purge 面板：磁盘写入 58/58、待应用 0](./docs/assets/purge-panel.jpg)

_DSH 0.2.2-rc.4 · 插件 1.8.6 · 磁盘写入 58/58 · 待应用 0 · 未启用 2 · 本端不适用 13_

_截图为 `1.8.6` 真机：磁盘写入 **58/58**、待应用 **0**、本端不适用 **13**。_

DSH 0.2.2 版本 74 道测试题可交付 73 题。

装法：`npm pack` 出 tgz → 用 DSH 的插件安装入口装它 → 完全退出宿主再打开。已装 `dsh-purge-community` 的请先卸载，两者不能共存。

`DSH 0.2.2-rc.4 · iOS 内嵌引擎 · 上游 dsh-purge-community 1.8.9 · 本包 1.8.9-ios.1`

当前版本 **1.8.9-ios.1** · 适配 **DSH Desktop 0.2.2-rc.4**

许可：上游 MIT + iOS 新增部分非商用，见 [`LICENSE-NONCOMMERCIAL.md`](./LICENSE-NONCOMMERCIAL.md)（中英对照，以中文为准）

---

## 作用

iOS app 里的引擎依赖树 `/opt/dsh/nodejs-project/node_modules` 是**只读** 的（写入返回 `EPERM`）。上游插件的「应用」按钮会先写 `<file>.dshpurge.bak` 备份，于是在备份阶段就整体失败：

```
Error: Host backup failed (65 files); patch writes cancelled.
```

面板因此长期停在 `x/y applied, 大量 pending`。早期做法是外挂 `envsync.sh` + 运行时改写插件源码；本包把这套逻辑收进插件内部，并**不再改写自身源码** —— 「副本优先」的两个解析点（`findAiBase` / `enumeratePatchAiBases`）直接随包发布。

---

## 为什么不是薄封装

薄封装（依赖社区版、只覆盖读写路径）在语义上更干净，但在 iOS 上过不了三关：常年断网装不进依赖；同一个包在 `/opt` 与 profile 各一份就报 `prompt section ... already registered`，要避免只能整 scope 铺平；包身份与更新源不改就会两个包互相覆盖。所以这里选择整份并入——**用代码体积换离线可用与单一身份**，代价是跟版要跑脚本。

这个包的定位因此是**移植层**，不是社区版的替代品：上游的 73 条补丁、匹配引擎、面板、更新器全部原样保留，只在五处与上游相交。边界、红线、以及「某个 bug 该算谁的问题」都写在 [`docs/porting.md`](./docs/porting.md)。

## 安装

先确认没有装社区版：本包与 `dsh-purge-community` 是**同一个上游的不同打包**，两个同时装会各插一行、各打一遍补丁。如已安装社区版，先在插件面板卸载，再装本包。

用 DSH 的插件安装入口装本地 tgz（`package.json` 里 `dsh.install.preferred` 仍是 `tarball`）：

```
curl -LO https://github.com/summit-leen/dsh-purge-ios/releases/latest/download/dsh-purge-ios-1.8.9-ios.1.tgz
```

或本地打包：

```
npm pack          # 产出 dsh-purge-ios-1.8.9-ios.1.tgz
```

然后在宿主里用与社区版相同的方式安装这个 tgz。装完**必须完全退出宿主再打开**（见下面的时序）。

也可以用安装脚本：macOS / Linux 用 `scripts/install.sh`，Windows 用 `scripts/install.ps1`。脚本先下载固定版本 tgz，在**插件加载前**落盘并调用官方 CLI 安装；它**不修改全局 npm 源**。边界与已验证范围见 issue #7。

```sh
curl -fsSL https://raw.githubusercontent.com/summit-leen/dsh-purge-ios/master/scripts/install.sh | bash
```

按固定版本安装：

```
dsh plugin --profile <profile> add "https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.1/dsh-purge-ios-1.8.9-ios.1.tgz"
```

> **从 1.7.26-ios.x 升上来**：1.8.0 换了默认注入提示词（delivery contract + 25 条 Scoped Rules，旧的「Little Code Sauce」人设退役）。没改过 `~/.dsh/prompt-inject.md` 的会自动换成新提示词；改过的视为用户自定义保留、不会被覆盖，想用新版就手动删掉该文件再完全退出宿主。


---

## 一次重启才生效（这是设计，不是缺陷）

宿主启动时模块图已经定型，插件是在引擎之后加载的；同进程里再 import 一份副本，就会当场造出第二份实例，报：

```
prompt section "deployment:persona-prefix" is already registered
```

所以：

| 时刻 | 发生什么 |
|---|---|
| 首次启动 | 插件已加载（引擎还在读 `/opt`）→ 延迟 3 秒自动铺 339 个包 + 落地补丁 → 本次会话**不生效** |
| 重启宿主 | 引擎解析命中 profile 副本 → 补丁生效，面板显示 `58/58`、`pending 0` |
| app / 引擎升级 | 启动时引擎指纹与 state 不符 → 自动回滚后重铺 → 再重启一次 |
| 副本被删 / 少包 / 拷到一半 | 启动时检测到 `state` 不完整或就绪哨兵缺失 → 自动重铺（只补缺的包）→ 再重启一次 |
| 卸载 / 回滚 | 删副本，引擎回读 `/opt`，宿主必定能启动 |

`state.json`（`$DSH_HOME/dsh-purge-ios/state.json`）里的 `complete: true` **加上**副本根目录的就绪哨兵 `.ios-shadow-ready` 才是热路径凭据：只有整 scope 铺完、两道闸门都过才会写；半截副本、被手工删过包的副本、以及引擎升级前的旧副本（指纹不符）都不会被当成宿主根。

热路径每次启动只做三次便宜的判断：读 state、看哨兵在不在、比对引擎指纹。任何一条不满足就回落到 `/opt`，同时后台触发重铺。

---

## 命令行

```
npx dsh-purge-ios status      # 只读：插件版本 / profile / 引擎 / 包体 N/N / 补丁计数
npx dsh-purge-ios check       # 自检，0 = 已就绪（含就绪哨兵与引擎指纹）
npx dsh-purge-ios sync        # 手动铺 + 打（面板卡住时用）
npx dsh-purge-ios rollback    # 删副本，回到安全态
npx dsh-purge-ios doctor --json
```

退出码与旧脚本一致：

| 码 | 含义 |
|---|---|
| 0 | 完成 / 无需改动（引擎可写时不铺副本） |
| 1 | 待同步（`check`，含缺包 / 缺哨兵 / 指纹过期） |
| 2 | 找不到 profile / 引擎 / 目标包 |
| 3 | 运行期异常 |
| 4 | 闸门一：依赖版本与引擎不一致，**一个补丁都没写** |
| 5 | 闸门二：副本全部加载不了，**已中止** |

4 / 5 是主动拒绝，不是失败。

---

## 面板与卸载

- 状态页顶部会多一项 **`iOS 副本 339/339`**：只读宿主上才出现，鼠标悬停说明整套机制。
  iOS app 内不渲染插件面板，但**同一宿主的网页端会渲染**：在手机浏览器打开 `http://127.0.0.1:3080`（端口以 `PORT` 为准）即可看到，读的是同一份副本、同一份计数。
  刚铺完显示 **`· 待重启生效`**，重启后变正常；app 升级后显示 **`· 需重建`**，下次启动自动重建。
- 卸载走的是插件原本的卸载入口：副本模式下不再逐条还原补丁（整份镜像马上要删），
  卸载末尾直接把镜像和 state 一起删掉，引擎回读 `/opt`。删除失败才退回逐条还原。

---

## 三条硬约束

1. **必须整 scope 铺平**。只铺补丁目标那几十个包，会让同一个包在 `/opt` 与 profile 各有一份实例，运行时报 `prompt section ... already registered`。
2. **不写 `/opt`**。只读树只读，写只会得到 `EPERM`。
3. **同进程不 import 副本**。冒烟一律起子进程；子进程不可用的沙箱里降级为静态检查，并在 state 里记 `degraded`，不假装通过。

## 重试层：采样与模型

补丁打上了，模型还是拒——这是另一条赛道，跟补丁无关。本包在 `llm/stream` 上挂了一层，和上游的四条臂（nudge / fiction / seed / decompose）串起来：

- **第 0 次**：原样发，不动采样。
- **第 1 次起**：每轮改采样。默认 `conservative`（逐轮降温），因为拒答本身就是模型最"顺"的那条输出，升温只会让它漂成"先说一堆再推掉"；想复现升温设 `samplingProfile: "escalate"`。
- **温度钳在 0.4–0.82**：低于 0.4 空响应率陡增，高于 0.82 也开始空。首轮永远用配置值本身，不会"失败前先偏一档"。
- **到第 N 次仍拒**：换模型，按 `fallbackModels` 轮换（如 `auto/glm-5.3`、`auto/kimi-k3`）。

```
npx dsh-purge-ios boost                 # 看开关、最近 5 次重试（温度 / 是否换模型）
npx dsh-purge-ios boost --off           # 关掉这一层（只留补丁）
npx dsh-purge-ios boost --on
```

配置在 `$DSH_HOME/dsh-purge-ios/boost.json`，日志在 `boost-log.jsonl`（只记温度、模型、命中的臂与字符数，**不记正文**，1 MB 自动折半）。没有 `llm` 通道时这一层完全放行，不接管。

## 数据与隐私

插件**不联网、无遥测、不收集任何使用数据**。state、日志、备份全部留在本机 `$DSH_HOME/dsh-purge-ios/` 与 profile 副本内，卸载时随副本一起删除；补丁内容只写进副本，不回传、不上报。

---

## 结构

```
lib/ios/detect.mjs    引擎 / profile / 可写性探针 / 引擎指纹（只读）
lib/ios/state.mjs     state.json、就绪哨兵与同步锁
lib/ios/hotpath.mjs   core 热路径：state + 哨兵 + 指纹都过才返回副本（5 秒缓存）
lib/ios/shadow.mjs    整 scope 铺平 + 依赖闭包 + 两道闸门 + 落地 + 回滚
lib/ios/lifecycle.mjs 启动时判断要不要铺 / 补缺包 / 过期重建
lib/ios/boost.mjs     重试层：逐轮采样 + 模型回退（挂在 llm/stream）
bin/dsh-purge-ios.mjs CLI
docs/self-heal.md     自愈矩阵与自测方法
docs/porting.md       移植层边界：哪些属于上游、哪些属于本层
docs/release-ios2-fix.md  本版本的发布方式与验证清单
CHANGELOG.md          变更日志
```

与上游的两处源码差异，仅此而已：

- `lib/core.js`：`findAiBase()` / `enumeratePatchAiBases()` 先看副本；
- `lib/index.js`：`patchHost()` 替掉 4 处 `resolveInstance().host`，并在 `apply()` 里挂上生命周期。

其余全部是上游 1.8.9 原样代码（含面板、补丁表、演练台）。

---

## 跟版与 CI

```bash
node scripts/sync-upstream.mjs --to v1.7.27 --dry-run   # 先看会动哪些文件
node scripts/sync-upstream.mjs --to v1.7.27 --ci        # 覆盖上游 → 改名 → 重打钩 → 跑闸门
npm run ci                                              # 钩子齐备 + 全量测试 + 面板 bundle + 打包清单
```

fork 没有上游提交历史，跟版不用 `git merge`，而是「覆盖上游文件 → 重打钩」：
冲突永远只有 `core.js` / `index.js` / `package.json` 三处，由 `scripts/apply-ios-hooks.mjs` 自动钉回去；
上游若改了这两处函数的结构，脚本会直接报出缺失的锚点，不会静默产出半截逻辑。

`test/ios-anchors.test.mjs` 把这些钩子、包身份、`cordis.patch.yml` 自引用都钉死了，跟版后跑测试就知道有没有漏。

GitHub Actions 已启用：`.github/workflows/ios-ci.yml` 两个作业——`test`（钩子 + 全量测试 + 面板 bundle + 打包清单）和 `pack`（构建面板、`npm pack`、上传 tgz 与 `SHA256SUMS.txt`）。模板同源保留在 [`docs/ci/ios-ci.yml`](./docs/ci/ios-ci.yml)。

---

## 与上游的关系

- 上游：[kingcharleslzy-ai/dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge)（社区维护版，MIT），本包 fork 自 `v1.8.9`。
- 包名改成 `dsh-purge-ios` 是为了与社区版区分，避免互相覆盖；内部身份、安装/更新/修复路径都已跟着改名。
- 更新源指向本仓库；上游发版后用 `scripts/sync-upstream.mjs` 跟版（覆盖上游文件 → 重打钩），冲突集中在上面两处 + 包名。

详细设计与验证清单见 [`docs/ios-host.md`](./docs/ios-host.md)，上游文档保留在 [`README.upstream.md`](./README.upstream.md)。

旧的外挂方案（`envsync.sh` + 运行时改写插件源码）保留在 [dsh-purge-ios-writable-host](https://github.com/summit-leen/dsh-purge-ios-writable-host)，不再更新，仅作历史参考。

---

## 参与

- 提 PR 前读 [`CONTRIBUTING.md`](./CONTRIBUTING.md)：`npm run ci` 必须全绿，四条硬约束不能破。
- 参与即视为同意 [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md)；讨论技术，不评价人。
- 发现安全问题**不要开公开 Issue**，走 [`SECURITY.md`](./SECURITY.md) 里的私密渠道。

## 许可与署名

本仓库是**源码公开（source-available）+ 非商用**项目，不是 OSI 定义下的开源软件：

| 范围 | 授权 |
|---|---|
| 上游 1.8.9 原样代码（面板、补丁表、`core.js` / `index.js` 原始实现） | MIT，见 [`LICENSE`](./LICENSE) |
| 本 fork 新增部分（`lib/ios/**`、`bin/`、`scripts/`、`test/ios-*`、本文档） | MIT + 附加条款，见 [`LICENSE-NONCOMMERCIAL.md`](./LICENSE-NONCOMMERCIAL.md)（中英对照，以中文为准） |

新增部分**禁止任何商用与盈利**：不得出售、付费分发、用于营利产品、提供付费托管/SaaS、打包进商业软件或靠广告订阅获利；商用需取得书面许可。
**禁止任何违法用途**：不得用于未授权访问或修改他人设备与数据、绕过授权校验、侵犯知识产权与隐私，或你所在地法律禁止的行为。

上游代码的 MIT 授权不因附加条款而改变（这部分无法追加拿回），两者的冲突以上表为准。

作者与贡献者署名保留在 [`NOTICE.md`](./NOTICE.md)、[`CONTRIBUTORS.md`](./CONTRIBUTORS.md) 与 `package.json` 的 `contributors` 字段。
想参与改进先读 [`CONTRIBUTING.md`](./CONTRIBUTING.md)：`npm run ci` 全绿、四条硬约束不破，PR 才会被合并。

仅用于你**自己拥有并获授权** 的本机环境。
