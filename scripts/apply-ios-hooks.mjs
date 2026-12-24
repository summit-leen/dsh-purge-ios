#!/usr/bin/env node
// 把 iOS 副本层的「四处挂钩」重新钉到上游源码上（幂等）。
//
// 为什么要脚本化：fork 是从上游快照开始的，没有上游提交历史，跟版只能
// 「覆盖上游文件 → 重新打钩」。钩子一旦因为上游改结构而失配，这里会直接
// 报错并指出缺哪个锚点，而不是让插件带着半截逻辑上线。
//
//   node scripts/apply-ios-hooks.mjs           # 打钩（已打则跳过）
//   node scripts/apply-ios-hooks.mjs --check   # 只检查，不改文件

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");

const errors = [];
const applied = [];

function load(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function save(rel, text) {
  if (CHECK) return;
  fs.writeFileSync(path.join(ROOT, rel), text);
}

function once(file, text, anchor, label) {
  const n = text.split(anchor).length - 1;
  if (n !== 1) {
    errors.push(`${file}: 锚点「${label}」出现 ${n} 次（期望 1 次）`);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- core.js

function coreHooks() {
  const rel = "lib/core.js";
  let s = load(rel);
  const before = s;

  if (!s.includes('from "./ios/hotpath.mjs"')) {
    const anchor = 'import * as desktop from "./desktop.js";';
    if (!once(rel, s, anchor, "desktop import")) return;
    s = s.replace(anchor, anchor + '\nimport { preferShadowBase } from "./ios/hotpath.mjs";');
    applied.push(`${rel}: 引入 preferShadowBase`);
  }

  if (!/findAiBase\(\)[\s\S]{0,400}preferShadowBase\(\)/.test(s)) {
    const anchor = `export function findAiBase() {
  return remember("ai", () => {
    if (adapterFor(detectSurface()) === "desktop") return findAiBaseDesktop();
    return findAiBaseWeb();
  });
}`;
    if (!once(rel, s, anchor, "findAiBase 函数")) return;
    s = s.replace(
      anchor,
      `export function findAiBase() {
  return remember("ai", () => {
    if (adapterFor(detectSurface()) === "desktop") return findAiBaseDesktop();
    // [dsh-purge-ios] iOS 只读宿主：profile 里的可写副本优先。只看 complete 的 state，
    // 半截副本不会被当成宿主根。
    try {
      const shadow = preferShadowBase();
      if (shadow) return shadow;
    } catch { /* 副本不可用 → 沿用上游解析 */ }
    return findAiBaseWeb();
  });
}`,
    );
    applied.push(`${rel}: findAiBase 副本优先`);
  }

  if (!s.includes("[dsh-purge-ios] 副本优先于 process-entry")) {
    const anchor = `  const selected = resolveInstance();
  if (selected.host || process.env.DSH_BASE || process.env.PURGE_DSH_CLI) {
    add(selected.host);
    return out;
  }`;
    if (!once(rel, s, anchor, "enumeratePatchAiBases 前置段")) return;
    s = s.replace(
      anchor,
      `  // [dsh-purge-ios] 副本优先于 process-entry 判定：补丁必须打在那份可写副本上。
  try {
    const shadow = preferShadowBase();
    if (shadow) {
      add(shadow);
      return out;
    }
  } catch { /* 副本不可用 */ }
${anchor}`,
    );
    applied.push(`${rel}: enumeratePatchAiBases 副本优先`);
  }

  if (s !== before) save(rel, s);
}

// ---------------------------------------------------------------- index.js

const PATCH_HOST = `/**
 * [dsh-purge-ios] 补丁目标根：优先 profile 里的可写副本。
 * iOS app 包内的安装树写入返回 EPERM，所以先镜像整 scope 到 profile 再打。
 */
function patchHost() {
  try {
    const shadow = core.findAiBase();
    if (shadow) return shadow;
  } catch { /* 副本不可用 → 退回 process-entry */ }
  return resolveInstance().host;
}

`;

function indexHooks() {
  const rel = "lib/index.js";
  let s = load(rel);
  const before = s;

  if (!s.includes('from "./ios/lifecycle.mjs"')) {
    const anchor = 'import * as core from "./core.js";';
    if (!once(rel, s, anchor, "core import")) return;
    s = s.replace(
      anchor,
      anchor + '\nimport * as iosLifecycle from "./ios/lifecycle.mjs";\nimport * as iosLayer from "./ios/index.mjs";',
    );
    applied.push(`${rel}: 引入 iOS 层`);
  }

  if (!s.includes("function patchHost()")) {
    const anchor = "export function apply(ctx, config) {";
    if (!once(rel, s, anchor, "apply 入口")) return;
    s = s.replace(anchor, PATCH_HOST + anchor);
    applied.push(`${rel}: 新增 patchHost()`);
  }

  if (!s.includes("iosLifecycle.attach(ctx, cfg)")) {
    const anchor = "  const cfg = { ...DEFAULTS, ...(config || {}) };";
    if (!once(rel, s, anchor, "apply 配置行")) return;
    s = s.replace(
      anchor,
      anchor +
        `
  // [dsh-purge-ios] 只读宿主：首启 / app 升级后异步铺副本（不阻塞启动，不 import 副本）
  try {
    iosLifecycle.attach(ctx, cfg);
  } catch { /* 副本层异常不影响上游功能 */ }`,
    );
    applied.push(`${rel}: 挂生命周期`);
  }

  for (const [from, to, label] of [
    ["const target = resolveInstance().host;", "const target = patchHost();", "status/compat 目标根"],
    ["selfCheck(resolveInstance().host,", "selfCheck(patchHost(),", "selfcheck 目标根"],
    ["aiBase: currentHost()", "aiBase: patchHost()", "maintenance 目标根"],
    ["compatibility(resolveInstance().host)", "compatibility(patchHost())", "兼容级别目标根"],
  ]) {
    if (s.includes(from)) {
      s = s.split(from).join(to);
      applied.push(`${rel}: ${label}`);
    }
  }

  if (s !== before) save(rel, s);
}

// ---------------------------------------------------------------- status 接口

function statusHook() {
  const rel = "lib/index.js";
  let s = load(rel);
  if (s.includes("ios: iosLayer.statusSummary()")) return;
  const anchor = "              plugin_version: updater.runningVersion(),";
  if (!once(rel, s, anchor, "status.plugin_version")) return;
  s = s.replace(
    anchor,
    anchor +
      `
              // [dsh-purge-ios] 只读宿主的副本状态：面板据此显示「iOS 副本 N/N」
              ios: iosLayer.statusSummary(),`,
  );
  applied.push(`${rel}: status 返回 ios`);
  save(rel, s);
}

// ---------------------------------------------------------------- uninstall.js

function uninstallHook() {
  const rel = "lib/uninstall.js";
  let s = load(rel);
  if (s.includes("iosLayer.removeShadow")) return;

  if (!s.includes('from "./ios/index.mjs"')) {
    const anchor = 'import { PURGE_PACKAGES } from "./community.js";';
    if (!once(rel, s, anchor, "community import")) return;
    s = s.replace(anchor, anchor + '\nimport * as iosLayer from "./ios/index.mjs";');
  }

  const skipAnchor = `  const applied = wasApplied(state);
  const dshHome = state.dsh_home || core.findDshHome();`;
  if (!once(rel, s, skipAnchor, "uninstall 开头")) return;
  s = s.replace(
    skipAnchor,
    skipAnchor +
      `
  // [dsh-purge-ios] 副本模式下补丁打在 profile 镜像上，整份镜像马上要删，
  // 不必逐条还原；卸载末尾直接删副本即可。
  const iosShadow = iosLayer.statusSummary({ home: dshHome });
  const shadowMode = iosShadow.mode === "shadow";`,
  );

  const revertAnchor = `    if (state.ai_base) {
      report.patches = await core.revertAll(state.ai_base);`;
  if (!once(rel, s, revertAnchor, "revertAll 调用")) return;
  s = s.replace(
    revertAnchor,
    `    if (state.ai_base && !shadowMode) {
      report.patches = await core.revertAll(state.ai_base);`,
  );

  const tailAnchor = "  report.cleanup = collectCleanupDirs(profiles, dshHome);\n  return report;";
  if (!once(rel, s, tailAnchor, "uninstall 结尾")) return;
  s = s.replace(
    tailAnchor,
    `  report.cleanup = collectCleanupDirs(profiles, dshHome);

  // 删副本（失败则退回逐条还原，至少别把打好补丁的镜像留在只读宿主前面）
  if (shadowMode) {
    try {
      report.ios = iosLayer.removeShadow({ home: dshHome });
      if (applied) report.reverted = true;
    } catch (e) {
      report.ios = { removed: false, error: String(e?.message || e) };
      try {
        if (state.ai_base) report.patches = await core.revertAll(state.ai_base);
        if (applied) report.reverted = true;
      } catch (e2) {
        report.errors.push(\`revert ios shadow: \${e2.message || e2}\`);
      }
    }
  }
  return report;`,
  );

  applied.push(`${rel}: 卸载时删副本`);
  save(rel, s);
}

// ---------------------------------------------------------------- package.json

const META = {
  name: "dsh-purge-ios",
  repo: "summit-leen/dsh-purge-ios",
  description:
    "（iOS 专用分支）dsh-purge 社区版 + 只读宿主可写副本层：在 iOS app 内把引擎依赖整 scope 镜像到 profile 再打补丁，原件零改动。",
};

function packageHook() {
  const rel = "package.json";
  const pkg = JSON.parse(load(rel));
  const before = JSON.stringify(pkg);
  pkg.name = META.name;
  if (!/-ios\.\d+$/.test(String(pkg.version))) pkg.version = `${pkg.version}-ios.1`;
  pkg.description = META.description;
  pkg.repository = { type: "git", url: `git+https://github.com/${META.repo}.git` };
  pkg.homepage = `https://github.com/${META.repo}#readme`;
  pkg.bugs = { url: `https://github.com/${META.repo}/issues` };
  pkg.bin = { ...(pkg.bin || {}), "dsh-purge-ios": "bin/dsh-purge-ios.mjs" };
  pkg.dsh = pkg.dsh || {};
  pkg.dsh.install = {
    ...(pkg.dsh.install || {}),
    preferred: "tarball",
    tarball: `https://github.com/${META.repo}/releases/download/v${pkg.version}/${META.name}-${pkg.version}.tgz`,
    git: `https://github.com/${META.repo}.git`,
  };
  pkg.keywords = [...new Set([...(pkg.keywords || []), "ios", "writable-host", "eperm"])];
  pkg.scripts = pkg.scripts || {};
  pkg.scripts["test:ios"] =
    "node --test test/ios-shadow.test.mjs test/ios-anchors.test.mjs test/ios-boost.test.mjs test/ios-recovery.test.mjs";
  pkg.scripts.ci = "node scripts/ci.mjs";
  pkg.scripts["sync:upstream"] = "node scripts/sync-upstream.mjs";
  if (JSON.stringify(pkg) !== before) {
    applied.push(`${rel}: 元数据对齐`);
    if (!CHECK) fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(pkg, null, 2) + "\n");
  }
}

// ---------------------------------------------------------------- main

for (const fn of [packageHook, coreHooks, indexHooks, statusHook, uninstallHook]) fn();

if (errors.length) {
  console.error("iOS 钩子失配：");
  for (const e of errors) console.error("  - " + e);
  console.error("上游可能改了结构，先看 lib/ios 与上游对应函数的差异再手工对齐。");
  process.exit(1);
}

if (CHECK) {
  console.log(applied.length ? `需要补的钩子 ${applied.length} 处：\n  ${applied.join("\n  ")}` : "PASS: iOS 钩子齐备");
  process.exit(applied.length ? 2 : 0);
}
console.log(applied.length ? `已补齐 ${applied.length} 处：\n  ${applied.join("\n  ")}` : "无需改动：钩子已齐备");
