// core.js 的热路径：宿主根优先取 profile 里的可写副本。
//
// 这个函数每次进程只会被 core 的 remember("ai") 调一次，所以放宽到同步读一次
// state.json 也可以接受；仍然做 5 秒缓存，避免异常路径上反复 IO。
//
// 四条硬规则：
//   1. 只认 complete:true 的 state —— 半截副本绝不返回，否则宿主可能起不来；
//   2. 目录必须真的在，且带就绪哨兵 `.ios-shadow-ready` —— 用户删包、删目录、拷到一半都会让它失效；
//   3. 引擎指纹必须和 state 一致 —— app/引擎升级后旧副本不能再当宿主根；
//   4. 非 iOS / 可写宿主上不生效 —— 那些机器沿用上游原来的解析。

import fs from "node:fs";
import path from "node:path";
import { dshHome as defaultHome, engineFingerprint } from "./detect.mjs";
import { readState, READY_SENTINEL } from "./state.mjs";

let cache = null;
const TTL_MS = 5000;

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** 副本是否「可以当真」：state 完整 + 目录在 + 哨兵在 + 引擎指纹一致。 */
export function shadowReady(st, home = defaultHome()) {
  if (!st || st.complete !== true) return { ready: false, reason: "no-state" };
  const base = st.shadowAiBase;
  if (typeof base !== "string" || !isDir(base)) return { ready: false, reason: "missing-dir" };
  if (!isFile(path.join(base, READY_SENTINEL))) return { ready: false, reason: "no-sentinel" };
  if (st.engineFingerprint) {
    const now = engineFingerprint(st.engine || "");
    if (now && now !== st.engineFingerprint) return { ready: false, reason: "stale-fingerprint" };
  }
  return { ready: true, reason: "ok", base };
}

export function resetShadowCache() {
  cache = null;
}

export function preferShadowBase(home = defaultHome()) {
  if (process.env.DSH_PURGE_IOS === "0") return null;

  const forced = process.env.DSH_PURGE_IOS_BASE;
  if (forced) return isDir(forced) ? forced : null;

  if (cache && cache.home === home && Date.now() - cache.at < TTL_MS) return cache.base;

  let base = null;
  try {
    const verdict = shadowReady(readState(home), home);
    base = verdict.ready ? verdict.base : null;
  } catch {
    base = null;
  }
  cache = { home, at: Date.now(), base };
  return base;
}

export function describeShadow(home = defaultHome()) {
  const file = path.join(home, "dsh-purge-ios", "state.json");
  const st = readState(home);
  const verdict = shadowReady(st, home);
  return {
    stateFile: file,
    present: Boolean(st),
    complete: st?.complete === true,
    ready: verdict.ready,
    notReadyReason: verdict.ready ? "" : verdict.reason,
    base: st?.shadowAiBase || "",
    engineFingerprint: st?.engineFingerprint || "",
    preparedAt: st?.preparedAt || "",
    patches: st?.patches || null,
  };
}
