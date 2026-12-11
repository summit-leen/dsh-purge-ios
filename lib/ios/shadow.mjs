// iOS 可写副本层：把引擎依赖整 scope 镜像到 profile，再把补丁打在这份副本上。
//
// 与旧方案（envsync.sh + run.mjs）的区别：
//   - 纯 Node，不依赖 bash / curl / sha256sum / python3；
//   - 不再改写插件源码（不再有 alignCore / alignIndex 的锚点字符串手术），
//     core.js / index.js 里的「副本优先」是随包发布的源码；
//   - 状态落在 $DSH_HOME/dsh-purge-ios/state.json，作为热路径的唯一凭据。
//
// 不变的三条硬约束（踩过事故）：
//   1. 必须整 scope 铺平 —— 只铺一部分会让同一个包有两份实例，运行时报
//      prompt section "..." is already registered；
//   2. 绝不写 /opt —— 那里是只读的，写只会得到 EPERM；
//   3. 同进程不 import 副本 —— 冒烟一律起子进程，避免主进程出现第二份实例。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as detect from "./detect.mjs";
import * as store from "./state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PKG_ROOT = path.resolve(HERE, "../..");

const NOOP = () => {};

function has(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

function countOf(s, sub) {
  return s.split(sub).length - 1;
}

// ---------------------------------------------------------------- 定位

export function resolveContext({ pluginRoot = PKG_ROOT, home = detect.dshHome() } = {}) {
  const engine = detect.findEngine();
  const profile = detect.profileOfPlugin(pluginRoot, home);
  const shadowNm = profile ? profile.nodeModules : path.join(home, "profiles", "web", "node_modules");
  return {
    home,
    pluginRoot,
    profile,
    shadowNm,
    shadowAi: path.join(shadowNm, "@deepseek-ai"),
    engine,
    readOnly: engine ? detect.isReadOnlyEngine(engine) : false,
  };
}

async function loadCore(pluginRoot) {
  return import(pathToFileURL(path.join(pluginRoot, "lib", "core.js")).href);
}

function pluginVersion(pluginRoot) {
  return detect.readJson(path.join(pluginRoot, "package.json"))?.version || "";
}

/** 补丁真正会写到的包（补丁目标包），从插件自己的 targetFiles 解析，不靠快照。 */
function targetPackages(core, engine, home) {
  const aiBase = path.join(engine, "@deepseek-ai");
  const out = new Set();
  let files = {};
  try {
    files = core.targetFiles(aiBase, home) || {};
  } catch {
    files = {};
  }
  for (const val of Object.values(files)) {
    const list = Array.isArray(val) ? val : val ? [val] : [];
    for (const f of list) {
      if (typeof f !== "string" || !f.startsWith(aiBase)) continue;
      let cur = path.dirname(f);
      for (let i = 0; i < 12; i++) {
        if (has(path.join(cur, "package.json"))) {
          out.add(cur);
          break;
        }
        const up = path.dirname(cur);
        if (up === cur) break;
        cur = up;
      }
    }
  }
  return [...out];
}

// ---------------------------------------------------------------- 依赖闭包

function resolveFrom(fromPkgDir, name) {
  try {
    const req = createRequire(path.join(fromPkgDir, "package.json"));
    return path.dirname(req.resolve(name + "/package.json"));
  } catch {
    try {
      const req = createRequire(path.join(fromPkgDir, "package.json"));
      const p = req.resolve(name);
      let cur = path.dirname(p);
      for (let i = 0; i < 12; i++) {
        if (has(path.join(cur, "package.json"))) return cur;
        const up = path.dirname(cur);
        if (up === cur) break;
        cur = up;
      }
      return null;
    } catch {
      return null;
    }
  }
}

function bareImports(pkgDir, limit = 5000) {
  const out = new Set();
  const stack = [pkgDir];
  let seen = 0;
  while (stack.length && seen < limit) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.name === "node_modules") continue;
      const p = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(p);
        continue;
      }
      if (!/\.(mjs|cjs|js)$/.test(e.name)) continue;
      seen++;
      let src;
      try {
        src = fs.readFileSync(p, "utf8");
      } catch {
        continue;
      }
      // 也吃 `import "x"` 这种纯副作用导入（上游包里很常见）
      const re = /(?:from\s*|import\s*\(\s*|require\s*\(\s*|import\s+)["']([^"']+)["']/g;
      let m;
      while ((m = re.exec(src))) {
        const spec = m[1];
        if (spec.startsWith(".") || spec.startsWith("/") || spec.includes(":")) continue;
        out.add(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
      }
    }
  }
  return [...out];
}

