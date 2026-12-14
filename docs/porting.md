# 移植层边界 / The porting layer

这个包不是「另一个 dsh-purge」，而是把上游 `dsh-purge-community` 移植到只读 iOS 宿主上的**适配层**。判断一段代码该不该出现在这里的标准只有一条：**没有它，上游能不能在只读引擎树上跑起来。** 能跑的部分一律保持上游原样。

This package is not "another dsh-purge" — it is an **adapter** that ports upstream `dsh-purge-community` onto a read-only iOS host. One test decides whether code belongs here: **would upstream still run on a read-only engine tree without it?** If yes, the code stays exactly as upstream.

## 一、哪些是上游的 / What stays upstream

| 模块 | 归属 | 说明 |
|---|---|---|
| `lib/patches/*.mjs`（74 条补丁表） | 上游 | 补丁内容、`pattern` / `replace` / `markers` 一律不动 |
| 匹配与落地引擎（`core.js` 主体） | 上游 | 逐字子串匹配、`already` 幂等、`missing_file` 判定 |
| 面板与演练台（`packages/purge-panel/**`） | 上游 | 只加了一行状态条（`iOS 副本 N/N`） |
| 更新器、修复器、卸载器主体 | 上游 | 只改了「卸载时怎么处理副本」一处 |
| 预设、技能、市场条目 | 上游 | 内容随上游；只改包身份字段 |

这些地方出问题，应该先看上游是否也有同样问题，再判断是不是移植层引入的。

## 二、哪些是移植层加的 / What this layer adds

| 文件 | 职责 | 为什么必须在这里 |
|---|---|---|
| `lib/ios/detect.mjs` | 引擎 / profile / 可写性探针 / 引擎指纹 | 上游假定引擎可写，没有这个概念 |
| `lib/ios/shadow.mjs` | 整 scope 镜像 + 依赖闭包 + 两道闸门 + 落地 + 回滚 | 上游的「应用」直接写引擎树，在只读树上必定失败 |
| `lib/ios/state.mjs` | `state.json` + 就绪哨兵 `.ios-shadow-ready` + 同步锁 | 需要判断「副本是否可信」，上游没有这个状态 |
| `lib/ios/hotpath.mjs` | 热路径：state + 哨兵 + 指纹三条都过才返回副本 | 让 `findAiBase()` 能便宜地判断该用哪棵树 |
| `lib/ios/lifecycle.mjs` | 启动时决定铺 / 补缺包 / 过期重建 | 宿主启动即定型，错过就没有第二次机会 |
| `lib/ios/boost.mjs` | 重试层：逐轮采样 + 模型回退 + 重试日志 | 上游只换话术不换采样/模型，硬拒时改说法无效 |
| `bin/dsh-purge-ios.mjs` | CLI（`status` / `check` / `sync` / `rollback` / `boost` / `doctor`） | 面板不可用时唯一的观测与操作面 |

重试层不新增钩子：它挂在 `iosLifecycle.attach()`（已钉住的第 2 处）里注册，因此仍只有五处交点。它复用上游的臂梯子与拒答判定，只补"采样与模型"——不重写检测，也不另起一套重试。

与上游源码的交点只有五处，改任何一处都要过 `test/ios-anchors.test.mjs`：

1. `lib/core.js`：`findAiBase()` / `enumeratePatchAiBases()` 先看副本；
2. `lib/index.js`：`patchHost()` 替换 4 处 `resolveInstance().host`，`apply()` 挂生命周期；
3. `lib/uninstall.js`：副本模式下不再逐条还原，末尾 `removeShadow()`；
4. `packages/purge-panel/src/components/page.js`：状态栏加 `iOS 副本 N/N`；
5. `package.json` / `cordis.patch.yml`：包身份与更新源。

## 三、为什么不是薄封装 / Why not a thin wrapper

薄封装（依赖 `dsh-purge-community`，只覆盖读写路径）在语义上最干净，但在这个宿主上有三个硬问题：

- **断网与依赖**：iOS 端常年离线，插件依赖装不进来；薄封装把「能不能用」交给了 npm 解析。
- **双实例**：同一个包在 `/opt` 与 profile 各有一份，运行时报 `prompt section ... already registered`；要避免只能整 scope 铺平，而整 scope 铺平本来就要接管解析。
- **身份与更新源**：薄封装仍要改上游包的身份与更新地址，否则两个包在插件列表里互相覆盖。

所以选择整份并入：**用代码体积换离线可用与单一身份**。代价是跟版要跑脚本，收益是装一个包、断网也能用。

## 四、跟版时的红线 / Red lines when syncing

`scripts/sync-upstream.mjs` 覆盖上游文件后，只允许 `scripts/apply-ios-hooks.mjs` 重新钉回上面五处。以下改动一律不接受：

- 为了让某条补丁在 iOS 上「能打上」而改 `pattern`（宁可 `pending`，不要模糊匹配）；
- 在 `apply` 路径上绕过闸门一 / 闸门二（版本不一致、副本加载不了时必须中止）；
- 同进程 import 副本，或把冒烟测试改成就地检查；
- 只铺补丁目标包（会产生双实例）；
- 改包名 / `SOURCE_REPO` / `cordis.patch.yml` 自引用。

## 五、怎么判断一个 bug 属于哪层 / Which layer owns the bug

| 现象 | 先看 |
|---|---|
| 某条补丁 `pending` / 打不上 | 上游：`pattern` 是否对得上当前 DSH 版本 |
| 面板数字与实际不符 | 上游口径 vs `status` 输出 |
| 副本没铺、铺一半、哨兵缺失 | 移植层：`lib/ios/shadow.mjs`、`lifecycle.mjs` |
| 重启后仍读 `/opt` | 移植层：`hotpath.mjs` 的三条凭据、`state.json` |
| 卸载后引擎起不来 | 移植层：`uninstall.js` 的副本模式分支 |

---

## English

This is an adapter, not a competing fork. Code stays here only if upstream cannot run on a read-only engine tree without it; everything else remains upstream verbatim — the 74-entry patch table, the matching engine, the panel, the updater.

The layer adds `lib/ios/{detect,shadow,state,hotpath,lifecycle}.mjs` and the CLI, and touches upstream in exactly five places (both `findAiBase` / `enumeratePatchAiBases` resolution points, `patchHost()` plus the lifecycle hook, the uninstall copy-mode branch, one status row in the panel, and the package identity).

A thin wrapper was rejected for three reasons: iOS is usually offline so plugin dependencies cannot be resolved; keeping one instance requires the whole scope mirrored, which means owning resolution anyway; and the identity plus update source still have to change or the two packages overwrite each other. Vendoring trades code size for offline usability and a single identity; the cost is running the sync script on each upstream release.

When syncing, the only permitted changes are the five hooks re-pinned by `scripts/apply-ios-hooks.mjs`. Never loosen a patch `pattern` to make it apply, never bypass either gate, never import the mirror in-process, never mirror only the patch-target packages, and never touch the package identity.
