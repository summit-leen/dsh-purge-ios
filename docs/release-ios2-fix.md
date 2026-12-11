# 1.7.26-ios.2 修订版：怎么发、为什么没改版本号

## 一句话

代码已修（自愈缺口 + 热路径指纹），但**版本号仍是 `1.7.26-ios.2`**，发布方式是**替换现有 Release 的资产**，不是新开一个 tag。

## 为什么没把版本改成 ios.3

`client.js`（面板 bundle，700 KB）是构建产物，里面把版本字面量**硬编码了 5 处**：

```
"插件 ", info?.plugin_version || "1.7.26-ios.2"
if (!backend || backend === "1.7.26-ios.2") return null;
`官方版本 ${backend}；界面 1.7.26-ios.2。两者不一致时设置可能…`
"社区版 1.7.26-ios.2"
"Purge · 1.7.26-ios.2"
```

只要 `package.json` 的 version 与这 5 处不一致，面板就会一直显示「官方版本 X；界面 Y，两者不一致时设置可能…」的黄色警告。

而重打 bundle 需要 `esbuild`（`node packages/purge-panel/scripts/build.mjs --community`）：

```
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'esbuild'
```

所以正确的做法只有两条，二选一：

| 方案 | 前提 | 结果 |
|---|---|---|
| **A 同版本重发（本次采用）** | 无需构建工具 | 版本仍 ios.2，面板显示一致，但用户看不到"有新版本" |
| B 正式 bump 到 ios.3 | 机器上能装 esbuild 并重打 bundle | 面板版本一致且能触发更新提示，但要提交 700 KB 的 `client.js` |

## 方案 A：发布步骤（推荐，5 分钟）

1. 在能跑 node 的机器上打包：

   ```bash
   npm pack            # 产出 dsh-purge-ios-1.7.26-ios.2.tgz
   ```

2. 打开 https://github.com/summit-leen/dsh-purge-ios/releases/edit/v1.7.26-ios.2
3. 删掉旧的 `dsh-purge-ios-1.7.26-ios.2.tgz` 资产
4. 上传新打出来的同名 tgz
5. 在 release 说明里追加一行：

   ```
   2026-12-11 修订：修复副本被删/缺包/缺哨兵时不自动重建、热路径仍命中不可信副本的问题；
   check 与热路径判据统一。详见 docs/self-heal.md。
   ```

6. 已安装的用户：面板里「重新安装」或卸载重装，然后重启两次。

## 方案 B：正式 bump 到 ios.3（有构建工具时）

```bash
npm i -D esbuild                     # 仅构建需要
# 1) 改版本号
node -e "const fs=require('fs');const p='package.json';const j=JSON.parse(fs.readFileSync(p));j.version='1.7.26-ios.3';j.dsh.install.tarball=j.dsh.install.tarball.replaceAll('1.7.26-ios.2','1.7.26-ios.3');fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')"
node -e "const fs=require('fs');const p='package-lock.json';let s=fs.readFileSync(p,'utf8');s=s.replaceAll('1.7.26-ios.2','1.7.26-ios.3');fs.writeFileSync(p,s)"
# 2) 重打面板 bundle（会把 5 处版本字面量一起刷新）
npm run build:client
# 3) 检查 + 打包 + 提交
npm run check:client && npm pack
git add package.json package-lock.json client.js README.md
git commit -m "release: 1.7.26-ios.3"
```

然后建 tag `v1.7.26-ios.3` 并上传 `dsh-purge-ios-1.7.26-ios.3.tgz`。

> 忘了重打 `client.js` 就发版的话，装的人会在面板里看到「版本不一致」警告 —— 这就是检查这一步的原因。

## 本次修复的验证清单

发布前跑一遍，全绿再上传：

```bash
# 1) 全新环境
rm -rf $DSH_HOME/profiles/web/node_modules/@deepseek-ai $DSH_HOME/dsh-purge-ios
npx dsh-purge-ios sync && npx dsh-purge-ios check   # 期望 0

# 2) 缺包自愈
mv $DSH_HOME/profiles/web/node_modules/@deepseek-ai/dsh-tool-fs /tmp/x
npx dsh-purge-ios check                              # 期望 1
node -e 'import("./lib/ios/lifecycle.mjs").then(m=>m.ensure({}))'   # 期望 repaired
npx dsh-purge-ios check                              # 期望 0

# 3) 缺哨兵 / 缺目录 / 指纹过期
rm $DSH_HOME/profiles/web/node_modules/@deepseek-ai/.ios-shadow-ready
npx dsh-purge-ios status | grep 热路径                # 期望「未启用（no-sentinel）」
```