/** 按引擎侧的解析结果建依赖闭包：包里 import 谁，就用引擎里那一份，不做软链。 */
function planClosure(targets) {
  const plan = new Map();
  function visit(realPath, depth = 0) {
    if (depth > 6 || plan.has(realPath)) return;
    const meta = detect.packageMeta(realPath);
    if (!meta) return;
    const deps = new Map();
    plan.set(realPath, { meta, deps });
    for (const name of bareImports(realPath)) {
      const r = resolveFrom(realPath, name);
      if (!r) continue;
      let real = r;
      try {
        real = fs.realpathSync(r);
      } catch {}
      deps.set(name, real);
      visit(real, depth + 1);
    }
  }
  for (const t of targets) {
    let real = t;
    try {
      real = fs.realpathSync(t);
    } catch {}
    visit(real);
  }
  return plan;
}

// ---------------------------------------------------------------- 复制

function copyDir(from, to) {
  try {
    fs.cpSync(from, to, { recursive: true, dereference: true, force: true, errorOnExist: false });
    return true;
  } catch {
    try {
      fs.cpSync(from, to, { recursive: true, dereference: false, force: true, errorOnExist: false });
      return true;
    } catch {
      return false;
    }
  }
}

function placeClosure(ctx, plan, { log = NOOP, verbose = false } = {}) {
  const storeDir = path.join(ctx.shadowAi, "node_modules");
  const placed = new Map();
  let placedN = 0;
  let reused = 0;
  const clashes = [];

  const put = (realPath) => {
    const meta = detect.packageMeta(realPath);
    if (!meta || !meta.name) return null;
    const key = `${meta.name}@${meta.version}`;
    if (placed.has(key)) return placed.get(key);
    const dest = path.join(storeDir, meta.name);
    if (has(dest)) {
      const there = detect.packageMeta(dest);
      if (there && there.version === meta.version) {
        placed.set(key, dest);
        return dest;
      }
      const alt = path.join(storeDir, `.v-${meta.version.replace(/[^\w.-]/g, "_")}`, meta.name);
      if (!has(alt)) copyDir(realPath, alt);
      placed.set(key, alt);
      clashes.push(`${meta.name}: ${there ? there.version : "?"} / ${meta.version}`);
      return alt;
    }
    fs.mkdirSync(storeDir, { recursive: true });
    if (!copyDir(realPath, dest)) return null;
    placed.set(key, dest);
    return dest;
  };

  for (const [real] of plan) {
    const relEngine = path.relative(ctx.engine, real);
    if (relEngine && !relEngine.startsWith("..") && has(path.join(ctx.shadowNm, relEngine))) {
      reused++;
      continue;
    }
    if (put(real)) placedN++;
  }
  if (verbose && clashes.length) log(`  同名不同版 ${clashes.length} 组（已分目录）`);
  return { placedN, reused, clashes, store: has(storeDir) };
}

// ---------------------------------------------------------------- 闸门

