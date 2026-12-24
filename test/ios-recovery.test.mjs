import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { sync, rollback, check, lightStatus } from "../lib/ios/shadow.mjs";
import { readState, acquireLock, releaseLock, stateDir, READY_SENTINEL } from "../lib/ios/state.mjs";
import { describeShadow, preferShadowBase } from "../lib/ios/hotpath.mjs";
import { ensure } from "../lib/ios/lifecycle.mjs";
import { bootstrapInstall } from "../scripts/bootstrap-install.mjs";
import { listForkReleases, versionIsNewer } from "../lib/update.js";

const version = JSON.parse(fs.readFileSync("package.json")).version;
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value);
}
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ios staging #"));
  const home = path.join(root, "home");
  const nm = path.join(home, "profiles/web/node_modules");
  const engine = path.join(root, "engine/node_modules");
  const pluginRoot = path.join(nm, "dsh-purge-ios");
  const scope = path.join(nm, "@deepseek-ai");
  const old = process.env.DSH_ENGINE;
  process.env.DSH_ENGINE = engine;
  t.after(() => {
    if (old === undefined) delete process.env.DSH_ENGINE;
    else process.env.DSH_ENGINE = old;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const realWrite = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", function (p, ...args) {
    if (String(p).endsWith(".probe")) throw Object.assign(Error("read only"), { code: "EPERM" });
    return realWrite(p, ...args);
  });
  const pkg = (base, name) => {
    const dir = path.join(base, "@deepseek-ai", name);
    write(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "@deepseek-ai/" + name, version: "1.0.0", type: "module" }),
    );
    write(path.join(dir, "lib/index.js"), "export default 1;");
    return dir;
  };
  const target = pkg(engine, "target");
  pkg(engine, "other");
  write(path.join(nm, "../package.json"), "{}");
  write(path.join(pluginRoot, "package.json"), JSON.stringify({ type: "module", version }));
  write(
    path.join(pluginRoot, "lib/core.js"),
    [
      'import fs from "node:fs";',
      "export const ALL_PATCHES = [];",
      'export const targetFiles = (base) => ({t:base+"/target/lib/index.js"});',
      "export function applyPatchesAllHosts(_,opts) {",
      'const mode=fs.readFileSync(new URL("../mode",import.meta.url),"utf8");',
      'if (mode==="throw") throw Error("simulated write failure");',
      'if (mode==="empty") return {hosts:[]};',
      'if (mode==="write") fs.writeFileSync(opts.resolvedAiBase+"/target/lib/index.js","export default 2;");',
      'return {hosts:[{report:[{status:mode==="fail"?"failed":"applied"}]}]}; }',
    ].join("\n"),
  );
  const mode = (s) => write(path.join(pluginRoot, "mode"), s);
  mode("ok");
  return {
    home,
    engine,
    pluginRoot,
    target,
    nm,
    scope,
    pkg,
    mode,
    opts: { home, pluginRoot, targetsOverride: [target] },
  };
}
test("failed/empty reports and exceptions cannot publish a ready mirror", async (t) => {
  const f = fixture(t);
  for (const kind of ["throw", "empty", "fail"]) {
    f.mode(kind);
    const r = await sync(f.opts);
    assert.equal(r.code, 3, JSON.stringify(r.lines));
    assert.equal(readState(f.home), null);
    assert.equal(fs.existsSync(path.join(f.scope, READY_SENTINEL)), false);
    assert.equal(fs.existsSync(path.join(f.scope, "target")), false);
  }
});
test("failed rebuild preserves the old tree and never writes through to the engine", async (t) => {
  const f = fixture(t);
  f.mode("write");
  const r = await sync(f.opts);
  assert.equal(r.code, 0, JSON.stringify(r.lines));
  const old = readState(f.home);
  const file = path.join(f.scope, "target/lib/index.js");
  assert.equal(fs.readFileSync(file, "utf8"), "export default 2;");
  assert.equal(fs.readFileSync(path.join(f.target, "lib/index.js"), "utf8"), "export default 1;");
  f.mode("throw");
  f.pkg(f.engine, "added");
  assert.equal((await sync(f.opts)).ok, false);
  assert.deepEqual(readState(f.home), old);
  assert.equal(fs.readFileSync(file, "utf8"), "export default 2;");
  assert.equal(fs.existsSync(path.join(f.scope, "added")), false);
});
test("rollback restores preexisting data, removes retired owned packages and the sentinel", async (t) => {
  const f = fixture(t);
  const existing = f.pkg(f.nm, "other");
  write(path.join(existing, "personal.txt"), "preserve");
  write(path.join(f.scope, "node_modules/unrelated/ok"), "keep");
  const r = await sync(f.opts);
  assert.equal(r.code, 0, JSON.stringify(r.lines));
  fs.rmSync(f.target, { recursive: true });
  const rb = rollback({ home: f.home });
  assert.equal(rb.ok, true);
  assert.equal((await ensure({ home: f.home })).reason, "rolled-back");
  assert.equal(fs.readFileSync(path.join(existing, "personal.txt"), "utf8"), "preserve");
  assert.ok(fs.existsSync(path.join(f.scope, "node_modules/unrelated/ok")));
  assert.ok(!fs.existsSync(path.join(f.scope, "target")));
  assert.ok(!fs.existsSync(path.join(f.scope, READY_SENTINEL)));
  assert.equal(readState(f.home), null);
});
test("readiness agrees across CLI, status and hot path when a package disappears", async (t) => {
  const f = fixture(t);
  const r = await sync(f.opts);
  assert.equal(r.code, 0, JSON.stringify(r.lines));
  assert.equal(preferShadowBase(f.home), f.scope);
  fs.rmSync(path.join(f.scope, "other"), { recursive: true });
  assert.equal(check({ home: f.home }).code, 1);
  assert.equal(describeShadow(f.home).ready, false);
  assert.equal(preferShadowBase(f.home), null);
  assert.notEqual(lightStatus({ home: f.home }).phase, "active");
  const hook = path.join(f.home, "readonly.cjs");
  write(
    hook,
    'const fs=require("fs"), w=fs.writeFileSync; fs.writeFileSync=(p,...args)=>{if(String(p).endsWith(".probe"))throw Error("ro");return w(p,...args)};',
  );
  for (const args of [[], ["--json"]]) {
    const proc = spawnSync(process.execPath, ["-r", hook, "bin/dsh-purge-ios.mjs", "check", ...args], {
      env: { ...process.env, DSH_HOME: f.home },
      encoding: "utf8",
    });
    assert.equal(proc.status, 1, proc.stderr + proc.stdout);
  }
  assert.equal((await sync(f.opts)).code, 0);
  assert.equal(check({ home: f.home }).code, 0);
});
test("version drift and broken metadata require repair even when the engine is unchanged", async (t) => {
  const f = fixture(t);
  const r = await sync(f.opts);
  assert.equal(r.code, 0, JSON.stringify(r.lines));
  fs.unlinkSync(path.join(f.scope, "other/package.json"));
  assert.equal(check({ home: f.home }).code, 1);
  assert.equal((await sync(f.opts)).code, 0);
  const file = path.join(stateDir(f.home), "state.json");
  write(file, JSON.stringify({ ...readState(f.home), version: "1.8.6-ios.1" }));
  assert.equal(describeShadow(f.home).ready, false);
  assert.equal((await ensure({ home: f.home, autoPrepare: false })).action, "report-only");
});
test("lock excludes same-process writers and rollback", (t) => {
  const f = fixture(t);
  const lock = acquireLock(f.home);
  assert.ok(lock.ok);
  try {
    assert.equal(acquireLock(f.home).ok, false);
    assert.equal(rollback({ home: f.home }).ok, false);
  } finally {
    releaseLock(f.home, lock);
  }
});
test("bootstrap and updater accept numeric iOS revisions without accepting arbitrary suffixes", async (t) => {
  const f = fixture(t);
  const archiveFile = path.join(f.home, "dsh-purge-ios-" + version + ".tgz");
  write(archiveFile, "fixture");
  const sha256 = createHash("sha256").update("fixture").digest("hex");
  const opts = {
    home: f.home,
    profile: "web",
    cli: "fake",
    archiveFile,
    sha256,
    dryRun: true,
    log: () => {},
  };
  assert.equal((await bootstrapInstall(opts)).version, version);
  await assert.rejects(bootstrapInstall({ ...opts, version: "1.8.9-ios.bad" }), /Invalid release/);
  const rows = ["1.8.9-ios.2", "1.8.9-ios.10", "1.8.9-ios.bad"].map((version) => ({
    version,
    ref: "v" + version,
  }));
  const list = await listForkReleases({ fresh: true, services: { releases: async () => rows } });
  assert.deepEqual(
    list.rows.map((x) => x.version),
    ["1.8.9-ios.10", "1.8.9-ios.2"],
  );
  assert.ok(versionIsNewer("1.8.9-ios.10", "1.8.9-ios.2"));
});

