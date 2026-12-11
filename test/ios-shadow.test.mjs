// 副本层的端到端测试：假引擎（只读）+ 假 profile + 本插件本体。
//
// 只验证文件机制与状态机，不验证上游补丁内容：
//   - 整 scope 是否铺平、依赖闭包是否落到 store
//   - 只读探测、state.complete、热路径命中
//   - check 退出码、rollback 是否干净、引擎原件是否零改动

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as shadow from "../lib/ios/shadow.mjs";
import * as detect from "../lib/ios/detect.mjs";
import { preferShadowBase, resetShadowCache } from "../lib/ios/hotpath.mjs";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function pkg(dir, name, extra = {}) {
  write(path.join(dir, "package.json"), JSON.stringify({ name, version: "0.0.1", main: "lib/index.js", ...extra }, null, 2));
  write(path.join(dir, "lib", "index.js"), extra.__index || "export default 1;\n");
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-ios-"));
  const home = path.join(root, "home");
  const engine = path.join(root, "engine");
  const ai = path.join(engine, "@deepseek-ai");

  // isAiBase 要求 dsh-agent-instructions/lib 存在
  pkg(path.join(ai, "dsh-agent-instructions"), "@deepseek-ai/dsh-agent-instructions");
  pkg(path.join(ai, "pkg-a"), "@deepseek-ai/pkg-a", { __index: 'import "pkg-b";\nexport default "a";\n' });
  // 依赖闭包：pkg-b 不在 scope 里，靠引擎 node_modules 解析
  pkg(path.join(engine, "node_modules", "pkg-b"), "pkg-b");
  pkg(path.join(engine, "@earendil-works", "pkg-c"), "@earendil-works/pkg-c");

  const nm = path.join(home, "profiles", "web", "node_modules");
  fs.mkdirSync(nm, { recursive: true });
  fs.symlinkSync(PKG_ROOT, path.join(nm, "dsh-purge-ios"), "dir");

  // 引擎发现走环境变量：/opt/dsh 在 CI 上不存在
  process.env.DSH_ENGINE = engine;
  return { root, home, engine, ai, nm };
}

function treeHash(dir) {
  const rows = [];
  const walk = (cur) => {
    for (const e of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(cur, e.name);
      if (e.isDirectory()) walk(p);
      else rows.push(`${path.relative(dir, p)}:${fs.statSync(p).size}`);
    }
  };
  walk(dir);
  return rows.join("|");
}

test("只读宿主：铺副本 → 热路径命中 → check → rollback", async () => {
  const f = fixture();
  const before = treeHash(f.ai);
  fs.chmodSync(f.ai, 0o555);
  try {
    resetShadowCache();
    assert.equal(detect.isReadOnlyEngine(f.engine), true, "探针应判定引擎只读");

    const st0 = shadow.status({ home: f.home });
    assert.equal(st0.canShadow, true);
    assert.equal(st0.state, null);

    const res = await shadow.sync({
      home: f.home,
      targetsOverride: [path.join(f.ai, "pkg-a")],
    });
    assert.equal(res.code, 0, res.lines.join("\n"));
    assert.equal(res.state.complete, true);

    const shadowAi = path.join(f.nm, "@deepseek-ai");
    assert.ok(fs.existsSync(path.join(shadowAi, "pkg-a", "lib", "index.js")), "整 scope 应铺平");
    assert.ok(fs.existsSync(path.join(shadowAi, "dsh-agent-instructions", "lib", "index.js")));
    assert.ok(fs.existsSync(path.join(f.nm, "@earendil-works", "pkg-c", "package.json")), "第二个 scope 也要铺");
    assert.ok(fs.existsSync(path.join(shadowAi, "node_modules", "pkg-b", "package.json")), "依赖闭包应落到 store");
    assert.ok(fs.existsSync(path.join(f.nm, "@deepseek-ai", "dsh-agent-instructions", "lib", "index.js")));

    resetShadowCache();
    assert.equal(preferShadowBase(f.home), shadowAi, "热路径应指向副本");

    const ck = shadow.check({ home: f.home });
    assert.equal(ck.code, 0, ck.lines.join("\n"));

    const rb = shadow.rollback({ home: f.home });
    assert.ok(rb.removed >= 2);
    assert.equal(fs.existsSync(path.join(shadowAi, "pkg-a")), false);
    assert.equal(fs.existsSync(path.join(shadowAi, "node_modules")), false);
    resetShadowCache();
    assert.equal(preferShadowBase(f.home), null, "回滚后热路径必须失效");
    assert.equal(treeHash(f.ai), before, "引擎原件必须零改动");
  } finally {
    fs.chmodSync(f.ai, 0o755);
    delete process.env.DSH_ENGINE;
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test("state 不完整时热路径不启用", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-ios-hot-"));
  try {
    const home = path.join(root, "home");
    const shadowAi = path.join(home, "profiles", "web", "node_modules", "@deepseek-ai");
    fs.mkdirSync(path.join(shadowAi, "pkg-a"), { recursive: true });
    fs.mkdirSync(path.join(home, "dsh-purge-ios"), { recursive: true });
    fs.writeFileSync(
      path.join(home, "dsh-purge-ios", "state.json"),
      JSON.stringify({ complete: false, shadowAiBase: shadowAi }),
    );
    resetShadowCache();
    assert.equal(preferShadowBase(home), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("引擎可写时 sync 直接跳过", async () => {
  const f = fixture();
  try {
    const res = await shadow.sync({ home: f.home, targetsOverride: [path.join(f.ai, "pkg-a")] });
    assert.equal(res.code, 0);
    assert.equal(res.skipped, true);
    assert.equal(fs.existsSync(path.join(f.nm, "@deepseek-ai", "pkg-a")), false);
  } finally {
    delete process.env.DSH_ENGINE;
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test("lightStatus：铺完是 restart-pending，下次启动翻 active", async () => {
  const f = fixture();
  fs.chmodSync(f.ai, 0o555);
  try {
    resetShadowCache();
    const res = await shadow.sync({ home: f.home, targetsOverride: [path.join(f.ai, "pkg-a")] });
    assert.equal(res.code, 0, res.lines.join("\n"));

    const light = shadow.lightStatus({ home: f.home });
    assert.equal(light.mode, "shadow");
    assert.equal(light.phase, "restart-pending", "刚铺完还没重启，应提示待重启");
    assert.equal(light.copied, light.total);
    assert.ok(light.total >= 2);

    const { ensure } = await import("../lib/ios/lifecycle.mjs");
    const r = await ensure({ home: f.home });
    assert.equal(r.action, "none");
    assert.equal(shadow.lightStatus({ home: f.home }).phase, "active");
  } finally {
    fs.chmodSync(f.ai, 0o755);
    delete process.env.DSH_ENGINE;
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