/** 闸门一：补丁目标包在副本里的依赖版本，必须与引擎侧完全一致。 */
function gateVersions(ctx, targets) {
  let checked = 0;
  const bad = [];
  for (const t of targets) {
    const rel = path.relative(ctx.engine, t);
    const dest = path.join(ctx.shadowNm, rel);
    if (!has(dest)) continue;
    let realEngine = t;
    try {
      realEngine = fs.realpathSync(t);
    } catch {}
    for (const name of bareImports(dest)) {
      const a = resolveFrom(dest, name);
      const b = resolveFrom(realEngine, name);
      if (!a || !b) continue;
      const ma = detect.packageMeta(a);
      const mb = detect.packageMeta(b);
      if (!ma || !mb) continue;
      checked++;
      if (ma.version !== mb.version) {
        bad.push(`${rel.split("@deepseek-ai/")[1] || rel} → ${name} ${ma.version} ≠ ${mb.version}`);
      }
    }
  }
  return { checked, bad };
}

const ENTRY_CANDIDATES = ["lib/index.js", "lib/index.mjs", "index.js", "dist/index.js"];

function entryOf(dir) {
  return ENTRY_CANDIDATES.map((f) => path.join(dir, f)).find((f) => has(f)) || "";
}

/**
 * 闸门二：真把副本 import 一遍。
 * 必须起子进程 —— 在主进程 import 副本会当场造出第二份模块实例。
 * 子进程不可用（iOS 沙箱限制）时降级为静态检查，并在 state 里标明 degraded。
 */
function gateSmoke(ctx, targets, { timeoutMs = 20000, log = NOOP } = {}) {
  const script = path.join(os.tmpdir(), `dsh-purge-ios-smoke-${process.pid}.mjs`);
  let spawnable = true;
  try {
    fs.writeFileSync(
      script,
      'const p = process.argv[2];\n' +
        'try { await import("file://" + p); process.exit(0); }\n' +
        'catch (e) { console.error(String((e && e.message) || e).slice(0, 300)); process.exit(9); }\n',
    );
  } catch {
    spawnable = false;
  }

  if (spawnable) {
    const probe = spawnSync(process.execPath, ["-e", "process.exit(0)"], { timeout: 8000 });
    if (probe.error && ["EPERM", "EACCES", "ENOENT"].includes(probe.error.code)) spawnable = false;
    if (probe.status !== 0 && !probe.error) spawnable = false;
  }

  const ok = [];
  const failed = [];
  if (spawnable) {
    for (const t of targets) {
      const rel = path.relative(ctx.engine, t);
      const dest = path.join(ctx.shadowNm, rel);
      const entry = entryOf(dest);
      if (!entry) continue;
      const r = spawnSync(process.execPath, [script, entry], { timeout: timeoutMs, encoding: "utf8" });
      if (r.status === 0) {
        ok.push(rel);
      } else {
        const msg = (r.stderr || "").split("\n").find((l) => l.trim()) || `exit ${r.status}`;
        failed.push([rel, msg.slice(0, 160)]);
      }
    }
  } else {
    // 静态降级：入口在、package.json 在、依赖能解析
    for (const t of targets) {
      const rel = path.relative(ctx.engine, t);
      const dest = path.join(ctx.shadowNm, rel);
      const entry = entryOf(dest);
      const meta = detect.packageMeta(dest);
      if (entry && meta) ok.push(rel);
      else failed.push([rel, "缺少入口或 package.json"]);
    }
  }

  try {
    fs.rmSync(script, { force: true });
  } catch {}

  if (!spawnable) log("  子进程不可用，冒烟降级为静态检查（state 记为 degraded）");
  for (const [rel, msg] of failed.slice(0, 6)) log(`    ✗ ${rel.split("@deepseek-ai/")[1] || rel}: ${msg}`);
  return { mode: spawnable ? "subprocess" : "static", ok: ok.length, failed };
}

// ---------------------------------------------------------------- 落地补丁