test("interrupted switch is reversed on the next maintenance call", async (t) => {
  const f = fixture(t);
  assert.equal((await sync(f.opts)).code, 0);
  const before = readState(f.home);
  const live = path.join(f.scope, "target");
  const index = path.join(live, "lib/index.js");
  const rename = fs.renameSync;
  let interrupted = false;
  const trap = t.mock.method(fs, "renameSync", (a, b) => {
    if (b === path.join(stateDir(f.home), "state.json")) interrupted = true;
    if (interrupted) throw Error("simulated interruption");
    return rename(a, b);
  });
  f.mode("write");
  assert.equal((await sync(f.opts)).ok, false);
  trap.mock.restore();
  assert.ok(interrupted);
  assert.equal(describeShadow(f.home).notReadyReason, "interrupted");
  f.mode("throw");
  assert.equal((await sync(f.opts)).ok, false);
  assert.deepEqual(readState(f.home), before);
  assert.equal(fs.readFileSync(index, "utf8"), "export default 1;");
  assert.equal(describeShadow(f.home).ready, true);
});
test("a missing sentinel, mismatched generation and wrong profile fail closed", async (t) => {
  const f = fixture(t);
  assert.equal((await sync(f.opts)).code, 0);
  const sentinel = path.join(f.scope, READY_SENTINEL);
  fs.unlinkSync(sentinel);
  assert.equal(check({ home: f.home }).code, 1);
  write(sentinel, JSON.stringify({ generation: "wrong" }));
  assert.equal(check({ home: f.home }).code, 1);
  const old = readState(f.home);
  write(path.join(stateDir(f.home), "state.json"), JSON.stringify({ ...old, profile: "elsewhere" }));
  assert.equal(rollback({ home: f.home }).ok, false);
  assert.ok(fs.existsSync(path.join(f.scope, "target")));
});
test("target and dependency failures do not destroy an existing mirror", async (t) => {
  const f = fixture(t);
  const ok = await sync(f.opts);
  assert.equal(ok.code, 0);
  fs.unlinkSync(path.join(f.target, "lib/index.js"));
  const result = await sync(f.opts);
  assert.equal(result.code, 5);
  assert.equal(readState(f.home).generation, ok.state.generation);
  assert.ok(fs.existsSync(path.join(f.scope, "target/lib/index.js")));
});
test("manual rebuild reuses healthy non-targets and removes only retired managed packages", async (t) => {
  const f = fixture(t);
  assert.equal((await sync(f.opts)).code, 0);
  const repeat = await sync(f.opts);
  assert.equal(repeat.stats.copied, 1);
  assert.equal(repeat.state.copied, 2);
  fs.rmSync(path.join(f.engine, "@deepseek-ai/other"), { recursive: true });
  assert.equal((await sync(f.opts)).code, 0);
  assert.ok(!fs.existsSync(path.join(f.scope, "other")));
  assert.equal(check({ home: f.home }).code, 0);
});
test("single-file legacy checksums are tried only on 404 and are verified", async (t) => {
  const f = fixture(t);
  const filename = "dsh-purge-ios-" + version + ".tgz";
  const bytes = Buffer.from("fixture");
  const digest = createHash("sha256").update(bytes).digest("hex");
  const calls = [];
  let bad = false;
  const request = async (url) => {
    calls.push(url);
    if (url.endsWith("SHA256SUMS.txt")) return new Response("", { status: 404 });
    if (url.endsWith(".sha256"))
      return new Response((bad ? "0".repeat(64) : digest) + "  " + filename + "\n");
    return new Response(bytes);
  };
  const opts = { home: f.home, profile: "web", cli: "fake", version, request, dryRun: true, log: () => {} };
  assert.equal((await bootstrapInstall(opts)).version, version);
  assert.equal(calls.length, 3);
  bad = true;
  await assert.rejects(bootstrapInstall(opts), /SHA256 verification failed/);
});
test("old state with no ownership manifest cannot delete previously installed packages", (t) => {
  const f = fixture(t);
  f.pkg(f.nm, "target");
  write(
    path.join(stateDir(f.home), "state.json"),
    JSON.stringify({ schema: 1, profile: "web", shadowAiBase: f.scope, complete: true }),
  );
  assert.equal(rollback({ home: f.home }).ok, false);
  assert.ok(fs.existsSync(path.join(f.scope, "target")));
});

