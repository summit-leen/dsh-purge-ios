# 自愈规则（v-ios.2 之后）

这个文件说明副本「什么时候算可用」以及「坏了怎么自己修」。

## 三件凭据

副本要被当成宿主根，必须同时满足：

1. `state.json` 的 `complete === true`（整 scope 铺完 + 两道闸门都过才会写）；
2. 副本根目录里有就绪哨兵 `.ios-shadow-ready`（`sync` 成功时写，随副本一起被删）；
3. `state.engineFingerprint` 与当前引擎的指纹一致（app / 引擎升级后旧副本立即失效）。

热路径 `preferShadowBase()` 每次进程只做这三件便宜判断，任何一条不满足就回落到 `/opt`。

## 启动时的自愈矩阵

| 现象 | 判定 | 行为 |
|---|---|---|
| 没有 state | `no-state` | 铺整 scope |
| 副本目录被删 | `missing-dir` | 铺整 scope |
| 哨兵被删 / 拷到一半 | `no-sentinel` | 重铺（只补缺的包） |
| 少了几个包 | `packages.missing > 0` | 重铺（只补缺的包） |
| 引擎指纹变了 | `stale-fingerprint` | **先 rollback 再铺**（避免旧版本包留在副本里） |
| 一切正常 | `ok` | 只把 `phase` 翻成 `active` |

`autoPrepare: false` 时以上全部降级为 `report-only`，只报告不落盘。

## 为什么不能「原地覆盖」旧副本

引擎升级后，副本里是旧版本的包；直接 `sync` 会因为「目标已存在」而跳过它们，最后得到一个新旧混合的树。所以指纹变化走的是 `rollback → sync`，而不是 `sync`。

## 自测方法

```bash
D=$DSH_HOME/profiles/web/node_modules/@deepseek-ai

mv $D/dsh-tool-fs /tmp/x          # 少一个包
npx dsh-purge-ios check           # 期望 1，并提示 no-sentinel / 缺包
npx dsh-purge-ios sync            # 期望只补这 1 个包

rm $D/.ios-shadow-ready           # 删哨兵
npx dsh-purge-ios status          # 期望「热路径 未启用（no-sentinel）」
npx dsh-purge-ios check           # 期望 1
```