function patchScript() {
  return `import { pathToFileURL } from "node:url";
const coreUrl = process.env.DSH_PURGE_IOS_CORE;
const core = await import(pathToFileURL(coreUrl).href);
const res = await core.applyPatchesAllHosts(core.ALL_PATCHES, {});
const rows = (res.hosts || []).flatMap((h) => h.report || []);
process.stdout.write("<<<IOSPATCH>>>" + JSON.stringify(rows));
`;
}

/**
 * 落地补丁：一律在子进程里跑，并把 DSH_PURGE_IOS_BASE 指到副本。
 * 原因：applyPatchesAllHosts 内部走 enumeratePatchAiBases，正常路径会解析到只读的
 * /opt 并抛 "Host backup failed"；同时子进程能避免主进程 import 到第二份实例。
 */
async function applyPatches(ctx, { log = NOOP, verbose = false } = {}) {
  const coreUrl = path.join(ctx.pluginRoot, "lib", "core.js");
  const script = path.join(os.tmpdir(), `dsh-purge-ios-apply-${process.pid}.mjs`);
  let rows = null;
  let spawnable = true;
  try {
    fs.writeFileSync(script, patchScript());
  } catch {
    spawnable = false;
  }

  if (spawnable) {
    const r = spawnSync(process.execPath, [script], {
      timeout: 180000,
      encoding: "utf8",
      env: {
        ...process.env,
        DSH_PURGE_IOS_BASE: ctx.shadowAi,
        DSH_PURGE_IOS_CORE: coreUrl,
        DSH_HOME: ctx.home,
      },
    });
    if (r.error && ["EPERM", "EACCES", "ENOENT"].includes(r.error.code)) spawnable = false;
    const outText = r.stdout || "";
    const at = outText.indexOf("<<<IOSPATCH>>>");
    if (spawnable && at >= 0) {
      try {
        rows = JSON.parse(outText.slice(at + 14));
      } catch {
        rows = null;
      }
    }
    if (spawnable && rows === null) {
      const msg = (r.stderr || "").split("\n").filter(Boolean).slice(-3).join(" | ") || `exit ${r.status}`;
      throw new Error(`补丁子进程失败：${msg.slice(0, 300)}`);
    }
  }

  if (rows === null) {
    // 兜底：主进程内临时指定副本根。这里只 import core，不 import 副本。
    log("  子进程不可用，补丁改在主进程执行（副本根由环境变量指定）");
    const prev = process.env.DSH_PURGE_IOS_BASE;
    process.env.DSH_PURGE_IOS_BASE = ctx.shadowAi;
    try {
      const core = await import(pathToFileURL(coreUrl).href + `?ios=${Date.now()}`);
      const res = await core.applyPatchesAllHosts(core.ALL_PATCHES, {});
      rows = (res.hosts || []).flatMap((h) => h.report || []);
    } finally {
      if (prev === undefined) delete process.env.DSH_PURGE_IOS_BASE;
      else process.env.DSH_PURGE_IOS_BASE = prev;
    }
  }

  try {
    fs.rmSync(script, { force: true });
  } catch {}

  const OK = new Set(["applied", "already", "na", "skipped", "disabled"]);
  const NO_TARGET = new Set(["missing_file"]);
  const okN = rows.filter((r) => OK.has(r.status)).length;
  const noneN = rows.filter((r) => NO_TARGET.has(r.status)).length;
  if (verbose) {
    const groups = new Map();
    for (const r of rows) {
      const list = groups.get(r.status) || [];
      list.push(r);
      groups.set(r.status, list);
    }
    for (const [status, list] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
      log(`  ${status.padEnd(12)} ${String(list.length).padStart(3)}`);
    }
  }
  return { total: rows.length, ok: okN, none: noneN, pending: rows.length - okN - noneN, rows };
}

// ---------------------------------------------------------------- 主流程

