#!/usr/bin/env node
// 跟版：把上游 tag 的文件覆盖进来，再重打 iOS 钩子。
//
// 本仓库是从上游快照起的，没有上游提交历史，所以不用 git merge，
// 而是「覆盖 + 重打钩」，冲突范围永远只有两处源码 + 元数据。
//
//   node scripts/sync-upstream.mjs                 # 跟上游 master
//   node scripts/sync-upstream.mjs --to v1.7.27    # 跟指定 tag
//   node scripts/sync-upstream.mjs --ci            # 跟完跑一遍 CI
//   node scripts/sync-upstream.mjs --dry-run       # 只列会变动的文件

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const USTREAM = ["https://github.com/kingcharleslzy-ai", "dsh-purge.git"].join("/");

const argv = process.argv.slice(2);
const to = (() => {
  const i = argv.indexOf("--to");
  return i >= 0 ? argv[i + 1] : "master";
})();
const dryRun = argv.includes("--dry-run");
const runCi = argv.includes("--ci");

// 这些是 fork 自己的东西，永不被上游覆盖
const PRESERVE = [
  "lib/ios/",
  "bin/dsh-purge-ios.mjs",
  "test/ios-",
  "scripts/apply-ios-hooks.mjs",
  "scripts/sync-upstream.mjs",
  "scripts/rename-package.mjs",
  "scripts/ci.mjs",
  "docs/ios-host.md",
  "docs/ci/",
  "README.md",
  "README.upstream.md",
  ".gitignore",
  ".github/workflows/",
];

const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
const kept = (r) => PRESERVE.some((p) => r === p || r.startsWith(p));

function copyTree(from, toDir, dry) {
  const changedFiles = [];
  const addedFiles = [];
  const walk = (cur) => {
    for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
      if (e.name === ".git" || e.name === "node_modules") continue;
      const src = path.join(cur, e.name);
      const dst = path.join(toDir, path.relative(from, src));
      const r = rel(dst);
      if (kept(r)) continue;
      if (e.isDirectory()) {
        walk(src);
        continue;
      }
      const exists = fs.existsSync(dst);
      const same = exists && fs.readFileSync(src).equals(fs.readFileSync(dst));
      if (same) continue;
      (exists ? changedFiles : addedFiles).push(r);
      if (!dry) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }
    }
  };
  walk(from);
  return { changedFiles, addedFiles };
}

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", ...opts });
  if (r.status !== 0) {
    console.error(`\n失败：${cmd} ${args.join(" ")}（exit ${r.status}）`);
    process.exit(r.status || 1);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-upstream-"));
try {
  console.log(`取上游 ${to} ...`);
  sh("git", ["clone", "--depth", "1", "--branch", to, USTREAM, tmp], { cwd: os.tmpdir() });

  const upkg = JSON.parse(fs.readFileSync(path.join(tmp, "package.json"), "utf8"));
  console.log(`上游 ${upkg.name}@${upkg.version}`);

  const { changedFiles, addedFiles } = copyTree(tmp, ROOT, dryRun);
  console.log(`覆盖 ${changedFiles.length} 个、新增 ${addedFiles.length} 个文件` +
    (dryRun ? "（dry-run，未写入）" : ""));
  for (const f of changedFiles.slice(0, 40)) console.log("  ~ " + f);
  for (const f of addedFiles.slice(0, 40)) console.log("  + " + f);

  // 上游 README 保留一份，主 README 是 fork 自己的
  if (!dryRun) fs.copyFileSync(path.join(tmp, "README.md"), path.join(ROOT, "README.upstream.md"));

  if (dryRun) {
    console.log("\ndry-run 结束：未改任何文件");
    process.exit(0);
  }

  console.log("\n[1/4] 机械改名 ...");
  sh(process.execPath, ["scripts/rename-package.mjs"]);

  console.log("\n[2/4] 重打 iOS 钩子 ...");
  sh(process.execPath, ["scripts/apply-ios-hooks.mjs"]);

  console.log("\n[3/4] 版本号 ...");
  const pkgFile = path.join(ROOT, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  pkg.version = `${upkg.version}-ios.1`;
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
  // 版本变了，安装地址也要跟着变
  sh(process.execPath, ["scripts/apply-ios-hooks.mjs"]);
  console.log(`  ${upkg.version} → ${pkg.version}`);

  // 面板 bundle 里内嵌源码与版本字面量；改名/改版本后不重建，CI 的 --check 一定报 stale。
  console.log("\n[4/4] 重建面板 bundle ...");
  sh(process.execPath, ["packages/purge-panel/scripts/build.mjs", "--community"]);

  if (runCi) {
    console.log("\n跑 CI ...");
    sh(process.execPath, ["scripts/ci.mjs"]);
  } else {
    console.log("\n下一步：node scripts/ci.mjs，然后改 release-notes 并发版");
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
