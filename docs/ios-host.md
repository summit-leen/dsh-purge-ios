# iOS 只读宿主：设计与验证

本文件说明 `dsh-purge-ios` 相对上游 `dsh-purge-community` 到底改了什么、为什么必须这样改，
以及上线前必须在真机上验证的几件事。

先看边界：[`docs/porting.md`](./porting.md) 划清了哪些属于上游、哪些属于移植层、跟版时哪些不能动；本文件讲的是这些钩子背后的机制。

## 1. 问题边界

| 事实 | 影响 |
|---|---|
| iOS app 内引擎依赖树 `/opt/dsh/nodejs-project/node_modules` 只读，写探针返回 `EPERM` | 上游「应用」在备份阶段就失败，补丁永远 pending |
| 目录权限位显示 `drwxr-xr-x`，看起来可写 | 不能用 `stat` 判断，必须真写一次探针 |
| 宿主进程启动时模块图定型，插件在引擎之后加载 | 铺副本无法让本次会话生效，必须重启一次 |
| profile 里的同名包会被优先解析 | 副本可以「顶替」只读树，原件零改动 |

## 2. 关键决策

### 2.1 单包 fork，不做外挂脚本

旧方案（`envsync.sh` + `run.mjs`）在运行时用字符串锚点改写插件自己的 `core.js` / `index.js`。
上游一改版就可能「锚点未命中」，而且必须依赖 `bash` / `curl` / `sha256sum`。

fork 之后：

- 「副本优先」直接写进 `core.js` 的两个解析函数，不再有运行时改源码；
- 不再有 `.bak-envsync-*` 还原物，回滚只删副本；
- 全部逻辑是 Node，iOS 沙箱里不需要 shell 工具链；
- 包完整性由 npm tgz 保证，不需要下载分片 + sha256。

### 2.2 整 scope 铺平，而不是只铺目标包

`module-redirects.mjs` 的 hook 只在「找不到」时回退引擎，解析是就近的：

| 铺法 | 每个包的实例数 | 结果 |
|---|---|---|
| 不铺 | 1（都在 `/opt`） | 能启动，补丁全 pending |
| 只铺一部分 | 部分包 2 份 | `persona` 之类全局唯一注册的包撞名，会话起不来 |
| 整 scope 全铺 | 1（都在 profile） | 能启动，补丁全绿 |

所以 `scopePackages()` 始终按 `@deepseek-ai` + `@earendil-works` 全量走，没有「只铺目标」的开关。

### 2.3 补丁在子进程里落地

`applyPatchesAllHosts()` 内部走 `enumeratePatchAiBases()`。若在主进程直接调用：

- 状态还没写成 `complete`，热路径不会返回副本 → 解析到只读的 `/opt` → 抛 `Host backup failed`；
- 即使写成 complete，主进程 import 副本也可能造成第二份实例。

所以落地固定起子进程，并用 `DSH_PURGE_IOS_BASE` 把目标根钉到副本。子进程不可用时才回退主进程（临时设同一个环境变量）。

## 3. 生命周期

```
插件加载 (apply)
  └─ iosLifecycle.attach()            # 延迟 3s，unref，不阻塞启动
       ├─ 引擎可写        → 什么都不做（普通 Web/桌面宿主行为不变）
       ├─ 只读 + 无 state → shadow.sync()   # 铺 + 闸门 + 打补丁 + 写 state
       ├─ 只读 + 指纹变   → rollback() → sync()
       └─ 只读 + 指纹一致 → 什么都不做
```

state（`$DSH_HOME/dsh-purge-ios/state.json`）：

```json
{
  "schema": 1,
  "complete": true,
  "engineFingerprint": "…",
  "shadowAiBase": "…/profiles/web/node_modules/@deepseek-ai",
  "gate": { "deps": { "checked": 247, "bad": 0 }, "smoke": { "mode": "subprocess", "ok": 45, "failed": 0 } },
  "patches": { "total": 74, "ok": 64, "none": 10, "pending": 0 }
}
```

`hotpath.preferShadowBase()` 只认 `complete: true` 且目录存在的 state；5 秒缓存，热路径零成本。

## 4. 两道闸门