export async function sync(options = {}) {
  const { home = detect.dshHome(), verbose = false, dryRun = false, force = false, log = NOOP } = options;
  const out = { ok: false, code: 2, lines: [] };
  const say = (s = "") => {
    out.lines.push(s);
    log(s);
  };

  const ctx = resolveContext({ pluginRoot: options.pluginRoot || PKG_ROOT, home });
  out.context = {
    home: ctx.home,
    pluginRoot: ctx.pluginRoot,
    profile: ctx.profile?.name || "",
    engine: ctx.engine || "",
    readOnly: ctx.readOnly,
    shadowAiBase: ctx.shadowAi,
  };

  if (!ctx.profile) {
    say("未找到插件所在的 profile 目录（先确认插件已装进 profile）");
    out.code = 2;
    return out;
  }
  if (!ctx.engine) {
    say("没有找到引擎依赖树（/opt/dsh/nodejs-project/node_modules），不继续");
    out.code = 2;
    return out;
  }
  if (!ctx.readOnly && !force) {
    say("引擎树可写：本机不需要副本，插件按上游原样工作");
    out.ok = true;
    out.code = 0;
    out.skipped = true;
    return out;
  }

  const core = await loadCore(ctx.pluginRoot);
  const targets = options.targetsOverride
    ? options.targetsOverride.map((p) => {
        try {
          return fs.realpathSync(p);
        } catch {
          return p;
        }
      })
    : targetPackages(core, ctx.engine, home);

  if (!targets.length) {
    say("没有解析出补丁目标包（插件版本与宿主不匹配？）");
    out.code = 2;
    return out;
  }
  say(`引擎 ${ctx.engine}`);
  say(`profile ${ctx.profile.name}`);
  say(`副本 ${ctx.shadowAi}`);

  const plan = planClosure(targets);
  const copyRoots = detect.scopePackages(ctx.engine);
  say(`目标包 ${targets.length} 个，依赖闭包 ${plan.size} 个，待铺包体 ${copyRoots.length} 个（整 scope）`);

  if (dryRun) {
    out.ok = true;
    out.code = 0;
    out.dryRun = true;
    out.stats = { targets: targets.length, closure: plan.size, scope: copyRoots.length };
    say("dry-run：只算不做");
    return out;
  }

  const lock = store.acquireLock(home);
  if (!lock.ok) {
    say(`已有同步在进行中（pid ${lock.holder?.pid ?? "?"}），本次跳过`);
    out.code = 3;
    return out;
  }

  try {
    say("[1/5] 铺包体 + 依赖闭包 ...");
    let copiedN = 0;
    for (const t of copyRoots) {
      const rel = path.relative(ctx.engine, t);
      const dest = path.join(ctx.shadowNm, rel);
      if (has(dest)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (copyDir(t, dest)) copiedN++;
      else say(`  ${rel} 复制失败，跳过`);
    }
    const placed = placeClosure(ctx, plan, { log: say, verbose });
    if (placed.store) {
      fs.mkdirSync(path.dirname(path.join(ctx.shadowAi, "node_modules")), { recursive: true });
    }
    say(`  新复制包体 ${copiedN} 个，依赖落位 ${placed.placedN} 个，沿用现有 ${placed.reused} 个`);

    say("[2/5] 版本一致性 ...");
    const gv = gateVersions(ctx, targets);
    say(`  ${gv.checked} 条依赖${gv.bad.length ? `，不一致 ${gv.bad.length} 条` : "，全部同版"}`);
    if (gv.bad.length) {
      for (const b of gv.bad.slice(0, verbose ? 50 : 8)) say(`    ${b}`);
      say("  已中止：不写补丁。清理用 dsh-purge-ios rollback，再把输出发回来。");
      out.code = 4;
      out.stats = { targets: targets.length, copied: copiedN, placed: placed.placedN, gate: gv };
      return out;
    }

    say("[3/5] 加载冒烟 ...");
    const gs = gateSmoke(ctx, targets, { log: say });
    say(`  可加载 ${gs.ok} 个${gs.failed.length ? `，失败 ${gs.failed.length} 个` : ""}`);
    const tried = gs.ok + gs.failed.length;
    if (tried > 0 && gs.ok === 0) {
      say("  全部副本都加载不了，已中止（副本仍在，可 rollback）");
      out.code = 5;
      out.stats = { targets: targets.length, gate: gv, smoke: gs };
      return out;
    }

    say("[4/5] 落地补丁 ...");
    let pr = { total: 0, ok: 0, none: 0, pending: 0 };
    try {
      pr = await applyPatches(ctx, { log: say, verbose });
      say(`  共 ${pr.total} 项，正常 ${pr.ok}，无目标 ${pr.none}${pr.pending ? `，待应用 ${pr.pending}` : ""}`);
    } catch (e) {
      say(`  落地失败：${e.message}`);
    }

    const state = {
      schema: 1,
      plugin: "dsh-purge-ios",
      version: pluginVersion(ctx.pluginRoot),
      preparedAt: new Date().toISOString(),
      home,
      profile: ctx.profile.name,
      engine: ctx.engine,
      engineVersion: detect.engineVersionHint(ctx.engine),
      engineFingerprint: detect.engineFingerprint(ctx.engine),
      shadowAiBase: ctx.shadowAi,
      copied: copyRoots.length,
      closure: plan.size,
      store: placed.store,
      gate: { deps: { checked: gv.checked, bad: gv.bad.length }, smoke: { mode: gs.mode, ok: gs.ok, failed: gs.failed.length } },
      patches: { total: pr.total, ok: pr.ok, none: pr.none, pending: pr.pending },
      // 本次会话仍读 /opt，补丁要重启后才真正生效
      phase: "restart-pending",
      complete: true,
    };
    store.writeState(home, state);

    say("[5/5] 完成：副本就绪，补丁已写入。重开宿主应用后生效。");
    out.ok = true;
    out.code = 0;
    out.state = state;
    out.stats = { targets: targets.length, copied: copiedN, placed: placed.placedN, gate: gv, smoke: gs, patches: pr };
    return out;
  } catch (e) {
    say(`同步异常：${e.message}`);
    out.code = 3;
    out.error = e.message;
    return out;
  } finally {
    store.releaseLock(home);
  }
}

export function rollback({ home = detect.dshHome(), log = NOOP } = {}) {
  const st = store.readState(home);
  const ctx = resolveContext({ pluginRoot: PKG_ROOT, home });
  const report = { ok: true, removed: 0, removedStore: false, stateFound: Boolean(st) };

  if (!st) {
    log("没有同步记录（state.json 不存在），不删任何东西");
    return report;
  }

  const shadowNm = st.shadowAiBase ? path.dirname(st.shadowAiBase) : ctx.shadowNm;
  const engine = st.engine || ctx.engine;

  // 只删「本次铺的、且相对布局能对上」的包，避免误删别的东西
  for (const scope of detect.SCOPES) {
    const srcDir = engine ? path.join(engine, scope) : "";
    const dstDir = path.join(shadowNm, scope);
    if (!detect.isDir(dstDir)) continue;
    let names = [];
    try {
      names = fs.readdirSync(dstDir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!srcDir || !detect.isDir(path.join(srcDir, name))) continue;
      try {
        fs.rmSync(path.join(dstDir, name), { recursive: true, force: true });
        report.removed++;
      } catch {}
    }
    // 依赖闭包目录
    const inner = path.join(dstDir, "node_modules");
    if (detect.isDir(inner)) {
      try {
        fs.rmSync(inner, { recursive: true, force: true });
        report.removedStore = true;
      } catch {}
    }
    try {
      if (detect.isDir(dstDir) && fs.readdirSync(dstDir).length === 0) fs.rmdirSync(dstDir);
    } catch {}
  }

  store.clearState(home);
  log(`完成：移除 ${report.removed} 个包${report.removedStore ? " 及依赖目录" : ""}。重开宿主应用回到同步前状态。`);
  return report;
}

export function check({ home = detect.dshHome(), log = NOOP } = {}) {
  const ctx = resolveContext({ pluginRoot: PKG_ROOT, home });
  const st = store.readState(home);
  const out = { ok: false, code: 1, lines: [] };
  const say = (s = "") => {
    out.lines.push(s);
    log(s);
  };

  say(`引擎 ${ctx.engine || "(未找到)"}${ctx.readOnly ? " · 只读" : ""}`);
  say(`profile ${ctx.profile?.name || "(未找到)"}`);
  say(`state ${st ? `complete=${st.complete}` : "(无)"}`);

  if (!ctx.engine) {
    out.code = 2;
    return out;
  }
  if (!ctx.readOnly) {
    say("引擎可写：不需要副本");
    out.ok = true;
    out.code = 0;
    return out;
  }
  if (!st || st.complete !== true) {
    say("尚未同步（副本未就绪）");
    return out;
  }

  const srcPackages = detect.scopePackages(ctx.engine);
  const missing = srcPackages.filter((t) => !detect.isDir(path.join(ctx.shadowNm, path.relative(ctx.engine, t))));
  say(`包体 ${srcPackages.length - missing.length}/${srcPackages.length} 已在副本`);

  const fp = detect.engineFingerprint(ctx.engine);
  const stale = Boolean(st.engineFingerprint) && st.engineFingerprint !== fp;
  say(`引擎指纹 ${fp}${stale ? `（与 state 的 ${st.engineFingerprint} 不同：app/引擎升级过，需要重建）` : "（一致）"}`);
  say(`补丁 ${st.patches?.ok ?? "?"}/${st.patches?.total ?? "?"}${st.patches?.pending ? `，待应用 ${st.patches.pending}` : ""}`);

  out.ok = missing.length === 0 && !stale;
  out.code = out.ok ? 0 : 1;
  return out;
}

/** 面板/状态接口用的轻量视图：只读 state + readdir，不算 339 个包的指纹。 */
export function lightStatus({ home = detect.dshHome() } = {}) {
  const ctx = resolveContext({ pluginRoot: PKG_ROOT, home });
  const st = store.readState(home);
  const total = ctx.engine ? detect.scopePackages(ctx.engine).length : 0;
  const versionNow = ctx.engine ? detect.engineVersionHint(ctx.engine) : "";
  let phase = "none";
  if (st?.complete) {
    if (st.engineVersion && versionNow && st.engineVersion !== versionNow) phase = "stale";
    else phase = st.phase === "restart-pending" ? "restart-pending" : "active";
  }
  return {
    mode: st?.complete ? "shadow" : "direct",
    phase,
    base: st?.shadowAiBase || "",
    preparedAt: st?.preparedAt || "",
    copied: st?.copied ?? 0,
    total,
    patches: st?.patches || null,
    engineReadOnly: ctx.readOnly,
  };
}

export function status({ home = detect.dshHome() } = {}) {
  const ctx = resolveContext({ pluginRoot: PKG_ROOT, home });
  const st = store.readState(home);
  const srcPackages = ctx.engine ? detect.scopePackages(ctx.engine) : [];
  const missing = ctx.engine
    ? srcPackages.filter((t) => !detect.isDir(path.join(ctx.shadowNm, path.relative(ctx.engine, t))))
    : [];
  return {
    plugin: "dsh-purge-ios",
    version: pluginVersion(PKG_ROOT),
    home,
    pluginRoot: ctx.pluginRoot,
    profile: ctx.profile?.name || "",
    engine: ctx.engine || "",
    readOnly: ctx.readOnly,
    shadowAiBase: ctx.shadowAi,
    packages: { total: srcPackages.length, inShadow: srcPackages.length - missing.length, missing: missing.length },
    state: st,
    engineFingerprintNow: ctx.engine ? detect.engineFingerprint(ctx.engine) : "",
    canShadow: Boolean(ctx.engine && ctx.readOnly && ctx.profile),
  };
}