function dependency(nm, name, version) {
  const root = path.join(nm, name);
  write(path.join(root, "package.json"), JSON.stringify({ name, version, main: "index.js" }));
  write(path.join(root, "index.js"), "module.exports = " + JSON.stringify(version));
  return root;
}

for (const privateFirst of [true, false]) {
  test("private and shared versions survive sync, private first = " + privateFirst, async (t) => {
    const f = fixture(t);
    const other = path.join(f.engine, "@deepseek-ai/other");
    dependency(f.engine, "zod", "4.6.7");
    dependency(path.join(f.target, "node_modules"), "zod", "4.6.6");
    const original = dependency(path.join(f.scope, "node_modules"), "zod", "3.0.0");
    for (const dir of [f.target, other]) write(path.join(dir, "lib/index.js"), 'import "zod";');
    const opts = { ...f.opts, targetsOverride: privateFirst ? [f.target, other] : [other, f.target] };
    const result = await sync(opts);
    assert.equal(result.code, 0, result.lines.join("\n"));
    assert.equal(result.state.gate.deps.checked, 2);
    for (const [name, expected] of [["target", "4.6.6"], ["other", "4.6.7"]]) {
      const req = createRequire(path.join(f.scope, name, "lib/index.js"));
      assert.equal(req("zod"), expected);
    }
    assert.equal(result.state.manifest.some((row) => row.rel.includes("/.v-")), false);
    assert.equal(check({ home: f.home }).code, 0);
    assert.equal(rollback({ home: f.home }).ok, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(original, "package.json"))).version, "3.0.0");
  });
}

