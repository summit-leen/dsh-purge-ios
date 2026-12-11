// 副本层的对外门面：给 index.js / uninstall.js 用，避免它们直接依赖内部模块。

import * as detect from "./detect.mjs";
import * as shadow from "./shadow.mjs";

export { sync, check, status, lightStatus, rollback } from "./shadow.mjs";
export { attach, ensure } from "./lifecycle.mjs";

/** 状态接口用：永不抛，拿不到就当作「没有副本」。 */
export function statusSummary({ home = detect.dshHome() } = {}) {
  try {
    return shadow.lightStatus({ home });
  } catch (e) {
    return { mode: "direct", phase: "unknown", error: String(e?.message || e) };
  }
}

/**
 * 卸载时连带删副本。
 * 副本留着比删掉更危险：引擎会继续读 profile 里那份镜像，
 * 而插件已经卸载，用户既看不到状态也没法回滚。
 */
export function removeShadow({ home = detect.dshHome() } = {}) {
  const before = statusSummary({ home });
  if (before.mode !== "shadow") return { removed: false, reason: "no-shadow" };
  const rep = shadow.rollback({ home });
  return { removed: true, ...rep };
}