| 闸门 | 检查 | 不通过 |
|---|---|---|
| 版本一致性 | 目标包在副本里的每个依赖版本 == 引擎侧解析到的版本 | 退出码 4，一个补丁都不写 |
| 加载冒烟 | 子进程真 import 每个副本入口 | 全挂则退出码 5；部分挂则撤掉坏副本继续 |

冒烟必须子进程：主进程 import 副本等于当场造双实例。
子进程不可用（`EPERM/EACCES/ENOENT`）时降级为静态检查（入口 + package.json），state 记 `smoke.mode = "static"`。

## 5. 与上游的差异清单

| 文件 | 改动 |
|---|---|
| `package.json` | 改名 `dsh-purge-ios`、版本 `1.7.26-ios.1`、加 bin、仓库/更新源指向本仓库 |
| `lib/core.js` | 加 `preferShadowBase` 导入；`findAiBase()` / `enumeratePatchAiBases()` 先看副本 |
| `lib/index.js` | 加 `patchHost()` 并替换 4 处宿主根；`apply()` 里挂生命周期 |
| `lib/ios/*` | 新增副本层（detect / state / hotpath / shadow / lifecycle） |
| `bin/dsh-purge-ios.mjs` | 新增 CLI |
| `lib/community.js`、`lib/update-net.js`、`client.js` | 仓库地址指向 fork |
| 其余 | 上游 1.7.26 原样 |

## 6. 真机验证清单（上线前必做）

| # | 验证 | 通过标准 |
|---|---|---|
| 1 | `dsh-purge-ios status` | 打印 profile / 引擎只读 / 包体 N/N |
| 2 | 首启后 `status` | state `complete=true`，patches `58/58` |
| 3 | 重启宿主 | 面板 `58/58`、`待应用 0`；无 `already registered` |
| 4 | 行为探针 | 6007 字符单行完整读出，末尾 `ENDMARK` 可见 |
| 5 | 子进程可用性 | `doctor` 里 `gate.smoke.mode` 为 `subprocess`；若为 `static` 记录沙箱限制 |
| 6 | 本地 tgz 安装 | 宿主能装、能卸载；卸载后 `/opt` 未被污染 |
| 7 | app 升级 | 启动后自动重建，`check` 退出码回到 0 |
| 8 | 回滚 | `rollback` 后宿主正常启动，补丁回到 pending |

第 4 条是唯一能证明「运行期真的生效」的一步，其余都只证明文件落对位置。

## 6.1 面板与卸载（M2）

- `/dsh-purge/status` 多返回一个 `ios` 字段（`mode` / `phase` / `copied` / `total` / `patches`），
  面板 `StatusStrip` 只在 `mode === "shadow"` 时追加一项 `iOS 副本 N/N`。
- `phase` 由 state 决定：铺完是 `restart-pending`，能读到副本的下一次启动翻成 `active`；
  引擎版本变化时轻量判定为 `stale`，面板显示「需重建」。
- 卸载：副本模式下跳过逐条还原，末尾 `removeShadow()` 直接删镜像 + state；失败才回退 `revertAll`。

## 7. 跟版流程

```bash
node scripts/sync-upstream.mjs --to v1.7.27 --dry-run   # 预览覆盖范围
node scripts/sync-upstream.mjs --to v1.7.27 --ci        # 覆盖 + 改名 + 重打钩 + 全量闸门
```

fork 从上游快照起，没有上游提交历史，所以不用 `git merge`：直接覆盖上游文件，
再用 `apply-ios-hooks.mjs` 把三处钩子钉回去。上游改了 `findAiBase` / `enumeratePatchAiBases`
的结构时，脚本会报「锚点缺失」并列出位置，需要人工对齐 `lib/ios` 与上游对应实现。

## 8. 已知风险

| 风险 | 现状 | 处置 |
|---|---|---|
| iOS 沙箱禁 `child_process` | 未在真机确认 | 冒烟降级为 static；补丁回退主进程执行 |
| 本地 tgz 安装入口 | 未在真机确认 | 失败则改用宿主支持的 tarball URL |
| 副本占 ~130 MB | 每台机器一份 | 卸载/回滚即删除；升级时重建 |
| 上游面板 UI 不认识 iOS 层 | 面板数字仍准确（补丁打的就是它读的副本） | 后续可在设置页加一行副本状态 |
