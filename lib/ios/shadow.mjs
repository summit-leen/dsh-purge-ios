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
import path from "node:path";
import { createRequire, isBuiltin } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as detect from "./detect.mjs";
import * as store from "./state.mjs";
import * as tx from "./transaction.mjs";
import { inspect, validPackage } from "./health.mjs";
import { describeShadow } from "./hotpath.mjs";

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
      if (typeof f !== "string" || !f.startsWith(aiBase + path.sep)) continue;
      let cur = path.dirname(f);
      for (let i = 0; i < 12 && cur.startsWith(aiBase + path.sep); i++) {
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
        if (isBuiltin(spec) || spec.startsWith(".") || spec.startsWith("/") || spec.includes(":")) continue;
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

async function copyDir(from, to) {
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  const restricted = [];
  // 出错就放弃这一代。不能回退到保留符号链接，否则写补丁可能写回源目录。
  await fs.promises.cp(from, to, {
    recursive: true,
    dereference: true,
    force: false,
    errorOnExist: true,
    mode: fs.constants.COPYFILE_FICLONE,
    filter(src, dest) {
      // cp 会继承 0444/0555。只记录需调整的目标，复制完成后再改副本权限。
      const st = fs.statSync(src);
      const required = st.isDirectory() ? 0o700 : 0o600;
      if ((st.mode & required) !== required) restricted.push({ dest, required });
      return true;
    },
  });
  for (const { dest, required } of restricted) {
    const st = await fs.promises.lstat(dest);
    if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) throw Error("副本文件类型异常");
    await fs.promises.chmod(dest, (st.mode & 0o777) | required);
  }
}
function manifestRow(dir, rel) {
  const meta = detect.packageMeta(dir);
  if (!meta) throw Error("包元数据不完整 " + rel);
  const entry = entryOf(dir);
  return { rel, ...meta, entry: entry ? detect.relativePackage(dir, entry) : "" };
}
async function placeClosure(ctx, plan, manifest, { log = NOOP, verbose = false } = {}) {
  const scope = new Set(manifest.map((x) => x.rel));
  const shared = new Map();
  let embedded = 0;
  for (const [consumer, { deps }] of plan) {
    for (const [name, real] of deps) {
      if (!plan.has(real) || scope.has(detect.relativePackage(ctx.engine, real))) continue;
      // 整包复制已带上调用者自己的 node_modules。私有版本不能占用共享位置。
      if (has(path.join(consumer, "node_modules", name, "package.json"))) {
        embedded++;
        continue;
      }
      const existing = shared.get(name);
      if (existing && existing !== real) {
        // 多层提升时，以宿主 scope 下 Node 实际解析到的包为准，仍由版本检查确认。
        const source = resolveFrom(path.join(ctx.engine, "@deepseek-ai"), name);
        if (!source || !plan.has(source)) throw Error("无法确定共享依赖 " + name);
        shared.set(name, source);
      } else {
        shared.set(name, real);
      }
    }
  }
  for (const [name, real] of shared) {
    const rel = "@deepseek-ai/node_modules/" + name;
    const dest = tx.packagePath(ctx.shadowNm, rel);
    await copyDir(real, dest);
    const row = manifestRow(dest, rel);
    if (real === path.join(ctx.engine, name)) row.engineRoot = true;
    manifest.push(row);
  }
  if (verbose) log("随包复制的私有依赖 " + embedded + " 项，共享依赖 " + shared.size + " 项");
  return { placedN: shared.size, store: shared.size > 0 };
}

// ---------------------------------------------------------------- 闸门

