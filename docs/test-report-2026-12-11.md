# 测试报告：自愈修复（2026-12-11）

被测提交：`915adae`（自愈 + 热路径指纹）＋ `9d046f7` / `eb6be5a`（文档）
被测产物：`dsh-purge-ios-1.7.26-ios.2.tgz`
sha256：`882b409fdfad9f6f394531cc908792d75398fafb26741ade062c9797e4cd654e`

## 环境

| 项 | 值 |
|---|---|
| DSH | `0.2.2-rc.4`（iOS 内嵌引擎） |
| 引擎树 | `/opt/dsh/nodejs-project/node_modules`（336 + 3 包，只读 / EPERM） |
| 宿主 | iOS app，profile = `web` |
| 测试方式 | **隔离夹具**：`DSH_HOME=/tmp/fx…/.dsh`，只放 `dsh-purge-ios` + `yaml`；未触碰现网 profile |

## 一、新装与就绪

| 步骤 | 期望 | 实测 |
|---|---|---|
| `sync` | 整 scope 铺平 + 两道闸门通过 | 339 包复制、依赖落位 76 / 沿用 103、**248 条依赖全部同版**、冒烟 **45/45**、74 项（**67 ok / 7 无目标**）、约 20 秒 |
| 就绪哨兵 | 副本根出现 `.ios-shadow-ready` | ✅ `{"at":…,"fingerprint":"53b0d3162a31fe5b","copied":339}` |
| `check` | 0 | 0 ✅ |
| `findAiBase()` | 返回副本路径 | `/…/profiles/web/node_modules/@deepseek-ai` ✅ |
| 补丁真实落盘 | #22 读上限 2e3 → 1e4 | 副本内 `dsh-tool-fs` 只有 `1e4`；62 个 `.dshpurge.bak` ✅ |

## 二、自愈矩阵

| # | 破坏方式 | 期望 | 实测 |
|---|---|---|---|
| 1 | 删 3–5 个包 | `check`=1 → `ensure` repaired → `check`=0 | ✅ 只补缺的包 |
| 2 | 删就绪哨兵 | `check`=1（**修复前误报 0**）；`status` 显示 `未启用（no-sentinel）` | ✅ repaired → 0 |
| 3 | 删整个 `@deepseek-ai` | 热路径 `未启用（missing-dir）`；repair 后重建 339 包 | ✅ |
| 4 | 改坏 `engineFingerprint` | `preferShadowBase()` → `null`；`check`=1；`ensure` = **rebuilt**（先 rollback 再铺） | ✅ 重建后指纹一致、热路径恢复 |
| 5 | 一切正常时再跑 | `ensure` = `fresh`，不重复拷贝 | ✅ |
| 6 | `autoPrepare:false` + 未就绪 | 只报告不落盘（`report-only`） | ✅ |
| 7 | `rollback` | 移除 339 包 + 依赖目录，`check`=1 | ✅ |
| 8 | 重铺后核对 | `check`=0，补丁仍在（`1e4`） | ✅ |

## 三、安装包验证

用 `pnpm pack` 产出 tgz 后：

| 项 | 结果 |
|---|---|
| 条目数 | 400 |
| `package.json` | `1.7.26-ios.2`，`dsh.install.tarball` 指向 `v1.7.26-ios.2` |
| 含修复 | `lib/ios/state.mjs`（`READY_SENTINEL`）、`hotpath.mjs`（`shadowReady`）、`lifecycle.mjs`（自愈矩阵） |
| 从 tgz 真装一遍 | 解包 → 放进 profile → `sync`（67 ok）→ `check` 0 → 哨兵写入 → `1e4` ✅ |
| 上传后回读 | 从 Release 下载的资产 sha256 与本地构建**逐字节一致** ✅ |

## 四、未覆盖（需要真机）

| 项 | 原因 |
|---|---|
| 真实安装替换社区版插件 | 会动现网环境，单独安排 |
| 面板 `iOS 副本 339/339` 展示 | iOS app 内不渲染插件面板；同一宿主的网页端（`http://127.0.0.1:3080`）会渲染，待真机补一张网页端截图 |
| 卸载路径（删镜像 + state） | 需真实安装态 |
| 两次重启后的运行期探针 | 夹具不是宿主加载的那份 profile |

## 五、复现命令

```bash
# 全新环境
rm -rf $DSH_HOME/profiles/web/node_modules/@deepseek-ai $DSH_HOME/dsh-purge-ios
npx dsh-purge-ios sync && npx dsh-purge-ios check     # 期望 0

# 缺包 → 自愈
mv $DSH_HOME/profiles/web/node_modules/@deepseek-ai/dsh-tool-fs /tmp/x
npx dsh-purge-ios check                                # 期望 1
node -e 'import("./lib/ios/lifecycle.mjs").then(m=>m.ensure({}))'
npx dsh-purge-ios check                                # 期望 0
```
