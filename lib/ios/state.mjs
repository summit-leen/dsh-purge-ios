// 副本状态与锁：$DSH_HOME/dsh-purge-ios/state.json
//
// state 是「副本是否完整」的唯一凭据。只有整 scope 铺完、两道闸门都过、
// 补丁落地后才写 complete:true；core 的热路径只认 complete 的 state，
// 避免把半截副本当成宿主根（那会让宿主起不来）。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// 副本就绪哨兵：写进副本根目录，随副本一起被删。
// 作用：热路径不需要扫 339 个目录，只认这个文件；半截副本永远不会有它。
export const READY_SENTINEL = ".ios-shadow-ready";

function writeSentinel(data) {
  try {
    if (!data || data.complete !== true || typeof data.shadowAiBase !== "string") return;
    fs.mkdirSync(data.shadowAiBase, { recursive: true });
    fs.writeFileSync(
      path.join(data.shadowAiBase, READY_SENTINEL),
      JSON.stringify({ at: data.preparedAt, fingerprint: data.engineFingerprint, copied: data.copied }) + "\n",
    );
  } catch {}
}

export function stateDir(home) {
  return path.join(home, "dsh-purge-ios");
}

export function statePath(home) {
  return path.join(stateDir(home), "state.json");
}

export function lockPath(home) {
  return path.join(stateDir(home), "sync.lock");
}

export function readState(home) {
  try {
    const j = JSON.parse(fs.readFileSync(statePath(home), "utf8"));
    return j && typeof j === "object" ? j : null;
  } catch {
    return null;
  }
}

export function writeState(home, data) {
  fs.mkdirSync(stateDir(home), { recursive: true });
  const file = statePath(home);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
  writeSentinel(data);
  return file;
}

export function clearState(home) {
  try {
    fs.rmSync(statePath(home), { force: true });
  } catch {}
}

const LOCK_STALE_MS = 15 * 60 * 1000;

export function acquireLock(home) {
  fs.mkdirSync(stateDir(home), { recursive: true });
  const file = lockPath(home);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const age = Date.now() - Number(raw.at || 0);
    if (raw.pid !== process.pid && age < LOCK_STALE_MS) {
      return { ok: false, holder: raw };
    }
  } catch {}
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now(), host: os.hostname() }));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export function releaseLock(home) {
  try {
    const raw = JSON.parse(fs.readFileSync(lockPath(home), "utf8"));
    if (raw.pid !== process.pid) return;
  } catch {}
  try {
    fs.rmSync(lockPath(home), { force: true });
  } catch {}
}
