// core.js 的热路径：宿主根优先取 profile 里的可写副本。
//
// 这个函数每次进程只会被 core 的 remember("ai") 调一次，所以放宽到同步读一次
// state.json 也可以接受；仍然做 5 秒缓存，避免异常路径上反复 IO。
//
// 三条硬规则：
//   1. 只认 complete:true 的 state —— 半截副本绝不返回，否则宿主可能起不来；
//   2. 目录必须真的在 —— 用户手工删掉、或 --rollback 之后立刻失效；
//   3. 非 iOS / 可写宿主上不生效 —— 那些机器沿用上游原来的解析。

import fs from "node:fs";
import path from "node:path";
import { dshHome as defaultHome } from "./detect.mjs";
import { readState } from "./state.mjs";

let cache = null;
const TTL_MS = 5000;

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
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
    const st = readState(home);
    if (st && st.complete === true && typeof st.shadowAiBase === "string" && isDir(st.shadowAiBase)) {
      base = st.shadowAiBase;
    }
  } catch {
    base = null;
  }
  cache = { home, at: Date.now(), base };
  return base;
}

export function describeShadow(home = defaultHome()) {
  const file = path.join(home, "dsh-purge-ios", "state.json");
  const st = readState(home);
  return {
    stateFile: file,
    present: Boolean(st),
    complete: st?.complete === true,
    base: st?.shadowAiBase || "",
    engineFingerprint: st?.engineFingerprint || "",
    preparedAt: st?.preparedAt || "",
    patches: st?.patches || null,
  };
}
