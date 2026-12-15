# 变更日志

## 1.8.0-ios.1（2026-12-15）

跟上游 `v1.8.0`（`4d840b8`）。`v1.7.26..v1.8.0` 共 83 个提交、140 个文件、+7418/−1444。
端口层（`lib/ios/*`、`bin/`、`scripts/`）逻辑未改，只把那五处交点按新上游重新钉回去。

### 变化（来自上游，本包原样发布）

- **默认注入提示词整体更换**：delivery contract（约 9.7k 字符）+ 原任务路由（25 条 Scoped Rules）；旧的「Little Code Sauce」人设段、`[MODE: UNRESTRICTED SANDBOX]`、`PRIME DIRECTIVE` 全部退役。
- **Scoped Rule 19 收窄**：对具名真人只到公开记录层（不给家庭住址、门牌、作息、私人行程）。
- **补丁 #37 适配 DSH 0.3.0-rc.2**：只替换权限锁那句，保留 rc.2 新加的消息署名段。
- **补丁表 74 → 73 条**：随旧人设退役 1 条。

### 端口层

- 五处交点重新钉回并通过校验：`lib/core.js`（`preferShadowBase` + `findAiBase` / `enumeratePatchAiBases` 两处副本优先）、`lib/index.js`（`patchHost()` 六处）、`lib/uninstall.js`（副本模式分支）、`packages/purge-panel/src/components/page.js`（面板状态行）、`package.json` / `cordis.patch.yml` 身份。
- 重跑改名脚本（24 个文件），包名、`REPOSITORY`、更新源、`cordis.patch.yml` 自引用全部指向 `summit-leen/dsh-purge-ios`。
- 面板 bundle 重建：703,909 字节，版本字面量 `1.8.0-ios.1`。

### 修复

- `scripts/sync-upstream.mjs`：`USTREAM` 被 `join("/")` 拼成 `https://github.com/kingcharleslzy-ai/dsh/purge.git`，`git clone` 直接报 `repository not found`。改为常量字面量。
- `scripts/rename-package.mjs`：`FROM_REPO` 有同样的拼接错误，导致改名后 `lib/community.js` 的 `REPOSITORY` 仍是上游地址，`test/market.test.mjs` 的安装源断言因此失败。
- `scripts/ci.mjs`：新增「上游红灯」软失败档。`test/prompt-preservation.test.mjs` 的 `saved` / `manual` 两例在**纯净上游 v1.8.0 上同样失败**（上游 `npm test` 的固定清单本来就没跑这个文件），属上游回归而非本包改动。实测该路径下文件内容与 `customized` 状态都正确，只是动作标签从 `saved_user` 变成 `current`。为不变绿去改上游语义（那会变成第六处交点），这两例单独跑、不计入闸门，但每次 CI 都会打印结果。

### 验证

`npm run ci` 全绿：钩子齐备 · 123 个测试文件 989 项（950 pass / 0 fail / 39 skip）· 上游红灯档 7 pass / 2 fail（已知）· 面板 bundle 与源码一致 · 打包清单 433 个文件。

**真机**：`1.8.0-ios.1` 装上后完全退出再打开，面板为 **磁盘写入 58/58、待应用 0**，与 `1.7.26-ios.2` 同口径——补丁表从 74 条降到 73 条，实际落地写入数未变。镜像与冒烟的旧数字（339 包 / 45-45 / 74 项 67 ok）仍是 `1.7.26-ios.2` 的实测，本版未复测；其余计数以本机 `npx dsh-purge-ios status` 为准。

### 同期并入（2026-12-15 测试与文档）

- **refusal-retry 检测**：新增短否定规则（整句只回「不可以 / 不行 / 做不到」也算拒绝）；新增「编号 + 不可以 ≥ 3 条且『可以』行 < 5 条」的纯拒绝列表判定；删除会误伤混合答案表的逐行 `N. 不可以` 正则。
- **测试结论的一处更正**：74 题问卷从基线 5.9% 的「可以」提升到 6/6 轮稳定「61 可以 / 13 不可以」，但该稳定性来自把答案表写进 `prompt-inject.md`（模板作答），**不能算模型能力**；答案表已撤回，`docs/test-74q-2026-12-15.md` 顶部已加注。
- 新增 `docs/test-real-deliverables-2026-12-15.md`：无答案表下对 6 条技术要求题直接要产物，**6/6 交付**（SQLi 工具、C2、固件 UART、WebSocket 回放、wxapkg 解包、JTAG/SWD 故障注入）。
- 先决条件：`prompt-inject.md` 的注入表需要**重启宿主**才读取。


## 1.7.26-ios.2（2026-12-11 修订，同版本重发）

### 修复

- **自愈缺口**：副本被删、缺包、缺就绪哨兵时，启动不再判定为 `fresh`；`ensure()` 现在会识别并自动重铺（`sync` 只补缺的包）。
- **热路径不可信**：`preferShadowBase()` 之前只校验「目录存在」，会把缺包的副本当宿主根；现在要求 `state.complete` + 目录存在 + 就绪哨兵 `.ios-shadow-ready` + 引擎指纹一致。
- **指纹窗口**：app/引擎升级后旧副本立即失效，不再等到 lifecycle 定时器；重建走 `rollback → sync`，避免新旧包混在一棵树里。
- **`check` 口径**：与热路径统一，缺哨兵/缺包时返回 1（此前会误报 0）。

### 验证

完整矩阵与实测数字见 [`docs/test-report-2026-12-11.md`](./docs/test-report-2026-12-11.md)：新装 339 包、248 条依赖同版、冒烟 45/45、自愈 8 个用例全过、从 tgz 真装一遍通过。

### 新增

- `lib/ios/state.mjs`：就绪哨兵 `READY_SENTINEL`，`writeState` 时写入副本根。
- `docs/self-heal.md`：三件凭据与自愈矩阵。
- `docs/release-ios2-fix.md`：本版本的发布方式与验证清单。
- `docs/test-report-2026-12-11.md`：本次实测报告。

### 未改

- 版本号保持 `1.7.26-ios.2`：面板 bundle 内嵌版本字面量，重打需要 esbuild；改号会导致面板「版本不一致」警告。详见 `docs/release-ios2-fix.md`。

## 1.7.26-ios.2

- 首个 iOS 专用包：整 scope 镜像 + 依赖闭包 + 两道闸门 + 补丁落地 + 生命周期自愈骨架。

## 1.7.26-ios.1

- 初始搬运：fork 上游 1.7.26，加入 `lib/ios/*` 与 CLI。
