# 历史方案归档

本目录收拢了曾经独立成仓的两个 `dsh-purge` 方案仓库，正文保持原文，只补了来源说明、把相对链接改成原仓库的绝对地址。

| 快照 | 原仓库 | 覆盖版本 | 定位 |
|---|---|---|---|
| [1.7.20-writable-host.md](./1.7.20-writable-host.md) | [summit-leen/dsh-purge-ios-writable-host](https://github.com/summit-leen/dsh-purge-ios-writable-host) | 1.7.20 / 1.7.24 / 1.7.26 | iOS 只读引擎树上「改谁被读取」的原始方案，`EPERM` 定位与整 scope 铺平结论的出处 |
| [1.7.24-upgrade.md](./1.7.24-upgrade.md) | [summit-leen/dsh-purge-ios-1.7.24-upgrade](https://github.com/summit-leen/dsh-purge-ios-1.7.24-upgrade) | 1.7.20 → 1.7.24 | 14 条权限补丁下线后的口径变化与 iOS 端体验对照 |
| [../windows/README.md](../windows/README.md) | [summit-leen/dsh-purge-toolkit](https://github.com/summit-leen/dsh-purge-toolkit) | 桌面版 1.7.24 | Windows 一键破甲 / 回退 / 查状态的批处理包 |

## 可执行文件与载荷在哪

| 内容 | 位置 |
|---|---|
| 1.7.20 可写副本安装器：`envsync.sh`、`dist/*.b64.part*`、`tools/*.mjs`、`docs/rescue.md`、`docs/methodology.md`、面板截图 | [`legacy/writable-host/`](../legacy/writable-host/README.md) —— 原仓库整树搬入，含英文 README 与给智能体的 `AGENTS.md` |
| Windows 桌面版注入正文（4 份 `prompt-inject.md*`） | [`../windows/inject/`](../windows/inject/) |
| Windows 桌面版实测输出（`status-patched.txt` / `last-status.txt`） | [`../windows/logs/`](../windows/logs/) |
| 1.7.24 升级用的注入器与重建脚本 | 仍在归档仓 [dsh-purge-ios-1.7.24-upgrade](https://github.com/summit-leen/dsh-purge-ios-1.7.24-upgrade)（`scripts/inject-redirect.mjs`、`scripts/rebuild.sh`） |

`legacy/writable-host/` 是整树搬入，脚本可直接跑；`envsync.sh` 默认从 raw 地址取分片，本仓内那份 `dist/` 用于断网或自建镜像。

## 与现行安装路径的关系

本仓 `docs/INSTALLATION.md` 与 `scripts/bootstrap-install.mjs` 是当前入口；上面这些是它们的前身，保留用于解释「为什么是现在这套」。碰到行为对不上时，先看归档里的实测数据，再看 `docs/ios-host.md` 与 `docs/troubleshooting.md`。
