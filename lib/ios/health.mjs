import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as detect from "./detect.mjs";
import * as store from "./state.mjs";
import { packagePath, validateContext } from "./transaction.mjs";

export const pluginRoot = fileURLToPath(new URL("../../", import.meta.url)).replace(/[\\/]$/, "");
export const installedVersion = detect.readJson(path.join(pluginRoot, "package.json"))?.version || "";

export function validPackage(root, row) {
  try {
    const dir = packagePath(root, row.rel);
    const meta = detect.packageMeta(dir);
    if (!meta || meta.name !== row.name || meta.version !== row.version) return false;
    if (row.entry && !detect.isFile(path.join(dir, row.entry))) return false;
    return true;
  } catch {
    return false;
  }
}

// 每次判断只读取一遍引擎清单，命令行、启动检查与面板共用同一结果。
export function inspect(home, state = store.readState(home), ctx = null) {
  const engine = ctx ? ctx.engine : detect.findEngine();
  const profile = ctx ? ctx.profile : detect.profileOfPlugin(pluginRoot, home);
  const nm = profile?.nodeModules;
  const { packages, fingerprint } = detect.inventory(engine);
  const rows = Array.isArray(state?.manifest) ? state.manifest : [];
  const byRel = new Map(rows.map((row) => [row?.rel, row]));
  const missing = [];
  for (const { rel, meta } of packages) {
    const item = byRel.get(rel);
    if (
      !nm ||
      !meta ||
      !item ||
      meta.name !== item.name ||
      meta.version !== item.version ||
      !validPackage(nm, item)
    )
      missing.push(rel);
  }
  const deps = rows.filter((x) => x?.rel?.startsWith("@deepseek-ai/node_modules/"));
  const brokenDeps = deps.filter((x) => !nm || !validPackage(nm, x)).length;
  const out = {
    ready: false,
    base: state?.shadowAiBase || "",
    fingerprint,
    packages: {
      total: packages.length,
      inShadow: packages.length - missing.length,
      missing: missing.length,
      brokenDeps,
    },
  };
  const fail = (reason) => ({ ...out, reason });
  if (fs.existsSync(store.journalPath(home))) return fail("interrupted");
  if (!state || state.complete !== true) return fail("no-state");
  if (!engine || !profile) return fail("missing-context");
  try {
    validateContext({ home, profile, shadowNm: nm, shadowAi: path.join(nm, "@deepseek-ai") }, state);
  } catch {
    return fail("wrong-profile");
  }
  if (state.version !== installedVersion || state.schema !== 2) return fail("plugin-updated");
  if (!state.engineFingerprint || state.engine !== engine || state.engineFingerprint !== fingerprint)
    return fail("stale-fingerprint");
  if (!detect.isDir(out.base)) return fail("missing-dir");
  const marker = detect.readJson(path.join(out.base, store.READY_SENTINEL));
  if (
    !marker ||
    !state.generation ||
    marker.generation !== state.generation ||
    marker.fingerprint !== fingerprint ||
    marker.copied !== packages.length
  )
    return fail("no-sentinel");
  if (
    !packages.length ||
    missing.length ||
    brokenDeps ||
    byRel.size !== rows.length ||
    rows.length !== packages.length + deps.length
  )
    return fail("incomplete");
  if (!state.patches?.total || state.patches.failed) return fail("patch-failed");
  return { ...out, ready: true, reason: "ok" };
}