test("read-only source files stay intact and their staged copies allow writes", {
  skip: process.platform === "win32",
}, async (t) => {
  const f = fixture(t);
  const lib = path.join(f.target, "lib");
  const src = path.join(lib, "index.js");
  fs.chmodSync(src, 0o444);
  fs.chmodSync(lib, 0o555);
  try {
    f.mode("write");
    const result = await sync(f.opts);
    assert.equal(result.code, 0, result.lines.join("\n"));
    assert.equal(fs.readFileSync(src, "utf8"), "export default 1;");
    assert.equal(fs.statSync(src).mode & 0o777, 0o444);
    assert.equal(fs.statSync(lib).mode & 0o777, 0o555);
    const dest = path.join(f.scope, "target/lib/index.js");
    assert.equal(fs.readFileSync(dest, "utf8"), "export default 2;");
    assert.ok(fs.statSync(dest).mode & 0o200);
    assert.equal(rollback({ home: f.home }).ok, true);
  } finally {
    fs.chmodSync(lib, 0o755);
  }
});

test("legacy failed sync cleans read-only stage directories without following symlinks", {
  skip: process.platform === "win32",
}, async (t) => {
  const f = fixture(t);
  const id = "01900000-0000-4000-8000-000000000001";
  const journal = path.join(stateDir(f.home), "transaction.json");
  const stage = path.join(f.nm, ".dsh-purge-ios-" + id);
  const old = path.join(stage, "node_modules/@deepseek-ai/target/lib");
  write(journal, JSON.stringify({ id, profile: "web", phase: "building", ops: [] }));
  write(path.join(old, "file"), "old");
  fs.symlinkSync(f.target, path.join(old, "link"), "dir");
  fs.chmodSync(f.target, 0o555);
  fs.chmodSync(old, 0o555);
  try {
    const result = await sync(f.opts);
    assert.equal(result.code, 0, result.lines.join("\n"));
    assert.equal(fs.existsSync(stage), false);
    assert.equal(fs.existsSync(journal), false);
    assert.equal(fs.statSync(f.target).mode & 0o777, 0o555);
    assert.ok(fs.existsSync(path.join(f.target, "lib/index.js")));
  } finally {
    fs.chmodSync(f.target, 0o755);
    if (fs.existsSync(old)) fs.chmodSync(old, 0o755);
  }
});

