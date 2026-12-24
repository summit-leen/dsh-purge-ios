// core.findAiBase 已按进程缓存。这里不缓存就绪结论，以免回滚或缺包后返回旧路径。
import { dshHome, isDir } from "./detect.mjs";
import { readState, statePath } from "./state.mjs";
import { inspect } from "./health.mjs";

export function shadowReady(state, home = dshHome()) {
  return inspect(home, state);
}
export function resetShadowCache() {} // 保留旧调用方接口
export function preferShadowBase(home = dshHome()) {
  if (process.env.DSH_PURGE_IOS === "0") return null;
  const forced = process.env.DSH_PURGE_IOS_BASE;
  if (forced) return isDir(forced) ? forced : null;
  try {
    const state = readState(home);
    if (!state?.complete) return null;
    const result = inspect(home, state);
    return result.ready ? result.base : null;
  } catch {
    return null;
  }
}
export function describeShadow(home = dshHome(), state = readState(home), verdict = inspect(home, state)) {
  return {
    stateFile: statePath(home),
    present: Boolean(state),
    complete: state?.complete === true,
    ready: verdict.ready,
    notReadyReason: verdict.ready ? "" : verdict.reason,
    base: state?.shadowAiBase || "",
    engineFingerprint: state?.engineFingerprint || "",
    preparedAt: state?.preparedAt || "",
    patches: state?.patches || null,
  };
}
