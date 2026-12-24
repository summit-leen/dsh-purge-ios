// 只移动单个包。先写意图，再 rename，最后替换 state.json 作为提交点。
// 中断时根据源、目标是否存在逆序撤回；恢复本身被中断也可重入。
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import * as store from "./state.mjs";
import { SCOPES } from "./detect.mjs";

function stat(p) {
  try {
    return fs.lstatSync(p);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
function checkDir(dir) {
  const s = stat(dir);
  if (s && (!s.isDirectory() || s.isSymbolicLink())) throw Error("目录不安全 " + dir);
}
function below(root, rel) {
  const parts = rel.split("/");
  if (parts.some((s) => !s || s === "." || s === ".." || /[\\:\0]/.test(s))) throw Error("清单路径不合法");
  checkDir(root);
  let dest = root;
  for (const part of parts) {
    dest = path.join(dest, part);
    checkDir(dest);
  }
  return dest;
}
export function packagePath(root, rel) {
  const [scope, pkg, ...rest] = rel.split("/");
  if (!SCOPES.includes(scope) || !pkg || pkg.startsWith(".")) throw Error("未知副本包 " + rel);
  if (pkg === "node_modules") {
    if (rest[0]?.startsWith(".v-")) rest.shift();
    if (rest.length !== (rest[0]?.startsWith("@") ? 2 : 1)) throw Error("依赖路径不合法");
  } else if (rest.length) throw Error("副本包嵌套路径不合法");
  return below(root, rel);
}
export function validateContext(ctx, previous) {
  const { home, profile, shadowNm, shadowAi } = ctx;
  if (!profile || !profile.name || /[\\/:]/.test(profile.name) || [".", ".."].includes(profile.name))
    throw Error("无法确定副本所属 profile");
  const expected = below(home, "profiles/" + profile.name + "/node_modules");
  if (path.resolve(expected) !== path.resolve(shadowNm) || !stat(shadowNm))
    throw Error("副本不在当前 profile 内");
  checkDir(store.stateDir(home));
  for (const scope of SCOPES) checkDir(path.join(shadowNm, scope));
  if (previous && (previous.profile !== profile.name || previous.shadowAiBase !== shadowAi))
    throw Error("已有副本属于其他 profile，保留原状");
  if (
    previous?.schema === 2 &&
    (!Array.isArray(previous.manifest) ||
      !previous.manifest.length ||
      previous.manifest.some((row) => typeof row?.rel !== "string") ||
      new Set(previous.manifest.map((row) => row.rel)).size !== previous.manifest.length)
  )
    throw Error("副本清单损坏，保留现有目录");
  if (!previous && stat(store.statePath(home))) throw Error("state.json 无法读取，保留现有目录");
}
function paths(ctx, id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw Error("无效的事务编号");
  const data = store.stateDir(ctx.home);
  const stage = below(ctx.shadowNm, ".dsh-purge-ios-" + id);
  return {
    stage,
    next: below(stage, "node_modules"),
    previous: below(data, "backups/" + id),
    originals: below(data, "originals"),
  };
}
function move(a, b) {
  if (stat(b)) throw Error("目标路径已有内容 " + b);
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
}
function entry(root, rel) {
  if (rel !== "@deepseek-ai/" + store.READY_SENTINEL) return packagePath(root, rel);
  const p = path.join(below(root, "@deepseek-ai"), store.READY_SENTINEL);
  const s = stat(p);
  if (s && !s.isFile()) throw Error("就绪标记异常");
  return p;
}
function trimEmpty(dst, root) {
  for (let p = path.dirname(dst); p !== root; p = path.dirname(p)) {
    try {
      fs.rmdirSync(p);
    } catch {
      break;
    }
  }
}
export function begin(ctx) {
  const id = randomUUID(),
    p = paths(ctx, id);
  const journal = { id, profile: ctx.profile.name, phase: "building", ops: [] };
  store.writeJson(store.journalPath(ctx.home), journal);
  fs.mkdirSync(p.stage);
  fs.mkdirSync(p.next);
  return { ...p, id, journal };
}
// 旧版本可能在暂存区留下 0555 的目录。删除只需父目录可写，
// 不改变文件权限，也不沿符号链接进入原件或其他目录。
function unlockDirectories(dir) {
  const s = stat(dir);
  if (!s || s.isSymbolicLink() || !s.isDirectory()) return;
  if ((s.mode & 0o700) !== 0o700) fs.chmodSync(dir, (s.mode & 0o777) | 0o700);
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.isDirectory() && !item.isSymbolicLink()) unlockDirectories(path.join(dir, item.name));
  }
}
function discard(dir) {
  checkDir(dir);
  const remove = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    remove();
  } catch (e) {
    if (e.code !== "EACCES" && e.code !== "EPERM") throw e;
    unlockDirectories(dir);
    remove();
  }
}
export function confirm(ctx, state) {
  if (state?.generation) discard(paths(ctx, state.generation).previous);
}
export function recover(ctx) {
  const file = store.journalPath(ctx.home);
  if (!stat(file)) return;
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  if (j.profile !== ctx.profile.name) throw Error("其他 profile 正在维护副本");
  const p = paths(ctx, j.id);
  const state = store.readState(ctx.home);
  const committed =
    j.phase === "switching" && (j.remove ? !stat(store.statePath(ctx.home)) : state?.generation === j.id);
  if (!committed) {
    for (const op of [...j.ops].reverse()) {
      const live = entry(ctx.shadowNm, op.rel);
      const old = entry(op.save ? p.originals : p.previous, op.rel);
      const incoming = entry(op.restore ? p.originals : p.next, op.rel);
      if (op.install && !stat(incoming) && stat(live) && (!op.had || stat(old))) move(live, incoming);
      if (op.had && stat(old)) move(old, live);
      if (!op.had) trimEmpty(live, ctx.shadowNm);
    }
  }
  // 先保留可重入的恢复记录，直到移动全部完成。清理出错不能再翻转提交。
  if (!committed || j.remove) discard(p.previous);
  if (committed && j.last) discard(paths(ctx, j.last).previous);
  discard(p.stage);
  fs.unlinkSync(file);
}

