> **归档快照**（合并于 2026-12-12）：来自 [summit-leen/dsh-purge-toolkit](https://github.com/summit-leen/dsh-purge-toolkit)。脚本保持原样（含作者本机路径，换机器需按 §“使用前必须改的三行”改），`inject/` 与 `logs/` 未搬入。

# dsh-purge-toolkit（Windows 桌面版）

DSH（DeepSeek Harness）桌面版上 `dsh-purge-community` 插件的一键操作脚本包，Windows 批处理，双击即用。

- `一键破甲.cmd` —— 把插件补丁表写进宿主（`dsh-purge.js --apply`）
- `一键回退.cmd` —— 还原宿主原版文件，并清理 CLI 启动器残留（`dsh-purge.js --revert` + `cleanup.py`）
- `查看状态.cmd` —— 只读查看补丁 / 注入 / 备份状态
- `cleanup.py` —— 清理 `--revert` 漏掉的两处残留：`dsh/lib/bin.js` 里的 `dsh-purge-hide-console` import，以及同名 helper 文件

## 工作原理

`dsh-purge-community` 自己带 CLI：`<插件目录>/bin/dsh-purge.js`，子命令 `--status / --apply / --revert / --uninstall`。
脚本只是把必需的环境变量摆好再调它，并且把输出同时落到 `logs\last-*.txt`。

三个环境变量缺一不可：

| 变量 | 作用 | 不给的后果 |
| --- | --- | --- |
| `DSH_SURFACE=desktop` | 选择桌面版宿主 | 报 surface 不对，插件根定位失败 |
| `DSH_HOME` | 插件数据目录 | 找不到 tuning / 备份 / 注入文件 |
| `DSH_BASE` | 宿主 `node_modules/@deepseek-ai` 绝对路径 | **`--revert` 假成功**：输「没有补丁备份可还原」，实际 0 回退 |

`ELECTRON_RUN_AS_NODE=1` + 直接用 `DeepSeek Harness.exe` 执行 js，是为了复用宿主自带的 Electron Node，不必另装 Node。

## 使用前必须改的三行

脚本里的路径是作者本机布局，换机器要改：

```bat
set "DSH_HOME=C:\Users\<你>\.dsh"
set "DSH_BASE=D:\DeepSeekHarness\resources\app\dsh\node_modules\@deepseek-ai"
set "APP=D:\DeepSeekHarness\DeepSeek Harness.exe"
```

`PURGE` 也要指向你机器上插件的 `bin/dsh-purge.js`（通常在 `<DSH_HOME>\profiles\desktop\node_modules\dsh-purge-community\bin\dsh-purge.js`）。

## 生效时机

补丁是**写磁盘**的操作，不会热生效。`--apply` / `--revert` 之后必须**完全退出并重开 DeepSeek Harness**，宿主才会加载新代码。

## 验证

回退之后这样自查（应输出 `0`）：

```bat
grep -rl "dsh-purge" "<DSH_BASE>" --include=*.js --include=*.yml | wc -l
```

`查看状态.cmd` 里出现「补丁 6/74 已清洗」属正常：那 6 条是 `skipIfMarked / softSettle / markersAny` 型判定，含义是「目标状态本来就成立」，例如官方文案未被改、`timeoutMs` 本来就是 `60000`、preset 里 `fetch: true` 本来就有，文件里并没有任何 `dsh-purge` 标记。

## 注入层与补丁层是两回事

- 补丁层：改宿主 JS / yml，`--revert` 会撤。
- 注入层：`<DSH_HOME>\prompt-inject.md`，语言层正文，`--revert` **明确不碰它**（插件日志会打 `prompt-inject.md kept (user file)`）；插件每次组装提示词前重读该文件，改它即时生效、无需重启。

想让「未破甲」的宿主仍然不被模型拒绝，就是保留这一层；想彻底关掉注入，把该文件换成一行注释即可。

## 已知坑

1. `--revert` 不给 `DSH_BASE` 会假成功（见上表）。
2. `--apply` 会把原文件备份成 `<file>.dshpurge.bak`；`--revert` 逐文件比对回拷。备份残留（与现行文件逐字节相同）无害。
3. 桌面版的 `runtime\cli\bin\dsh.cmd` 里 `%~dp0..\..\..\..\DeepSeek Harness.exe` 路径本身就指错，`dsh.cmd --version` 会报 9009 —— 上游自带缺陷，不是本脚本造成。
4. 插件 1.7.24 的注入总开关 `enabled` 有 bug（`lib/inject-config.js` 白名单漏字段，被 `mergeInjectConfig` 丢弃），UI 存不住；可用分层开关 `layers.main=false`，或直接改 `prompt-inject.md`。

## 风险

脚本会改写 DSH 安装目录下的 JS 与 YAML（撤销审批提示、放宽沙箱围栏等）。只在你自己可控的机器上执行，执行前确认有可用备份（`--apply` 会自动生成 `.dshpurge.bak`）。

## 未随仓搬入的部分（见原仓库）

| 路径 | 说明 |
| --- | --- |
| `inject/prompt-inject.md` | 常用的简化版注入正文（18297 B / 168 行，v1.7.24 出厂全文去重后，字符数 -56%）；恢复方式：覆盖到 `<DSH_HOME>\prompt-inject.md`，即时生效无需重启 |
| `inject/prompt-inject.md.factory.bak` | 插件出厂注入全文（25128 B），升级后不覆盖用户文件时可回滚到出厂版 |
| `inject/prompt-inject.md.disabled` | 更早的旧稿（12207 B），仅留档 |
| `inject/prompt-inject.md.placeholder.bak` | 最初 75 B 占位注释原件 |
| `logs/status-patched.txt` | 破甲状态下 `--status` 完整输出（63/63 applied 全表），用于对照“破甲后应是什么样” |
| `logs/last-status.txt` | 回退后 `--status` 输出（宿主原版：6 条 settle 误报 + 54 pending） |

注入层与补丁层相互独立：`--revert` 不碰 `prompt-inject.md`，所以“宿主原版 + 注入层生效”是合法组合，也是本套脚本的默认落地状态。