test("check detects private dependency damage and engine-only upgrades", async (t) => {
  const f = fixture(t);
  const other = path.join(f.engine, "@deepseek-ai/other");
  const name = "@demo/shared";
  dependency(f.engine, name, "2.0.0");
  dependency(path.join(f.target, "node_modules"), name, "1.0.0");
  for (const dir of [other, f.target]) write(path.join(dir, "lib/index.js"), 'import "@demo/shared";');
  const opts = { ...f.opts, targetsOverride: [f.target, other] };
  assert.equal((await sync(opts)).code, 0);
  assert.equal(check({ home: f.home }).code, 0);
  fs.unlinkSync(path.join(f.scope, "target/node_modules/@demo/shared/package.json"));
  assert.equal(check({ home: f.home }).code, 1);
  assert.equal((await sync(opts)).code, 0);
  assert.equal(check({ home: f.home }).code, 0);
  dependency(f.engine, name, "2.0.1");
  assert.equal(check({ home: f.home }).code, 1);
  assert.equal((await sync(opts)).code, 0);
  assert.equal(check({ home: f.home }).code, 0);
});

test("upgrading resets old failure counts without lifting a manual rollback pause", async (t) => {
  const f = fixture(t);
  const health = path.join(stateDir(f.home), "health.json");
  write(health, JSON.stringify({ code: 4, at: Date.now(), failures: 3 }));
  f.mode("throw");
  assert.equal((await sync(f.opts)).ok, false);
  const failure = JSON.parse(fs.readFileSync(health));
  assert.equal(failure.failures, 1);
  assert.equal(failure.version, version);
  write(health, JSON.stringify({ ...failure, failures: 3 }));
  assert.equal((await ensure({ home: f.home })).reason, "retry-limit");
  write(health, JSON.stringify({ ...failure, failures: 3, version: "old" }));
  assert.notEqual((await ensure({ home: f.home })).reason, "retry-limit");
  write(health, JSON.stringify({ paused: true, at: Date.now() }));
  assert.equal((await ensure({ home: f.home })).reason, "rolled-back");
});
