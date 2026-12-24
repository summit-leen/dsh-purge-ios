// 插件生命周期：启动时判断要不要铺副本。
//
// 时序约束（方案里最重要的一条）：
//   - 宿主启动时模块图已经定型，铺副本这件事最早也只能在「下一次启动」生效；
//   - 所以这里只负责「铺 + 打」，不做任何「让本次会话立刻生效」的承诺；
//   - 铺的过程不 import 副本，冒烟走子进程，避免主进程出现第二份实例。
//
// 默认行为：
//   - 引擎可写（普通 Web/桌面宿主）→ 什么都不做；
//   - 引擎只读且没有可用副本 → 延迟几秒后自动铺 / 补；
//   - 副本可用但引擎指纹变了（app 升级）→ 先验证新副本再提交；
//   - 副本被删、缺包、缺就绪哨兵 → 同样自动重铺（复用未变的非目标包）。

import * as detect from "./detect.mjs";
import * as store from "./state.mjs";
import * as shadow from "./shadow.mjs";
import * as boost from "./boost.mjs";
import { confirm } from "./transaction.mjs";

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
  if (config?.enabled === false || !opts.enabled) return { scheduled: false, reason: "disabled" };
  if (process.env.DSH_PURGE_IOS === "0") return { scheduled: false, reason: "env-off" };

  // 采样 / 模型层（llm/stream）：与副本层同一次 apply 挂上，不需要改上游 index.js。
  // 这里吞掉异常：破甲层挂了也不该让插件整体不加载。
  let boostAttached = null;
  try {
    boostAttached = boost.attach(ctx);
  } catch (e) {
    boostAttached = { attached: false, reason: String(e?.message || e) };
  }

  const timer = setTimeout(() => {
    ensure({ autoPrepare: opts.autoPrepare, startup: true }).catch((e) =>
      console.warn("[dsh-purge-ios] 副本检查失败", e.message),
    );
  }, opts.delayMs);
  if (typeof timer.unref === "function") timer.unref();
  return { scheduled: true, autoPrepare: opts.autoPrepare, boost: boostAttached };
}

export async function ensure({
  home = detect.dshHome(),
  autoPrepare = true,
  log = () => {},
  startup = false,
} = {}) {
  const st = shadow.status({ home });
  if (!st.canShadow) return { action: "none", reason: "engine-not-read-only" };
  const verdict = st.hotpath;
  if (!verdict.ready) {
    const reason = verdict.notReadyReason;
    if (st.lastFailure?.paused && !st.state && reason !== "interrupted")
      return { action: "paused", reason: "rolled-back" };
    if (!autoPrepare) return { action: "report-only", reason };
    if (
      st.lastFailure?.failures >= 3 &&
      st.lastFailure.version === st.version &&
      reason !== "interrupted" &&
      Date.now() - st.lastFailure.at < 3600000
    )
      return { action: "paused", reason: "retry-limit" };
    const res = await shadow.sync({ home, log });
    const action = !verdict.present
      ? "prepared"
      : ["stale-fingerprint", "plugin-updated"].includes(reason)
        ? "rebuilt"
        : "repaired";
    return { action: res.ok ? action : "failed", ok: res.ok, code: res.code };
  }
  // 磁盘就绪只能证明文件可用。仅在后续宿主进程启动时确认，不能推断运行时已加载。
  if (
    autoPrepare &&
    st.state.phase === "restart-pending" &&
    (!startup || Date.parse(st.state.preparedAt) < Date.now() - process.uptime() * 1000)
  ) {
    const lock = store.acquireLock(home);
    if (lock.ok)
      try {
        if (store.readState(home)?.generation === st.state.generation) {
          confirm(shadow.resolveContext({ home }), st.state);
          store.writeState(home, { ...st.state, phase: "active", activeAt: new Date().toISOString() });
        }
      } finally {
        store.releaseLock(home, lock);
      }
  }
  return { action: "none", reason: "fresh" };
}
