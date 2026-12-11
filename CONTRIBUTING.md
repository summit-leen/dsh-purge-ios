# 贡献指南

欢迎提 Issue 和 Pull Request。这个仓库的目标很窄：**让 dsh-purge 在只读的 iOS 引擎树（`/opt` 不可写）上可用**，并且行为可被复现、可被破坏性测试验证。所以对改动的要求比一般工具仓库更硬一些。

先读两页，再动手：

- [`docs/ios-host.md`](./docs/ios-host.md)：隔离夹具、两道闸门、副本与 `/opt` 的边界；
- [`docs/self-heal.md`](./docs/self-heal.md)：副本「什么时候算可用」，以及坏了怎么自修。

## 一、先提 Issue，再提 PR

| 改动类型 | 流程 |
|---|---|
| 补丁表新增/修正某条补丁 | 直接提 PR，附目标文件、before/after 片段与命中的 DSH 版本 |
| 改 `lib/ios/**` 的判定、闸门、自愈逻辑 | 先开 Issue 说明破坏场景，再提 PR，必须带对应测试 |
| 跟版（上游发新版） | 不要手改，用 `node scripts/sync-upstream.mjs --to <tag>`；锚点报错就说明上游结构变了，在 Issue 里讨论 |
| 文档、README、截图 | 直接提 PR |
| 新增依赖 | 先开 Issue。iOS 侧经常断网，能不加就不加 |

## 二、本地必须跑通

```bash
npm install
npm run ci          # 钩子齐备 + 121 个测试文件 + 面板 bundle + 打包清单
```

`npm run ci` 全绿才有资格被合并。单独跑：

```bash
node --test test/ios-shadow.test.mjs    # 镜像 / 闸门 / 补丁落地
node --test test/ios-anchors.test.mjs   # 钩子锚点、包身份、cordis 自引用
node scripts/apply-ios-hooks.mjs --check
```

涉及面板的改动（`packages/purge-panel/src/**`）必须重建 `client.js`，否则 CI 的「bundle 与源码一致」一项会失败。

## 三、四条不能碰的线

1. **不写 `/opt`**。只读树写一次就是 `EPERM`，任何「顺手把备份写到原件旁边」的改动都会被拒。
2. **不整棵 `@deepseek-ai` 之外的部分镜像**。必须整 scope 铺平；只铺补丁目标包会造成同一包双实例，运行时报 `prompt section ... already registered`。
3. **同进程不 import 副本**。冒烟测试一律起子进程；环境不支持时降级静态检查并在 state 里写 `degraded`，不许假装通过。
4. **不改包身份**。`dsh-purge-ios` 这个名字、`SOURCE_REPO`、更新源、`cordis.patch.yml` 自引用是成组的，改一处会被 `test/ios-anchors.test.mjs` 打回，也会让已安装用户的升级路径断掉。

## 四、代码约定

- Node ESM，`.mjs`；不引入 TypeScript 构建步骤，保持「源码即产物」。
- 不用 `console.log` 做状态输出，走现有 logger / CLI 输出层；CLI 退出码语义不许改（0 完成 / 1 待同步 / 2 找不到 / 3 异常 / 4 闸门一 / 5 闸门二）。
- 文件操作全部走 `lib/ios/shadow.mjs` 已有的 helpers，别自己 `fs.cp` 一遍——符号链接、权限位、`.bin` 处理都在那里。
- 注释写「为什么」，不写「做了什么」。中文注释可以，日志与 state 字段保持英文，便于排障。
- 提交信息用 `类型: 一句话`（`fix:` / `feat:` / `docs:` / `test:` / `chore:`），正文说清复现步骤。

## 五、贡献的授权

提交 PR 即表示你同意：

- 你的贡献按本仓库的授权方式发布：上游代码部分 MIT，**iOS 新增部分适用 [`LICENSE-NONCOMMERCIAL.md`](./LICENSE-NONCOMMERCIAL.md)**；
- 你拥有所提交内容的权利，或已获得授权；不包含从别处抄来的、许可不兼容的代码；
- 你的署名会记入 [`CONTRIBUTORS.md`](./CONTRIBUTORS.md)。

## 六、不接受的内容

- 任何绕过他人设备安全机制、破解授权校验、越狱他人设备的代码或教程；
- 用于商业分发、付费部署、SaaS 化的改造（含把非商用条款改宽的 PR）；
- 与 iOS 只读宿主无关的重构、格式化大范围 diff、依赖升级；
- 把上游 `README.upstream.md`、`NOTICE.md`、`LICENSE` 改动成另一种许可的 PR。

## 七、Issue 里请带上

```
DSH 版本 / 宿主（iOS app 或桌面）
profile 名（web / desktop …）
npx dsh-purge-ios status 输出
npx dsh-purge-ios check 退出码
$DSH_HOME/dsh-purge-ios/state.json 的 phase / complete / engineFingerprint
副本根是否含 .ios-shadow-ready
```

有这七项，绝大多数问题不用来回问就能定位。

---

## English summary

Issues and PRs are welcome. Run `npm run ci` before submitting — hooks, the full test suite, the panel bundle and the pack manifest must all pass. Four rules are non-negotiable: never write to `/opt`, always mirror the whole `@deepseek-ai` scope, never import the copy in-process, and never change the package identity (`dsh-purge-ios`, `SOURCE_REPO`, update source, `cordis.patch.yml` self-references). Upstream file changes go through `scripts/sync-upstream.mjs`, not hand edits. By submitting a PR you agree that your contribution is published under this repository's terms: MIT for upstream code, [`LICENSE-NONCOMMERCIAL.md`](./LICENSE-NONCOMMERCIAL.md) for the iOS-specific additions — no commercial or for-profit use, no illegal use.
