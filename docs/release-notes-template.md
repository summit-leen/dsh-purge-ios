# 发版说明模板 / Release notes template

每次发版复制下面整块，按实际填写；不要留占位符。

---

## dsh-purge-ios <版本> — <一句话：这次修了什么>

**适用 / Works with:** DSH `<版本>`（iOS 内嵌引擎）· profile `web`
**上游基线 / Upstream base:** dsh-purge-community `<上游 tag>`

### 装法 / Install

1. 下载 `dsh-purge-ios-<版本>.tgz`，核对 `.sha256`；
2. 卸载已装的 `dsh-purge-community`（两者不能共存）；
3. 用 DSH 插件安装入口装 tgz，**完全退出宿主再打开一次**。

> 首次启动只铺副本，本次会话不生效；重启后引擎才走副本。这是设计，不是缺陷。

### 这次改了什么 / What changed

- **fix**: …（症状 → 根因 → 现在行为）
- **feat**: …
- **sync**: 跟到上游 `v…`，锚点齐备

### 实测 / Verified on device

| 项 | 结果 |
|---|---|
| 镜像 / mirror | `<n>` 包，依赖 `<n>` 条同版 |
| 冒烟 / smoke | `<n>/<n>` |
| 补丁 / patches | `<n>` 条，待应用 `<n>` |
| 自愈 / self-heal | `<n>/8` 用例通过 |
| 资产 / asset | `sha256=<hash>`，Release 下载与本地构建逐字节一致 |

报告：`docs/test-report-<日期>.md`

### 已知限制 / Known limitations

- …

**Full changelog:** `CHANGELOG.md` · 设计与自愈规则：`docs/ios-host.md`、`docs/self-heal.md`
