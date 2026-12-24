# dsh-purge-ios

当前版本 **1.8.9-ios.3** · 稳定性预发布版 · 适配 **DSH Desktop 0.2.2-rc.4** 系列的 iOS 内嵌引擎。此版本尚未真机验收。

[English](./README.en.md) · [发行说明](./docs/releases/1.8.9-ios.3.md) · [副本恢复](./docs/self-heal.md)

插件基于上游 dsh-purge 社区版，给只读的宿主依赖创建可写副本。本版本只提供插件主功能和副本维护，不分发演练台和配套工具。仅用于自己拥有并获授权的本机环境，云端服务的行为仍由提供方决定。

## 推荐安装方法

1. 备份测试 profile。若已安装社区版，先在 DSH 中卸载社区版。
2. 下载[安装包](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.3/dsh-purge-ios-1.8.9-ios.3.tgz)和[校验清单](https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.3/SHA256SUMS.txt)。核对文件摘要后在 DSH 的插件入口选择本地 tgz。
3. 首次启动在只读宿主上自动准备副本。网页面板显示“已写入，等待重启”后完全退出宿主再重新打开。请在真实会话中确认运行效果。

使用 DSH CLI 时，将 <profile> 替换为已有配置名。
```sh
dsh plugin --profile <profile> add "https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.3/dsh-purge-ios-1.8.9-ios.3.tgz"
```

辅助脚本在插件加载前执行，适用于已有 DSH 运行时的桌面或 Linux 环境。Windows 用 scripts/install.ps1，macOS 和 Linux 可[下载固定版 install.sh](https://raw.githubusercontent.com/summit-leen/dsh-purge-ios/v1.8.9-ios.3/scripts/install.sh) 后检查内容并使用 --dry-run。脚本不修改全局 npm 源。历史安装边界见 issue #7。

## 状态与恢复

同一实例的网页面板提供“重新检测”“修复副本”“导出诊断”和“回滚”。导出内容仅包含版本、状态、数量、时间和空间统计。完整 CLI 诊断可能带本机路径，分享前请检查。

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

副本、事务记录和备份存放在本机。首次迁移需要额外空间，旧包备份会保留到回滚。更新检查默认开启，会访问 GitHub 等更新源，可在维护设置中关闭。自动安装默认关闭。此插件无法代替模型服务提供方的隐私设置。

## 开发与许可

Node 22 下在根目录执行 npm ci，在 packages/purge-panel 下执行 npm ci --legacy-peer-deps。运行 npm run ci，随后用 npm run smoke 验证安装包。iOS 设计见 [ios-host](./docs/ios-host.md)。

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