export function publish(ctx, tx, previous, next) {
  const old = new Map((previous?.manifest || []).map((row) => [row.rel, row]));
  const current = new Map((next?.manifest || []).map((row) => [row.rel, row]));
  const j = tx.journal;
  j.phase = "switching";
  j.remove = !next;
  j.last = previous?.generation;
  const sentinel = "@deepseek-ai/" + store.READY_SENTINEL;
  if (next)
    store.writeJson(entry(tx.next, sentinel), {
      generation: tx.id,
      fingerprint: next.engineFingerprint,
      copied: next.copied,
    });
  for (const rel of new Set([...old.keys(), ...current.keys(), sentinel])) {
    const before = old.get(rel),
      after = current.get(rel);
    const live = entry(ctx.shadowNm, rel);
    const had = !!stat(live);
    const install = rel === sentinel ? !!next : !!after;
    const save = rel !== sentinel && !before && had;
    const restore = !install && !!before?.original;
    if (after) after.original = save || !!before?.original;
    if (after && !stat(entry(tx.next, rel))) {
      if (!before || !had) throw Error("副本包未准备好 " + rel);
      continue; // 未变的非目标包原地复用。
    }
    if (restore && !stat(entry(tx.originals, rel))) throw Error("缺少原有包备份 " + rel);
    if (save && stat(entry(tx.originals, rel))) throw Error("存在尚未恢复的备份 " + rel);
    j.ops.push({ rel, had, save, restore, install: install || restore });
  }
  store.writeJson(store.journalPath(ctx.home), j);
  for (const op of j.ops) {
    const live = entry(ctx.shadowNm, op.rel);
    if (op.had) move(live, entry(op.save ? tx.originals : tx.previous, op.rel));
    if (op.install) move(entry(op.restore ? tx.originals : tx.next, op.rel), live);
    else trimEmpty(live, ctx.shadowNm);
  }
  if (next) store.writeState(ctx.home, next);
  else store.clearState(ctx.home);
  recover(ctx);
}
