## 这个 PR 做了什么 / What this PR does

<!-- 一句话说清，再补必要的细节。One sentence, then the necessary detail. -->

Closes #

## 类型 / Type

- [ ] 补丁表新增或修正 / Patch table change
- [ ] 镜像、闸门、自愈逻辑 / Mirror, gates, self-heal
- [ ] CLI
- [ ] 面板（`packages/purge-panel/src/**`，需重建 `client.js`）/ Panel (rebuild `client.js`)
- [ ] 文档、CI、打包 / Docs, CI, packaging
- [ ] 跟版 / Sync upstream（必须由 `scripts/sync-upstream.mjs` 产出）

## 四条硬约束 / Four hard constraints

- [ ] **没有写 `/opt`**，所有写入都在 profile 副本内 / No writes to `/opt`; everything lands in the profile mirror
- [ ] **整 scope 铺平**，没有只铺补丁目标包 / Whole scope mirrored, no partial copies
- [ ] **同进程没有 import 副本**，冒烟测试走子进程 / No in-process import of the mirror
- [ ] **没有改包身份**（`dsh-purge-ios` / `SOURCE_REPO` / 更新源 / `cordis.patch.yml` 自引用）/ Package identity unchanged

## 验证 / Verification

```bash
npm run ci
```

- [ ] `npm run ci` 全绿 / green（钩子齐备 · 121 个测试文件 · 面板 bundle 一致 · 打包清单）
- [ ] 涉及 `lib/ios/**` 的改动带了对应破坏性测试 / Behaviour changes come with a destructive test
- [ ] 涉及面板的改动已重建 `client.js` / `client.js` rebuilt if the panel changed
- [ ] 跟版后 `test/ios-anchors.test.mjs` 通过（锚点未失配）/ Anchors still match after a sync

补充说明 / Notes:

## 授权确认 / Licensing

- [ ] 我同意本贡献按本仓库条款发布：上游代码 MIT，**iOS 新增部分适用 [`LICENSE-NONCOMMERCIAL.md`](../blob/main/LICENSE-NONCOMMERCIAL.md)**（禁止商用、盈利与违法用途）
- [ ] 我拥有所提交内容的权利，或已获授权，未包含许可不兼容的第三方代码
- [ ] 这不是把非商用条款改宽的改动，也不是绕过他人设备安全机制的功能

<!--
提交前自查 / Before you submit:
1. 一个 PR 只做一件事，不要把格式化和功能混在一起。One concern per PR.
2. 提交信息用 `类型: 一句话`（fix / feat / docs / test / chore）。One-line conventional commits.
3. 不接受把 README.upstream.md、NOTICE.md、LICENSE 改成另一种许可的改动。
-->
