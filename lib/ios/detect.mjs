// 只读宿主的路径探测：引擎树、profile、可写性、指纹。
//
// iOS app 内的引擎依赖树 /opt/dsh/nodejs-project/node_modules 只读（写入 EPERM），
// 所以补丁只能打在 profile 里的可写副本上。本模块只做「看」，不改任何文件。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

export const SCOPES = ["@deepseek-ai", "@earendil-works"];

export function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
}

export function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function listProfiles(home = dshHome()) {
  const dir = path.join(home, "profiles");
  if (!isDir(dir)) return [];
  try {
    return fs
      .readdirSync(dir)
      .map((name) => ({ name, root: path.join(dir, name), nodeModules: path.join(dir, name, "node_modules") }))
      .filter((p) => isDir(p.nodeModules));
  } catch {
    return [];
  }
}

/** 插件自己装在哪个 profile：由插件目录反推，反推不出来再回退扫描。 */
export function profileOfPlugin(pluginRoot, home = dshHome()) {
  const parent = path.dirname(pluginRoot);
  if (path.basename(parent) === "node_modules") {
    const profile = { name: path.basename(path.dirname(parent)), root: path.dirname(parent), nodeModules: parent };
    if (isDir(profile.nodeModules)) return profile;
  }
  let real = pluginRoot;
  try {
    real = fs.realpathSync(pluginRoot);
  } catch {}
  for (const p of listProfiles(home)) {
    const cand = path.join(p.nodeModules, "dsh-purge-ios");
    try {
      if (fs.realpathSync(cand) === real) return p;
    } catch {}
  }
  // 最后兜底：优先 web profile
  const all = listProfiles(home).sort((a, b) => (a.name === "web" ? -1 : b.name === "web" ? 1 : 0));
  return all[0] || null;
}

/** 引擎依赖树：显式 DSH_ENGINE 优先，其次 /opt/dsh，再扫常见安装根。 */
export function findEngine() {
  const cands = [];
  if (process.env.DSH_ENGINE) cands.push(process.env.DSH_ENGINE);
  cands.push("/opt/dsh/nodejs-project/node_modules");
  for (const base of ["/opt", "/usr/local/lib", "/usr/lib"]) {
    if (!isDir(base)) continue;
    let names = [];
    try {
      names = fs.readdirSync(base);
    } catch {}
    for (const d of names) cands.push(path.join(base, d, "nodejs-project", "node_modules"));
  }
  return cands.find((p) => isDir(path.join(p, "@deepseek-ai"))) || null;
}

/** 真写一次探针，比 stat 的权限位可靠：iOS 上目录常显示 40755 却写不进。 */
export function isWritableDir(dir) {
  const probe = path.join(dir, `.dsh-purge-ios.${process.pid}.probe`);
  try {
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

export function isReadOnlyEngine(engine) {
  if (!engine) return false;
  return !isWritableDir(path.join(engine, "@deepseek-ai"));
}

export function scopePackages(engine) {
  const out = [];
  for (const scope of SCOPES) {
    const dir = path.join(engine, scope);
    if (!isDir(dir)) continue;
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {}
    for (const name of names) {
      const p = path.join(dir, name);
      if (isDir(p)) out.push(p);
    }
  }
  return out;
}

export function packageMeta(dir) {
  const j = readJson(path.join(dir, "package.json"));
  if (!j || typeof j.name !== "string" || typeof j.version !== "string") return null;
  return { name: j.name, version: j.version };
}

/** 引擎指纹：scope 下所有包 name@version 的 sha256。用来判断「app/引擎升级后副本是否过期」。 */
export function engineFingerprint(engine) {
  if (!engine) return "";
  const rows = [];
  for (const scope of SCOPES) {
    const dir = path.join(engine, scope);
    if (!isDir(dir)) continue;
    let names = [];
    try {
      names = fs.readdirSync(dir).sort();
    } catch {}
    for (const name of names) {
      const meta = packageMeta(path.join(dir, name));
      if (meta) rows.push(`${scope}/${meta.name}@${meta.version}`);
    }
  }
  return createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16);
}

export function engineVersionHint(engine) {
  for (const pkg of ["@deepseek-ai/cordis", "@deepseek-ai/dsh-system-prompt"]) {
    const meta = packageMeta(path.join(engine, pkg));
    if (meta) return meta.version;
  }
  return "";
}
