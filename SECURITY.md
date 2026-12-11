# 安全策略 / Security Policy

## 支持范围 / Supported versions

只维护最新一个 iOS 包版本；旧版本请先升级再报。

| 版本 / Version | 支持 / Supported |
|---|---|
| `1.7.26-ios.2` | ✅ |
| `1.7.26-ios.1` 及更早 / and earlier | ❌ |

## 这个工具的威胁模型 / Threat model

本插件会在**你自己的设备**上做文件级操作，请先明确它会碰什么：

- 只写 profile 目录下的副本（`<profile>/node_modules/@deepseek-ai`），**不写 `/opt`**；
- 只在副本内写补丁与 `<file>.dshpurge.bak` 备份，原件零改动；
- state 与日志只落本地 `$DSH_HOME/dsh-purge-ios/`，**不联网、不上报、无遥测**；
- 需要子进程做冒烟加载；沙箱不允许时降级静态检查并在 state 记 `degraded`，不会伪装成功。

因此以下情况**不属于**安全漏洞：补丁未命中（记录为「无目标」）、引擎升级后需要重启、面板暂时显示未生效。

以下情况**属于**安全问题，请按下面渠道私密上报：越界写入 `/opt` 或 profile 之外；副本未通过闸门却仍被当成宿主根；把用户数据带出本机；卸载后遗留可执行代码；以本插件为入口的提权或代码执行。

## 私密上报 / Private disclosure

**不要开公开 Issue。** 两条渠道任选：

1. GitHub 的 [Private vulnerability reporting](https://github.com/summit-leen/dsh-purge-ios/security/advisories/new)（推荐）；
2. 邮件：仓库 owner 的 GitHub 公开邮箱。

请在报告里带上：受影响版本、DSH 版本与宿主（iOS app / 桌面）、`npx dsh-purge-ios status` 输出、复现步骤、`state.json` 关键字段（隐去个人信息）、以及你判断的影响面。

## 响应约定 / What to expect

| 阶段 | 时限 |
|---|---|
| 确认收到 | 3 个工作日内 |
| 初步判断与影响面 | 7 个工作日内 |
| 修复或缓解方案 | 视严重程度，尽量 30 天内发版 |

修复发布后会在 Release notes 与 `CHANGELOG.md` 里说明，并致谢报告者（除非你要求匿名）。

## 安全边界提醒 / Boundaries

- 只在**你自己拥有并获授权**的设备上使用；
- 不要用它绕过他人设备的安全机制或软件授权校验，这类用法不在支持范围，也不在授权范围（见 [`LICENSE-NONCOMMERCIAL.md`](./LICENSE-NONCOMMERCIAL.md)）；
- 安装第三方修改版前先核对 `sha256`，本仓库 Release 附 `.sha256` 文件。

---

## English

**Supported:** only the latest iOS package (`1.7.26-ios.2`). Upgrade before reporting.

**Threat model.** This plugin performs file-level work on hardware you own: it writes only to the profile mirror (`<profile>/node_modules/@deepseek-ai`), never to `/opt`; patches and `<file>.dshpurge.bak` backups live inside the mirror; state and logs stay in `$DSH_HOME/dsh-purge-ios/` — no network calls, no telemetry, no reporting. It spawns a subprocess for the smoke load and degrades to static checks (recording `degraded`) where spawning is unavailable.

**Not vulnerabilities:** a patch that finds no target, a required restart after an engine upgrade, or a panel that has not picked up changes yet.

**Actual vulnerabilities:** writes escaping `/opt` or outside the profile; a mirror treated as host root without passing both gates; data leaving the machine; executable code left behind after uninstall; privilege escalation or code execution reachable through this plugin.

**Report privately** via [GitHub private vulnerability reporting](https://github.com/summit-leen/dsh-purge-ios/security/advisories/new) or the owner's public GitHub email — never a public issue. Include version, DSH version and host, `npx dsh-purge-ios status` output, reproduction steps, relevant `state.json` fields (redacted), and your impact assessment.

**Timeline:** acknowledgement within 3 business days, triage within 7, fix or mitigation targeting 30 days depending on severity. Fixes are noted in release notes and `CHANGELOG.md`, with credit unless you ask to stay anonymous.

**Boundaries:** use only on devices you own and are authorized to modify; do not use it to bypass someone else's security controls or license checks — that is outside both the supported and the licensed scope. Verify the `sha256` (shipped alongside each release asset) before installing any third-party build.
