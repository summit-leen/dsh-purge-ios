# 历史方案归档

本目录收拢了曾经独立成仓的两个 `dsh-purge` 方案仓库，正文保持原文，只补了来源说明、把相对链接改成原仓库的绝对地址。

| 快照 | 原仓库 | 覆盖版本 | 定位 |
|---|---|---|---|
| [1.7.20-writable-host.md](./1.7.20-writable-host.md) | [summit-leen/dsh-purge-ios-writable-host](https://github.com/summit-leen/dsh-purge-ios-writable-host) | 1.7.20 / 1.7.24 / 1.7.26 | iOS 只读引擎树上「改谁被读取」的原始方案，`EPERM` 定位与整 scope 铺平结论的出处 |
| [1.7.24-upgrade.md](./1.7.24-upgrade.md) | [summit-leen/dsh-purge-ios-1.7.24-upgrade](https://github.com/summit-leen/dsh-purge-ios-1.7.24-upgrade) | 1.7.20 → 1.7.24 | 14 条权限补丁下线后的口径变化与 iOS 端体验对照 |
| [../windows/README.md](../windows/README.md) | [summit-leen/dsh-purge-toolkit](https://github.com/summit-leen/dsh-purge-toolkit) | 桌面版 1.7.24 | Windows 一键破甲 / 回退 / 查状态的批处理包 |

## 合并时没有搬过来的东西

以下几个类别只能通过 git 传输（二进制、大文件、日志），已留在原仓库；原仓库归档后 raw 链接仍然可访问，正文里的地址不作替换：

- `dsh-purge-ios-writable-host`：`dist/envsync.b64.part1|part2`（分片 payload）、`tools/*.mjs`（`patch-report` / `unpack-payload` / `build-payload`）、`envsync.sh`、`docs/assets/purge-panel.jpg`
- `dsh-purge-ios-1.7.24-upgrade`：`scripts/inject-redirect.mjs`、`scripts/rebuild.sh`
- `dsh-purge-toolkit`：`inject/prompt-inject.md` 等四份注入正文、`logs/*.txt` 实测输出

要连历史提交一起搬进本仓，用 `git subtree add --prefix=legacy/<name> <url> main`；不要用「复制文件」的方式重建，否则 `git log` 会断。

## 与现行安装路径的关系

本仓 `docs/INSTALLATION.md` 与 `scripts/bootstrap-install.mjs` 是当前入口；上面这些是它们的前身，保留用于解释「为什么是现在这套」。碰到行为对不上时，先看归档里的实测数据，再看 `docs/ios-host.md` 与 `docs/troubleshooting.md`。
