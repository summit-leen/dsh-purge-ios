# 变更日志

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
