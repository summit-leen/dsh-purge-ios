// 单个原子 state 同时持有包清单和代号，避免清单与就绪状态跨代。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const READY_SENTINEL = ".ios-shadow-ready";
export const stateDir = (home) => path.join(home, "dsh-purge-ios");
export const statePath = (home) => path.join(stateDir(home), "state.json");
export const lockPath = (home) => path.join(stateDir(home), "sync.lock");
export const journalPath = (home) => path.join(stateDir(home), "transaction.json");
export const healthPath = (home) => path.join(stateDir(home), "health.json");

export function readState(home) {
  try {
    const j = JSON.parse(fs.readFileSync(statePath(home), "utf8"));
    return j && typeof j === "object" ? j : null;
  } catch {
    return null;
  }
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
export function writeState(home, data) {
  writeJson(statePath(home), data);
  return statePath(home);
}
export function clearState(home) {
  fs.rmSync(statePath(home), { force: true });
}

const STALE = 15 * 60 * 1000;
function readLock(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
function alive(holder) {
  // profile 可能因崩溃留下未满 15 分钟的同机锁。能证明原进程已退出时直接回收。
  if (!holder || holder.host !== os.hostname() || !Number.isSafeInteger(holder.pid) || holder.pid < 1)
    return false;
  try {
    process.kill(holder.pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH";
  }
}

function expired(file, holder) {
  if (alive(holder)) return false;
  if (holder?.host === os.hostname() && Number.isSafeInteger(holder.pid) && holder.pid > 0) return true;
  return Date.now() - fs.lstatSync(file).mtimeMs >= STALE;
}
export function acquireLock(home) {
  fs.mkdirSync(stateDir(home), { recursive: true });
  const file = lockPath(home);
  const token = randomUUID();
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(
        file,
        JSON.stringify({ token, pid: process.pid, at: Date.now(), host: os.hostname() }),
        { flag: "wx", mode: 0o600 },
      );
      return { ok: true, token };
    } catch (e) {
      if (e.code !== "EEXIST") return { ok: false, error: e.message };
      const holder = readLock(file);
      // 短暂的空文件可能正在写入，不能抢锁。清除过期锁也必须串行。
      const guard = file + ".reap";
      try {
        if (!expired(file, holder)) return { ok: false, holder };
        fs.mkdirSync(guard);
        try {
          if (expired(file, readLock(file))) fs.unlinkSync(file);
        } finally {
          fs.rmdirSync(guard);
        }
      } catch {
        return { ok: false, holder };
      }
    }
  }
  return { ok: false };
}
export function releaseLock(home, lock) {
  const file = lockPath(home);
  if (!lock?.token || readLock(file)?.token !== lock.token) return;
  fs.rmSync(file, { force: true });
}
