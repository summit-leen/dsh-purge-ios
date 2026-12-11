#!/usr/bin/env node
// 机械改名：把上游包名 / 仓库地址换成 fork 的。
//
// 只处理「改名」，不碰钩子（钩子见 apply-ios-hooks.mjs）。
// 幂等，可重复跑；sync-upstream 覆盖上游文件后会调用它。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const FROM_NAME = ["dsh-purge", "community"].join("-");
const TO_NAME = "dsh-purge-ios";
const FROM_REPO = ["kingcharleslzy-ai", "dsh", "purge"].join("/");
const TO_REPO = ["summit", "leen", "dsh-purge-ios"].join("/");

const ROOTS = ["lib", "bin", "packages", "scripts", "test"];
const FILES = ["client.js", "cordis.patch.yml", "package.json"];

function rewrite(text) {
  return text
    .split(FROM_NAME).join(TO_NAME)
    .split(FROM_REPO).join(TO_REPO)
    .split(FROM_REPO.replace("/", "\\/")).join(TO_REPO.replace("/", "\\/"))
    .split("summit-leen.github.io/dsh-purge-ios").join("summit-leen.github.io/dsh-purge-ios");
}

const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(mjs|cjs|js|json|yml|yaml)$/.test(e.name)) out.push(p);
  }
  return out;
}

const SELF = "scripts/rename-package.mjs";
const targets = [];
for (const r of ROOTS) {
  const abs = path.join(ROOT, r);
  if (fs.existsSync(abs)) walk(abs, targets);
}
for (const f of FILES) {
  const abs = path.join(ROOT, f);
  if (fs.existsSync(abs)) targets.push(abs);
}

let changed = 0;
for (const file of targets) {
  if (rel(file) === SELF) continue;
  const before = fs.readFileSync(file, "utf8");
  const after = rewrite(before);
  if (after !== before) {
    fs.writeFileSync(file, after);
    changed++;
    console.log("  ~ " + path.relative(ROOT, file));
  }
}
console.log(changed ? `改名完成：${changed} 个文件` : "改名完成：无需改动");
