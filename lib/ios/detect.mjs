// 只读宿主的路径探测：引擎树、profile、可写性、指纹。
//
// iOS app 内的引擎依赖树 /opt/dsh/nodejs-project/node_modules 只读（写入 EPERM），
// 所以补丁只能打在 profile 里的可写副本上。本模块只做「看」，不改任何文件。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";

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
      .map((name) => ({
        name,
        root: path.join(dir, name),
        nodeModules: path.join(dir, name, "node_modules"),
      }))
      .filter((p) => isDir(p.nodeModules));
  } catch {
    return [];
  }
}

/** 插件自己装在哪个 profile：由插件目录反推，反推不出来再回退扫描。 */
export function profileOfPlugin(pluginRoot, home = dshHome()) {
  // pnpm 的真实目录可能嵌套在虚拟存储中，必须从 profile 的公开入口定位。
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
  // 无法反查公开入口时只接受显式选择或唯一的 profile。
  const all = listProfiles(home);
  const explicit = process.env.DSH_PROFILE;
  if (explicit) return all.find((p) => p.name === explicit) || null;
  return all.length === 1 ? all[0] : null;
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
  const probe = path.join(dir, ".dsh-purge-ios." + randomUUID() + ".probe");
  try {
    fs.writeFileSync(probe, "ok", { flag: "wx" });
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
    for (const name of names.sort()) {
      if (name.startsWith(".") || name === "node_modules") continue;
      const p = path.join(dir, name);
      if (isDir(p)) out.push(p);
    }
  }
  return out;
}

// 缓存包元数据，不缓存“就绪”。身份或时间戳变化立即重读，删除也立即可见。
const metadata = new Map();
export function packageMeta(dir) {
  const file = path.join(dir, "package.json");
  let info;
  try {
    info = fs.statSync(file);
  } catch {
    metadata.delete(file);
    return null;
  }
  const key = [info.dev, info.ino, info.size, info.ctimeMs, info.mtimeMs].join("/");
  const old = metadata.get(file);
  if (old?.key === key) return old.value;
  const j = readJson(file);
  if (!j || typeof j.name !== "string" || typeof j.version !== "string") return null;
  const value = Object.freeze({ name: j.name, version: j.version });
  if (metadata.size >= 4096) metadata.clear();
  metadata.set(file, { key, value });
  return value;
}

/** 引擎指纹：scope 下所有包 name@version 的 sha256。用来判断「app/引擎升级后副本是否过期」。 */
export const relativePackage = (root, file) => path.relative(root, file).split(path.sep).join("/");
export function inventory(engine) {
  const roots = engine ? scopePackages(engine) : [];
  const rows = [];
  const packages = roots.map((dir) => {
    const meta = packageMeta(dir),
      rel = relativePackage(engine, dir);
    if (meta) rows.push(rel.split("/")[0] + "/" + meta.name + "@" + meta.version);
    return { dir, rel, meta };
  });
  const fingerprint = engine ? createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16) : "";
  return { packages, fingerprint };
}
export function engineFingerprint(engine) {
  return inventory(engine).fingerprint;
}

export function engineVersionHint(engine) {
  for (const pkg of ["@deepseek-ai/cordis", "@deepseek-ai/dsh-system-prompt"]) {
    const meta = packageMeta(path.join(engine, pkg));
    if (meta) return meta.version;
  }
  return "";
}
