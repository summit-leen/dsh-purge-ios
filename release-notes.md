# 1.8.9-ios.4

本次正式版沿用 1.8.9-ios.3 的运行逻辑，收紧打包清单，避免本地残留的旧模块进入安装包。README 新增 Fish Pocket 安装步骤和 iPhone 真机截图。已使用 ios.3 的用户可按需升级，升级前请备份配置。

## 从上一个正式版升级

- 保留各组件自己的依赖版本，解决宿主同时使用 zod 4.6.6 和 4.6.7 时副本准备失败的问题。
- 为只读文件创建可写副本。同步中断后，下次维护会尝试回收失效锁、清理暂存目录并恢复原有包。手动回滚后暂停自动准备。
- 面板可检查副本状态、修复副本、导出诊断和回滚。本版不包含演练台、配套技能或攻击工具。

## 安装

1. 备份当前配置。若已安装 `dsh-purge-community`，请先卸载社区版。
2. 在 Fish Pocket 打开 **探索 → 插件 → 右上角「···」→ 安装第三方插件**，将以下链接粘贴到 **包名或地址**。

   ```text
   https://github.com/summit-leen/dsh-purge-ios/releases/download/v1.8.9-ios.4/dsh-purge-ios-1.8.9-ios.4.tgz
   ```

3. 安装并启用，等待 Purge 面板提示副本写入完成。完全退出 Fish Pocket 再打开，点击 **重新检测**。下载文件时可使用附件 `SHA256SUMS.txt` 校验。

## 验证范围

- [iPhone 真机截图](https://github.com/summit-leen/dsh-purge-ios/blob/v1.8.9-ios.4/docs/assets/fish-pocket-ios-3.jpg)来自 1.8.9-ios.3 和 DSH 0.2.2-rc.5。重启后 339/339 个包就绪，副本占用 131.5 MB，适用的磁盘写入为 58/58，另有 13 条本机不适用。
- [此前的 Linux 集成测试](https://github.com/summit-leen/dsh-purge-ios/actions/runs/51614370524)使用 DSH 0.2.2-rc.4，覆盖混合版本升级、整树只读和中断恢复。
- 尚未对 1.8.9-ios.4 做独立的 iPhone 真机复测。重启检查只确认副本完整性，实际会话效果需单独验证。
