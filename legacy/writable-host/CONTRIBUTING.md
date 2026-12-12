# 参与改进

这个仓库解决一个很窄的问题：**iOS 上引擎依赖树只读（EPERM），dsh-purge 的补丁落不了盘**。
欢迎修 bug、补版本适配、改文档，但请守住下面几条边界。

## 先跑通，再改

```bash
bash envsync.sh --check     # 只读：包体 N/N、两个入口是否对齐
bash envsync.sh             # 落地：整 scope 铺平 + 依赖闭包 + 两道闸门
node tools/patch-report.mjs # 复查：applied / pending / drifted
```

`--check` 退出码 0 代表环境已就绪；1 代表待同步；2 找不到环境；4/5 是闸门主动中止。

## 改运行时的流程

```bash
node tools/unpack-payload.mjs    # dist 两片 → src/run.mjs
$EDITOR src/run.mjs
bash tools/build-payload.sh      # 重打包 + 回写 EXPECTED_SHA256
bash envsync.sh --check          # 用新包跑一遍
```

`EXPECTED_SHA256` 由脚本回写，不要手改；`dist/` 两片必须一起提交。

## 不可突破的约束

1. **不写 `/opt`**：全程原件零字节改动，这是这个方案存在的理由。
2. **整 scope 铺平**：只铺一部分会让同一个包出现两份实例，`prompt section ... already registered` 就是这么来的。
3. **闸门不能绕过**：版本一致性（退出码 4）和加载冒烟（退出码 5）是最后一道保险，删了就等于允许写坏别人的宿主。
4. **补丁目标根落在 `/opt/` 时必须报错退出**，不能静默空转。

## 提 PR 请附上

- 改动说明：解决什么现象，涉及哪几个文件
- 验证输出：`patch-report.mjs --json` 的 `status_counts`、`envsync.sh --check` 的退出码
- 环境：DSH 版本、`dsh-purge-community` 版本、是否 iOS
- 如果是新版本适配，附上锚点命中情况（`core.js` 两处、`index.js` 一处 + 4 处调用）

## 代码风格

- 只用 Node 内置模块，不引新依赖（这个环境装依赖本身就是问题）
- 不用软链接（iOS 沙箱禁 `symlink`，会 EPERM）
- 不假设 `cp -a`、`df`、`sed -i` 存在（精简版 coreutils 没有）
- 出错要给人话原因和明确退出码，不要 `|| true`

## 安全

仓库不接收任何 token、私钥、`~/.dsh` 下的个人数据。贴日志前先删掉路径里的用户名和会话内容。
