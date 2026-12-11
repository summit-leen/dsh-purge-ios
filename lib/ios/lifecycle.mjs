// 插件生命周期：启动时判断要不要铺副本。
//
// 时序约束（方案里最重要的一条）：
//   - 宿主启动时模块图已经定型，铺副本这件事最早也只能在「下一次启动」生效；
//   - 所以这里只负责「铺 + 打」，不做任何「让本次会话立刻生效」的承诺；
//   - 铺的过程不 import 副本，冒烟走子进程，避免主进程出现第二份实例。
//
// 默认行为：
//   - 引擎可写（普通 Web/桌面宿主）→ 什么都不做；
//   - 引擎只读且没有完整 state → 延迟几秒后自动铺；
//   - state 完整但引擎指纹变了（app 升级）→ 先回滚再铺。

import * as detect from "./detect.mjs";
import * as store from "./state.mjs";
import * as shadow from "./shadow.mjs";

const DEFAULT_DELAY_MS = 3000;

export function iosConfig(config) {
  const raw = (config && config.ios) || {};
  return {
    enabled: raw.enabled !== false,
    autoPrepare: raw.autoPrepare !== false,
    delayMs: Number.isFinite(raw.delayMs) ? raw.delayMs : DEFAULT_DELAY_MS,
  };
}

export function attach(ctx, config) {
  const opts = iosConfig(config);
  if (!opts.enabled) return { scheduled: false, reason: "disabled" };
  if (process.env.DSH_PURGE_IOS === "0") return { scheduled: false, reason: "env-off" };

  const timer = setTimeout(() => {
    ensure({ autoPrepare: opts.autoPrepare }).catch(() => {});
  }, opts.delayMs);
  if (typeof timer.unref === "function") timer.unref();
  return { scheduled: true, autoPrepare: opts.autoPrepare };
}

export async function ensure({ home = detect.dshHome(), autoPrepare = true, log = () => {} } = {}) {
  const st = shadow.status({ home });
  if (!st.canShadow) return { action: "none", reason: "engine-not-read-only" };
  if (!st.state?.complete) {
    if (!autoPrepare) return { action: "report-only", reason: "no-state" };
    log("[dsh-purge-ios] 检测到只读宿主且无副本，开始铺整 scope ...");
    const res = await shadow.sync({ home, log });
    return { action: "prepared", ok: res.ok, code: res.code };
  }
  if (st.state.engineFingerprint && st.state.engineFingerprint !== st.engineFingerprintNow) {
    if (!autoPrepare) return { action: "report-only", reason: "stale" };
    log("[dsh-purge-ios] 引擎指纹变化（app/引擎升级），重建副本 ...");
    shadow.rollback({ home, log });
    const res = await shadow.sync({ home, log });
    return { action: "rebuilt", ok: res.ok, code: res.code };
  }
  // 能走到这里说明本进程启动时 core 已经把副本当成宿主根（state.complete），
  // 补丁在运行期是生效的：把 phase 从 restart-pending 翻成 active。
  if (st.state.phase !== "active") {
    try {
      store.writeState(home, { ...st.state, phase: "active", activeAt: new Date().toISOString() });
    } catch {}
  }
  return { action: "none", reason: "fresh" };
}
