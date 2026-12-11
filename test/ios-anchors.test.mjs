// 钩子回归：保证 iOS 层的四处挂钩、包身份、面板入口都还在。
//
// 这些断言是跟版时的护栏：上游一改结构，apply-ios-hooks --check 会先报错，
// 这里再把「改完是否还成立」钉死，避免带着半截逻辑发包。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const pkg = JSON.parse(read("package.json"));

test("包身份：名称、版本、bin、安装源", () => {
  assert.equal(pkg.name, "dsh-purge-ios");
  assert.match(pkg.version, /^\d+\.\d+\.\d+-ios\.\d+$/);
  assert.equal(pkg.bin["dsh-purge-ios"], "bin/dsh-purge-ios.mjs");
  assert.equal(pkg.dsh.install.preferred, "tarball");
  assert.match(
    pkg.dsh.install.tarball,
    new RegExp(`github\\.com/summit-leen/dsh-purge-ios/releases/download/v${pkg.version.replace(/\./g, "\\.")}/dsh-purge-ios-${pkg.version.replace(/\./g, "\\.")}\\.tgz$`),
  );
  assert.equal(pkg.repository.url, "git+https://github.com/summit-leen/dsh-purge-ios.git");
});

test("cordis bundle 自引用与包名一致", () => {
  const yml = read("cordis.patch.yml");
  const names = [...yml.matchAll(/name:\s*'?([@\w./-]+)'?/g)].map((m) => m[1]).filter((n) => n.startsWith("dsh-purge"));
  assert.ok(names.length >= 4, "应至少有插件本体 + 三个子入口");
  for (const n of names) {
    assert.ok(n === pkg.name || n.startsWith(pkg.name + "/"), `bundle 引用了别的包名：${n}`);
  }
});

test("安装/更新路径的包身份常量与 package.json 一致", () => {
  const installed = read("lib/installed-package.js");
  const m = installed.match(/COMMUNITY_PACKAGE = '([^']+)'/);
  assert.ok(m, "找不到 COMMUNITY_PACKAGE");
  assert.equal(m[1], pkg.name);

  const net = read("lib/update-net.js");
  const repo = net.match(/SOURCE_REPO = "([^"]+)"/);
  assert.ok(repo, "找不到 SOURCE_REPO");
  assert.equal(repo[1], "summit-leen/dsh-purge-ios");
});

test("core.js：副本优先的两个解析点都在", () => {
  const core = read("lib/core.js");
  assert.match(core, /import \{ preferShadowBase \} from "\.\/ios\/hotpath\.mjs"/);
  const findAiBase = core.slice(core.indexOf("export function findAiBase()"), core.indexOf("function findAiBaseRecursive"));
  assert.match(findAiBase, /preferShadowBase\(\)/, "findAiBase 未先看副本");
  assert.match(core, /\[dsh-purge-ios\] 副本优先于 process-entry/);
});

test("index.js：patchHost 内建且热路径全部改道", () => {
  const index = read("lib/index.js");
  assert.match(index, /function patchHost\(\) \{/);
  assert.match(index, /iosLifecycle\.attach\(ctx, cfg\)/);
  assert.match(index, /ios: iosLayer\.statusSummary\(\)/);
  assert.equal(index.includes("const target = resolveInstance().host;"), false);
  assert.equal(index.includes("selfCheck(resolveInstance().host,"), false);
  assert.equal(index.includes("aiBase: currentHost()"), false);
  assert.equal(index.includes("compatibility(resolveInstance().host)"), false);

  // 只剩 patchHost 内部的兜底还允许直接 resolveInstance
  const hits = [...index.matchAll(/resolveInstance\(\)\.host/g)];
  assert.equal(hits.length, 1, "resolveInstance().host 只应剩 patchHost 里的兜底");
});

test("uninstall.js：卸载会删副本", () => {
  const un = read("lib/uninstall.js");
  assert.match(un, /iosLayer\.removeShadow/);
  assert.match(un, /shadowMode/);
});

test("apply-ios-hooks --check 通过（钩子齐备、幂等）", () => {
  const r = spawnSync(process.execPath, ["scripts/apply-ios-hooks.mjs", "--check"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60000,
  });
  assert.equal(r.status, 0, `${r.stdout || ""}${r.stderr || ""}`);
  assert.match(r.stdout, /PASS|需要补的钩子/);
});

test("源码里不再残留旧包名（文档与上游说明除外）", () => {
  const roots = ["lib", "bin", "packages/purge-panel/src", "scripts", "test"];
  const skip = new Set(["apply-ios-hooks.mjs", "ios-anchors.test.mjs"]);
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "node_modules") continue;
        walk(rel);
        continue;
      }
      if (!/\.(mjs|cjs|js)$/.test(e.name) || skip.has(e.name)) continue;
      if (read(rel).includes(["dsh-purge", "community"].join("-"))) hits.push(rel);
    }
  };
  for (const r of roots) walk(r);
  assert.deepEqual(hits, []);
});
