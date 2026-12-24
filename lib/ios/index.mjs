// 副本层的对外门面：给 index.js / uninstall.js 用，避免它们直接依赖内部模块。

import fs from "node:fs";
import { healthPath } from "./state.mjs";
import * as detect from "./detect.mjs";
import * as shadow from "./shadow.mjs";

export { sync, check, status, lightStatus, rollback } from "./shadow.mjs";
export { attach, ensure } from "./lifecycle.mjs";

/** 不能核实时保持未知，卸载不得据此触发全局还原。 */
export function statusSummary({ home = detect.dshHome() } = {}) {
  try {
    return shadow.lightStatus({ home });
  } catch (e) {
    return { mode: "unknown", phase: "unknown", error: String(e?.message || e) };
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
  if (rep.ok) fs.rmSync(healthPath(home), { force: true });
  return { removed: rep.ok, ...rep };
}
