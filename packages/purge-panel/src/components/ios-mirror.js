import { h, useState } from "../shared/react.js";
import { apiJson } from "../api/client.js";
import { Btn } from "./primitives.js";

const phases = {
  none: "尚未创建",
  "restart-pending": "已写入，等待重启",
  active: "重启后检查通过",
  stale: "需要修复",
  failed: "上次同步失败",
  paused: "已回滚，自动同步已暂停",
  unknown: "状态未知",
};
const reasons = {
  "plugin-updated": "插件版本已更新",
  "stale-fingerprint": "引擎已变化",
  incomplete: "文件不完整",
  "no-sentinel": "就绪标记缺失或过期",
  "wrong-profile": "当前配置与副本不匹配",
  interrupted: "上次操作尚未完成",
  "missing-dir": "副本目录不存在",
  "patch-failed": "写入未通过验证",
};

export function IosMirror({ info, onStatus }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const ios = info?.ios;
  if (!ios || (!ios.engineReadOnly && ios.mode !== "shadow")) return null;
  const report = () => {
    const { phase, ready, reason, copied, total, bytes, preparedAt, degraded, failures } = ios;
    const data = {
      version: info.plugin_version,
      phase,
      ready,
      reason,
      copied,
      total,
      bytes,
      preparedAt,
      degraded,
      failures,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "ios-mirror.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  async function run(op) {
    if (busy) return;
    if (op === "rollback" && !window.confirm("撤销本版本管理的副本并暂停自动同步？重启后生效。")) return;
    if (op === "sync" && !window.confirm("检查并重建 iOS 副本？成功后请完全退出宿主再打开。")) return;
    setBusy(true);
    setNotice(op === "check" ? "正在检查…" : "正在处理，请保持应用打开…");
    try {
      const res = await apiJson(
        "/dsh-purge/ios",
        op === "check"
          ? undefined
          : {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-purge-ios": "confirm" },
              body: JSON.stringify({ op }),
            },
      );
      onStatus({ ...info, ios: res.ios });
      setNotice(
        !res.ok
          ? res.error || "操作失败"
          : op === "check"
            ? "已更新检查结果"
            : "操作完成，请完全退出并重开宿主。",
      );
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }
  const note = reasons[ios.reason];
  return h(
    "section",
    { className: "dshpp-mirror", "aria-label": "iOS 副本" },
    h(
      "div",
      { className: "dshpp-mirror-row" },
      h("strong", null, "iOS 副本"),
      h("span", { "data-phase": ios.phase }, phases[ios.phase] || phases.unknown),
    ),
    h(
      "div",
      { className: "dshpp-mirror-row" },
      h("span", null, "包体 ", ios.copied, " / ", ios.total),
      ios.bytes > 0 && h("span", null, "副本 ", (ios.bytes / 1048576).toFixed(1), " MB"),
      ios.degraded && h("span", null, "仅静态检查"),
    ),
    note && h("p", null, note),
    ios.failures >= 3 && h("p", null, "连续失败，自动重试已暂缓。可手动修复。"),
    h(
      "div",
      { className: "dshpp-mirror-row" },
      h(Btn, { disabled: busy, onClick: () => run("check") }, "重新检测"),
      h(
        Btn,
        { disabled: busy || !ios.engineReadOnly, onClick: () => run("sync"), kind: "primary" },
        ios.phase === "paused" ? "恢复同步" : "修复副本",
      ),
      h(Btn, { disabled: busy, onClick: report }, "导出诊断"),
      ios.mode === "shadow" && h(Btn, { disabled: busy, onClick: () => run("rollback") }, "回滚"),
    ),
    notice && h("p", { role: "status" }, notice),
  );
}
