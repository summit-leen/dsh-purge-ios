#!/usr/bin/env node
// 一条命令跑完发包前的全部闸门。
//
//   node scripts/ci.mjs           # 全量
//   node scripts/ci.mjs --fast    # 跳过面板打包校验（没装 esbuild 时可临时用）
//
// 步骤：
//   1. apply-ios-hooks --check     钩子齐备（上游改结构会在这里先炸）
//   2. node --test test/*.test.mjs 上游 800+ 用例 + iOS 两项
//   3. 面板 bundle 与源码一致
//   4. npm pack --dry-run          包清单能生成

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fast = process.argv.includes("--fast");
const results = [];

function step(name, cmd, args, opts = {}) {
  const { allowFail = false, ...spawnOpts } = opts;
  const t0 = Date.now();
  process.stdout.write(`\n▶ ${name}\n`);
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", ...spawnOpts });
  const ms = Date.now() - t0;
  const ok = r.status === 0;
  results.push({ name, ok: ok || allowFail, soft: !ok && allowFail, ms });
  if (allowFail) {
    if (!ok) console.warn(`\n! ${name} 有失败（已知上游问题，不阻塞闸门）`);
    return r;
  }
  if (!ok) {
    console.error(`\n✗ ${name} 失败（exit ${r.status}, ${ms}ms）`);
    summary();
    process.exit(r.status || 1);
  }
  return r;
}

function summary() {
  console.log("\n—— 结果 ——");
  for (const r of results) console.log(`${r.soft ? "!" : r.ok ? "✓" : "✗"} ${r.name}  ${r.ms}ms`);
}

const node = process.execPath;

step("iOS 钩子齐备", node, ["scripts/apply-ios-hooks.mjs", "--check"]);

const tests = fs
  .readdirSync(path.join(ROOT, "test"))
  .filter((f) => f.endsWith(".test.mjs"))
  .map((f) => path.join("test", f));
step(`测试（${tests.length} 个文件）`, node, ["--test", "--test-concurrency=4", ...tests]);
step("文档版本", node, ["scripts/check-docs.mjs"]);
if (!fast) {
  const esbuild = path.join(ROOT, "packages/purge-panel/node_modules/esbuild");
  if (!fs.existsSync(esbuild)) {
    console.error(
      "\n缺少 packages/purge-panel/node_modules/esbuild：先在该目录 npm install，或加 --fast 跳过面板校验",
    );
    process.exit(1);
  }
  step("面板状态", node, ["--test", "packages/purge-panel/test/status.test.cjs"]);
  step("面板 bundle 与源码一致", node, [
    "packages/purge-panel/scripts/build.mjs",
    "--community",
    "--check",
  ]);
} else {
  console.log("\n（--fast：跳过面板 bundle 校验）");
}

step("打包清单", "npm", ["pack", "--dry-run", "--ignore-scripts"]);

summary();
console.log("\nPASS：可以发版");
