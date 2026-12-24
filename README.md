# dsh-purge-ios

[![Plugin](https://img.shields.io/badge/plugin-dsh--purge--ios-blue)](https://github.com/summit-leen/dsh-purge-ios)
[![Version](https://img.shields.io/github/v/release/summit-leen/dsh-purge-ios?label=version)](https://github.com/summit-leen/dsh-purge-ios/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](./LICENSE)

> 本插件仅支持 **Fish Pocket**。演练台和攻击包已移除。


> **来源：** 本插件基于上游社区版 **[dsh-purge Community](https://github.com/kingcharleslzy-ai/dsh-purge)**（[`kingcharleslzy-ai/dsh-purge`](https://github.com/kingcharleslzy-ai/dsh-purge)）移植，当前同步自上游 **1.8.9**，仅针对 Fish Pocket 的 iOS 只读宿主做了可写副本层适配。原插件功能与版权归上游作者及贡献者所有。

**专为 Fish Pocket（iOS 只读宿主）做的 dsh-purge 移植版：解决 `Host backup failed`，无需越狱，装完重启一次生效。**

**1.8.9-ios.4** 正式版 · [下载安装包](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/dsh-purge-ios-1.8.9-ios.4.tgz) · [SHA256 校验清单](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/SHA256SUMS.txt) · [发行说明](./docs/releases/1.8.9-ios.4.md) · [English](./README.en.md)

当 iPhone 上的 DSH 引擎只读时，插件会在当前配置中创建可写副本，保留原引擎文件。副本切换前会检查依赖版本和加载结果，意外中断后可在下次维护时恢复。

## 为什么 iOS 上要用这个包

| 场景 | [上游社区版](https://github.com/kingcharleslzy-ai/dsh-purge) | 本包 |
| --- | --- | --- |
| 宿主引擎只读 | 直接写引擎树，常报 `EPERM` / `Host backup failed` | 先把整个依赖 scope 镜像到 profile 可写副本，`/opt` 原件零改动 |
| App / 引擎升级 | 需要手工重新处理 | 启动自动检测指纹、缺包和就绪哨兵，按需重建 |
| 兼容性检查 | 依赖当前宿主源码 | 依赖版本检查 + 副本加载检查，不通过就中止写入 |
| 卸载 / 回滚 | 需逐条还原 | 删除副本即回到原引擎，可随时回滚 |
| 功能范围 | 完整的桌面/Web 插件生态 | 面向 Fish Pocket 精简，保留注入、补丁、面板、恢复与更新检查 |

## 在 Fish Pocket 安装

最快路径：复制安装包链接 → Fish Pocket 里安装并启用 → 完全退出应用重开 → 面板点「重新检测」，看到「重启后检查通过」即可。

1. 备份当前配置。若已安装 `dsh-purge-community`，先卸载社区版，避免同时启用两个版本。
2. 打开 **探索 → 插件 → 右上角「···」→ 安装第三方插件**。复制下面的完整链接，粘贴到 **包名或地址**。

   ```text
   https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/dsh-purge-ios-1.8.9-ios.4.tgz
   ```

3. 核对包名 `dsh-purge-ios` 和版本 `1.8.9-ios.4`，安装并启用。通过 **探索 → DeepSeek 官方网页** 打开 Purge 面板。
4. 等待副本写入完成，看到“已写入，等待重启”后，完全退出 Fish Pocket 再打开。回到面板，点击 **重新检测**，确认出现 **重启后检查通过**。如果之前手动回滚过，请先选择 **修复副本**。

## iPhone 真机记录

下图来自 Fish Pocket，实测版本为 **1.8.9-ios.3**，内嵌引擎为 **DSH 0.2.2-rc.5**。本次正式版沿用该版的副本逻辑。点击图片可查看原图。

<p align="center">
  <a href="./docs/assets/fish-pocket-purge-panel.jpg"><img src="./docs/assets/fish-pocket-purge-panel.jpg" width="320" alt="Fish Pocket 真机上的 Purge 面板。iOS 副本重启后检查通过，339 个包全部就绪，磁盘写入 58/58。"></a>
</p>

| 面板项目 | 本次真机结果 |
| --- | --- |
| iOS 副本 | 重启后检查通过，339/339 个包就绪 |
| 副本大小 | 131.5 MB |
| 磁盘写入 | 58/58，另有 13 条本机不适用 |

“未验证版本”指宿主版本尚未通过全部兼容性检查。“重启后检查通过”指当前副本已通过重启后的完整性检查。不同宿主的包数和占用空间可能不同，实际功能请在会话中确认。

## 开发者测试环境

桌面和 Linux 环境仅用于复现只读引擎问题。以下测试步骤适配 **DSH Desktop 0.2.2-rc.4** 系列。使用 DSH CLI 时，将 `<profile>` 替换为已有配置名。

```sh
dsh plugin --profile <profile> add "https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/dsh-purge-ios-1.8.9-ios.4.tgz"
```

辅助脚本在插件加载前执行，适用于已有 DSH 运行时的桌面或 Linux 环境。Windows 用 [scripts/install.ps1](./scripts/install.ps1)，macOS 和 Linux 可[下载固定版 install.sh](https://raw.githubusercontent.com/summit-leen/dsh-purge-ios/v1.8.9-ios.4/scripts/install.sh) 后检查内容并使用 `--dry-run`。脚本不修改全局 npm 源。历史安装边界见 [issue #7](https://github.com/summit-leen/dsh-purge-ios/issues/7)。

## 状态与恢复

[副本恢复指南](./docs/self-heal.md)介绍了同步、重试和回滚。同一实例的网页面板提供“重新检测”“修复副本”“导出诊断”和“回滚”。导出内容仅包含版本、状态、数量、时间和空间统计。完整 CLI 诊断可能带本机路径，分享前请检查。

| 命令 | 用途 |
|---|---|
| dsh-purge-ios status | 查看副本、引擎和同步状态 |
| dsh-purge-ios check --json | 检查磁盘就绪。去掉 --json 时退出码相同 |
| dsh-purge-ios sync --dry-run | 查看同步计划 |
| dsh-purge-ios sync | 手动同步，解除回滚后的暂停 |
| dsh-purge-ios rollback | 恢复原有同名包，暂停自动同步 |
| dsh-purge-ios doctor | 详细诊断 |

退出码 0 表示就绪或无需副本，1 表示待同步，2 表示缺少上下文，3 表示维护失败，4 和 5 分别表示依赖检查、加载检查失败。

## 数据与联网

副本、事务记录和备份存放在本机。首次迁移需要额外空间，旧包备份会保留到回滚。更新检查默认开启，会访问 GitHub 等更新源，可在维护设置中关闭。自动安装默认关闭。插件只作用于本机。云端安全策略和数据处理规则仍由模型服务提供方决定。

## 常见问题

- **支持普通桌面 DSH 吗？** 不支持，本包仅面向 Fish Pocket（iOS 只读宿主）。
- **需要越狱吗？** 不需要，不修改 App 签名，也不写 `/opt` 原件，只在 profile 下操作可写副本。
- **为什么装完没立刻生效？** 宿主启动时模块图已固定，必须完全退出 Fish Pocket 再打开一次。
- **能和 `dsh-purge-community` 一起装吗？** 不能，两者会重复注册；请先卸载社区版。
- **更新检查会联网吗？** 默认开启，可在维护设置关闭；自动安装默认关闭。
- **云端模型的限制会改变吗？** 不会，云端安全策略仍由模型服务提供方控制。
- **出问题怎么办？** 在面板使用「重新检测 / 修复副本 / 导出诊断 / 回滚」，或运行 `npx dsh-purge-ios doctor`；详见 [副本恢复指南](./docs/self-heal.md)。

## 开发与许可

Node 22 下在根目录执行 npm ci，在 packages/purge-panel 下执行 npm ci --legacy-peer-deps。运行 npm run ci，随后用 npm run smoke 验证安装包。iOS 设计见 [ios-host](./docs/ios-host.md)。

## 许可与署名

本仓库以 **MIT** 许可证发布：

- 上游 `dsh-purge` 1.8.9 原样代码（面板、补丁表、`core.js` / `index.js` 原始实现）版权归原作者及上游贡献者所有；
- 本 fork 新增部分（`lib/ios/**`、`bin/`、`scripts/`、`test/ios-*`、本文档）同样采用 MIT 许可证。

完整条款见 [`LICENSE`](./LICENSE)。作者与贡献者署名保留在 [`NOTICE.md`](./NOTICE.md)、[`CONTRIBUTORS.md`](./CONTRIBUTORS.md) 与 `package.json` 的 `contributors` 字段。
想参与改进先读 [`CONTRIBUTING.md`](./CONTRIBUTING.md)：`npm run ci` 全绿、四条硬约束不破，PR 才会被合并。

仅用于你**自己拥有并获授权** 的本机环境。

## 支持项目

如果 `dsh-purge-ios` 帮你在 iPhone 上跑起了 DSH 补丁，欢迎点个 **Star** ⭐，或把 Release 分享给同样卡在 `Host backup failed` 的人。