/** 闸门一：补丁目标包在副本里的依赖版本，必须与引擎侧完全一致。 */
function gateVersions(ctx, targets, manifest) {
  const byRel = new Map(manifest.map((row) => [row.rel, row]));
  let checked = 0;
  const bad = [];
  for (const t of targets) {
    const rel = detect.relativePackage(ctx.engine, t);
    const dest = path.join(ctx.shadowNm, rel);
    if (!has(dest)) continue;
    let realEngine = t;
    try {
      realEngine = fs.realpathSync(t);
    } catch {}
    for (const name of bareImports(dest)) {
      const a = resolveFrom(dest, name);
      const b = resolveFrom(realEngine, name);
      if (b && !a) bad.push(rel + " 缺少依赖 " + name);
      if (!a || !b) continue;
      const ma = detect.packageMeta(a);
      const mb = detect.packageMeta(b);
      if (!ma || !mb) {
        bad.push(rel + " 依赖元数据不完整 " + name);
        continue;
      }
      checked++;
      if (ma.name !== mb.name || ma.version !== mb.version) {
        bad.push(`${rel.split("@deepseek-ai/")[1] || rel} → ${name} ${ma.version} ≠ ${mb.version}`);
      } else if (a === path.join(dest, "node_modules", name) && byRel.has(rel)) {
        // 私有包与调用者一起切换，只记录校验信息，不能当作独立的事务条目。
        (byRel.get(rel).embedded ??= []).push({ spec: name, ...ma });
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
  const script = path.join(ctx.shadowNm, ".smoke.mjs");
  let spawnable = true;
  try {
    fs.writeFileSync(
      script,
      'import {pathToFileURL} from "node:url"; const p = process.argv[2];\n' +
        "try { await import(pathToFileURL(p).href); process.exit(0); }\n" +
        "catch (e) { console.error(String((e && e.message) || e).slice(0, 300)); process.exit(9); }\n",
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
      if (!entry) {
        failed.push([rel, "缺少入口"]);
        continue;
      }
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

// 只传入明确的暂存目录。即使主进程需要兜底，也不能改变共享的进程环境。
async function runPatches(core, base) {
  const result = await core.applyPatchesAllHosts(core.ALL_PATCHES, {
    resolvedAiBase: base,
    iosStaging: true,
  });
  const hosts = result?.hosts;
  if (hosts?.length !== 1 || (hosts[0].aiBase && path.resolve(hosts[0].aiBase) !== path.resolve(base)))
    throw Error("补丁目标未确认");
  const rows = hosts[0].report;
  if (!Array.isArray(rows) || !rows.length) throw Error("没有返回补丁结果");
  const failed =
    hosts[0].summary?.failed ||
    rows.filter(
      (r) => !["applied", "already", "na", "skipped", "disabled", "off", "missing_file"].includes(r.status),
    );
  if (failed.length || result.hookDenyRestoreFailed?.length)
    throw Error("补丁写入未完成 " + failed.map((r) => r.patch_id || r.status).join(", "));
  const none = rows.filter((r) => r.status === "missing_file").length;
  return { total: rows.length, ok: rows.length - none, none, pending: 0, failed: 0 };
}

async function applyPatches(ctx, core, mode) {
  if (mode !== "static") {
    const script = [
      'import path from "node:path";',
      runPatches.toString(),
      "const core=await import(process.env.DSH_PURGE_IOS_CORE);",
      "const result=await runPatches(core,process.env.DSH_PURGE_IOS_BASE);",
      'process.stdout.write("<<<IOSPATCH>>>"+JSON.stringify(result));',
    ].join("\n");
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      timeout: 180000,
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        DSH_HOME: ctx.home,
        DSH_PURGE_IOS_BASE: ctx.shadowAi,
        DSH_PURGE_IOS_CORE: pathToFileURL(path.join(ctx.pluginRoot, "lib/core.js")).href,
      },
    });
    if (!["EPERM", "EACCES", "ENOENT"].includes(r.error?.code)) {
      const marker = "<<<IOSPATCH>>>";
      const at = (r.stdout || "").lastIndexOf(marker);
      if (r.status !== 0 || at < 0)
        throw Error("补丁子进程失败 " + (r.error?.message || r.stderr || "exit " + r.status).slice(0, 350));
      return JSON.parse(r.stdout.slice(at + marker.length));
    }
  }
  return runPatches(core, ctx.shadowAi);
}

async function bytesIn(dir) {
  let total = 0;
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const child = path.join(dir, e.name);
    if (e.isDirectory()) total += await bytesIn(child);
    else total += (await fs.promises.stat(child)).size;
  }
  return total;
}

function problem(home, code, message) {
  try {
    const prev = detect.readJson(store.healthPath(home));
    const version = pluginVersion(PKG_ROOT);
    store.writeJson(store.healthPath(home), {
      code,
      version,
      at: Date.now(),
      failures: (prev?.version === version ? prev.failures || 0 : 0) + 1,
      message: String(message).slice(0, 400),
    });
  } catch {
    /* 磁盘写满时原错误仍需上报 */
  }
}
export async function sync(options = {}) {
  const { home = detect.dshHome(), log = NOOP, verbose = false, dryRun = false, force = false } = options;
  const ctx = resolveContext({ home, pluginRoot: options.pluginRoot || PKG_ROOT });
  const out = {
    ok: false,
    code: 2,
    lines: [],
    context: {
      home,
      pluginRoot: ctx.pluginRoot,
      profile: ctx.profile?.name || "",
      engine: ctx.engine || "",
      readOnly: ctx.readOnly,
      shadowAiBase: ctx.shadowAi,
    },
  };
  const say = (s) => {
    out.lines.push(s);
    log(s);
  };
  function fail(code, msg) {
    say(msg);
    return { ...out, code, error: msg };
  }
  if (!ctx.profile || !ctx.engine) return fail(2, "找不到 profile 或引擎");
  if (!ctx.readOnly && !force) return { ...out, code: 0, ok: true, skipped: true };
  let lock, transaction;
  try {
    tx.validateContext(ctx, store.readState(home));
    if (!dryRun) {
      lock = store.acquireLock(home);
      if (!lock.ok) return fail(3, lock.error || "已有副本维护任务");
      tx.recover(ctx);
    }
    const previous = store.readState(home);
    tx.validateContext(ctx, previous);
    const core = await loadCore(ctx.pluginRoot);
    const targets = options.targetsOverride || targetPackages(core, ctx.engine, home);
    const { packages, fingerprint } = detect.inventory(ctx.engine);
    if (!targets.length || !packages.length) return fail(2, "没有解析出补丁目标包");
    const plan = planClosure(targets);
    const version = pluginVersion(ctx.pluginRoot);
    const reuse =
      previous?.schema === 2 && previous.engineFingerprint === fingerprint && previous.version === version;
    const old = new Map((previous?.manifest || []).map((row) => [row.rel, row]));
    const manifest = [],
      copy = [];
    for (const { dir, rel, meta } of packages) {
      if (!meta) throw Error("引擎包元数据不完整 " + rel);
      const row = old.get(rel);
      const target =
        rel.startsWith("@earendil-works/") ||
        targets.some((t) => t === dir || t.startsWith(dir + path.sep));
      if (reuse && !target && row && validPackage(ctx.shadowNm, row)) manifest.push({ ...row });
      else copy.push({ dir, rel });
    }
    out.stats = { targets: targets.length, closure: plan.size, scope: packages.length, copy: copy.length };
    say("需复制 " + copy.length + "/" + packages.length + " 个包");
    if (dryRun) return { ...out, code: 0, ok: true, dryRun: true };
    if (fs.promises.statfs) {
      const stat = await fs.promises.statfs(ctx.shadowNm).catch(() => null);
      if (
        stat &&
        stat.bsize * stat.bavail < (previous?.bytes || 0) * (copy.length / packages.length) + 1024 * 1024
      )
        throw Error("可用空间不足，旧副本未变动");
    }
    transaction = tx.begin(ctx);
    const stage = {
      ...ctx,
      shadowNm: transaction.next,
      shadowAi: path.join(transaction.next, "@deepseek-ai"),
    };
    for (const { dir, rel } of copy) {
      const dest = tx.packagePath(stage.shadowNm, rel);
      await copyDir(dir, dest);
      manifest.push(manifestRow(dest, rel));
    }
    const placed = await placeClosure(stage, plan, manifest, { log: say, verbose });
    const gv = gateVersions(stage, targets, manifest);
    if (gv.bad.length)
      throw Object.assign(Error("依赖版本不一致 " + gv.bad.slice(0, 5).join(", ")), { exitCode: 4 });
    const gs = gateSmoke(stage, targets, { log: say });
    if (!gs.ok || gs.failed.length) throw Object.assign(Error("副本加载检查未通过"), { exitCode: 5 });
    const patches = await applyPatches(stage, core, gs.mode);
    for (const row of manifest) {
      const dir = tx.packagePath(stage.shadowNm, row.rel);
      if (has(dir)) {
        if (!validPackage(stage.shadowNm, row)) throw Error("副本验证失败 " + row.rel);
        row.bytes = await bytesIn(dir);
      } else if (!validPackage(ctx.shadowNm, row)) throw Error("复用包已变化 " + row.rel);
    }
    if (detect.engineFingerprint(ctx.engine) !== fingerprint) throw Error("同步期间引擎已变化");
    const state = {
      schema: 2,
      plugin: "dsh-purge-ios",
      version,
      generation: transaction.id,
      preparedAt: new Date().toISOString(),
      home,
      profile: ctx.profile.name,
      engine: ctx.engine,
      engineVersion: detect.engineVersionHint(ctx.engine),
      engineFingerprint: fingerprint,
      shadowAiBase: ctx.shadowAi,
      copied: packages.length,
      closure: plan.size,
      store: placed.store,
      bytes: manifest.reduce((n, row) => n + (row.bytes || 0), 0),
      manifest,
      gate: { deps: { checked: gv.checked, bad: 0 }, smoke: { mode: gs.mode, ok: gs.ok, failed: 0 } },
      degraded: gs.mode === "static",
      patches,
      phase: "restart-pending",
      complete: true,
    };
    tx.publish(ctx, transaction, previous, state);
    try {
      fs.rmSync(store.healthPath(home), { force: true });
    } catch {}
    say("副本已写入，等待重启。");
    return {
      ...out,
      ok: true,
      code: 0,
      state,
      stats: { ...out.stats, copied: copy.length, placed: placed.placedN, gate: gv, smoke: gs, patches },
    };
  } catch (e) {
    let message = e.message;
    if (transaction) {
      try {
        tx.recover(ctx);
      } catch (recovery) {
        message += "；恢复失败 " + recovery.message;
      }
    }
    const code = e.exitCode || 3;
    if (lock?.ok) problem(home, code, message);
    return fail(code, message);
  } finally {
    if (lock?.ok) store.releaseLock(home, lock);
  }
}

export function rollback({ home = detect.dshHome(), log = NOOP } = {}) {
  const ctx = resolveContext({ home });
  let lock, transaction;
  try {
    tx.validateContext(ctx, store.readState(home));
    lock = store.acquireLock(home);
    if (!lock.ok) throw Error(lock.error || "已有副本维护任务");
    tx.recover(ctx);
    const st = store.readState(home);
    if (!st) return { ok: true, removed: 0, stateFound: false };
    tx.validateContext(ctx, st);
    if (st.schema !== 2 || !Array.isArray(st.manifest) || !st.manifest.length)
      throw Error("旧副本没有归属清单，未删除任何包");
    transaction = tx.begin(ctx);
    tx.publish(ctx, transaction, st, null);
    store.writeJson(store.healthPath(home), { paused: true, at: Date.now() });
    log("已撤销本版本管理的副本，重启后生效。");
    return {
      ok: true,
      removed: st.manifest.length,
      restored: st.manifest.filter((row) => row.original).length,
      removedStore: st.store,
      stateFound: true,
    };
  } catch (e) {
    let error = e.message;
    if (transaction) {
      try {
        tx.recover(ctx);
      } catch (recovery) {
        error += "；恢复失败 " + recovery.message;
      }
    }
    log(error);
    return { ok: false, error };
  } finally {
    if (lock?.ok) store.releaseLock(home, lock);
  }
}

export function status({ home = detect.dshHome() } = {}) {
  const ctx = resolveContext({ home }),
    state = store.readState(home);
  const verdict = inspect(home, state, ctx);
  return {
    plugin: "dsh-purge-ios",
    version: pluginVersion(PKG_ROOT),
    home,
    pluginRoot: ctx.pluginRoot,
    profile: ctx.profile?.name || "",
    engine: ctx.engine || "",
    readOnly: ctx.readOnly,
    shadowAiBase: ctx.shadowAi,
    packages: verdict.packages,
    state,
    engineFingerprintNow: verdict.fingerprint,
    canShadow: Boolean(ctx.engine && ctx.readOnly && ctx.profile),
    hotpath: describeShadow(home, state, verdict),
    lastFailure: detect.readJson(store.healthPath(home)),
  };
}
export function check({ home = detect.dshHome(), log = NOOP, snapshot = status({ home }) } = {}) {
  const s = snapshot;
  const code = !s.engine || !s.profile ? 2 : !s.readOnly && !s.state ? 0 : s.hotpath.ready ? 0 : 1;
  const lines = [
    "引擎 " + (s.engine || "未找到"),
    "profile " + (s.profile || "未找到"),
    "副本 " + s.packages.inShadow + "/" + s.packages.total,
    code === 0
      ? s.hotpath.ready
        ? "副本就绪"
        : "引擎可写，无需副本"
      : "未就绪 " + s.hotpath.notReadyReason,
  ];
  lines.forEach((line) => log(line));
  return { code, ok: code === 0, lines };
}
export function lightStatus({ home = detect.dshHome() } = {}) {
  const s = status({ home }),
    st = s.state;
  const failed = s.lastFailure?.failures && s.lastFailure.at >= Date.parse(st?.preparedAt || "1970-01-01");
  const phase =
    !st && s.lastFailure?.paused
      ? "paused"
      : failed
        ? "failed"
        : s.hotpath.ready
          ? st.phase
          : st
            ? "stale"
            : "none";
  return {
    mode: st ? "shadow" : "direct",
    phase,
    ready: s.hotpath.ready,
    reason: s.hotpath.notReadyReason,
    base: st?.shadowAiBase || "",
    preparedAt: st?.preparedAt || "",
    copied: s.packages.inShadow,
    total: s.packages.total,
    patches: st?.patches || null,
    engineReadOnly: s.readOnly,
    bytes: st?.bytes || 0,
    degraded: !!st?.degraded,
    failures: failed ? s.lastFailure.failures : 0,
  };
}
