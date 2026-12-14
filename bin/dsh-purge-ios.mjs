#!/usr/bin/env node
// dsh-purge-ios：iOS 副本层命令行。
//
//   dsh-purge-ios status [--json]   看状态（只读）
//   dsh-purge-ios check             自检（只读），0 = 已就绪
//   dsh-purge-ios sync [--verbose]  整 scope 铺平 + 打补丁
//   dsh-purge-ios rollback          删掉副本，回到安全态
//   dsh-purge-ios boost [--on|--off|--show]  采样/模型层：开关与最近重试
//   dsh-purge-ios doctor            汇总诊断（JSON），给智能体/反馈用
//
// 退出码与同步脚本保持一致：
//   0 完成 / 无需改动   1 待同步   2 找不到 profile 或插件   3 运行期异常
//   4 依赖版本闸门未过（一个补丁都没写）   5 副本全部加载不了（已中止）

import * as shadow from "../lib/ios/shadow.mjs";
import * as detect from "../lib/ios/detect.mjs";
import { describeShadow } from "../lib/ios/hotpath.mjs";
import * as boost from "../lib/ios/boost.mjs";

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("-")) || "status";
const flags = new Set(argv.filter((a) => a.startsWith("-")));
const json = flags.has("--json");
const home = process.env.DSH_HOME || detect.dshHome();
const log = (s = "") => {
  if (!json) process.stdout.write(s + "\n");
};

// 终端里一屏看完、能直接截图发群的状态块。列宽按显示宽度算，中文算两格。
function width(str) {
  let w = 0;
  for (const ch of String(str)) {
    const c = ch.codePointAt(0);
    w += (c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6))) ? 2 : 1;
  }
  return w;
}
const pad = (s, n) => s + " ".repeat(Math.max(0, n - width(s)));

// 重试层与副本无关，副本没铺也要能看见它开没开。
function retryLine() {
  const bp = boost.summary(home);
  if (!bp.enabled) return "关（boost.json）";
  return `开 · ${bp.profile} · 最多再试 ${bp.maxRetries} 次` +
    (bp.fallbackModels.length ? ` · 兜底 ${bp.fallbackModels.join(" / ")}` : " · 未配兜底模型");
}

function printStatus(st) {
  const s = st.state;
  const d = describeShadow(home);
  const ready = Boolean(d.ready && s && s.complete);
  const head = [st.plugin + " " + st.version, st.profile ? "profile " + st.profile : "profile 未找到",
    st.engine ? (st.readOnly ? "引擎只读" : "引擎可写") : "引擎未找到"];
  log(head.join("  |  "));
  log("");
  if (!s) {
    log("  " + pad("副本", 8) + (st.engine ? `${st.packages.inShadow}/${st.packages.total}  未铺` : "引擎未找到"));
    log("  " + pad("补丁", 8) + "未落地");
    log("  " + pad("热路径", 8) + "未启用（no-state）");
    log("  " + pad("重试层", 8) + retryLine());
    log("");
    log("  → 跑 npx dsh-purge-ios sync，再完全退出宿主重开一次");
    return;
  }
  const pk = `${st.packages.inShadow}/${st.packages.total}${st.packages.missing ? `  缺 ${st.packages.missing}` : ""}`;
  log("  " + pad("副本", 8) + pad(pk, 12) + (ready ? "就绪" : `未就绪（${d.notReadyReason || "state 不完整"}）`));
  const p = s.patches || {};
  log("  " + pad("补丁", 8) + `${p.total ?? "?"} 条 · 待应用 ${p.pending ?? "?"} · 无目标 ${p.none ?? "?"}`);
  log("  " + pad("重试层", 8) + retryLine());
  log("  " + pad("热路径", 8) + (d.ready ? "命中副本" : "未启用" + (d.notReadyReason ? `（${d.notReadyReason}）` : "")) +
    (s.engineFingerprint ? ` · 指纹 ${s.engineFingerprint}` : ""));
  log("");
  const at = String(s.preparedAt || "").replace(/:\d{2}\.\d+Z$/, "Z").replace(/(T\d{2}:\d{2})Z$/, "$1Z");
  log("  " + pad("state", 8) + `complete=${s.complete}` + (at ? ` · ${at}` : ""));
  if (s.engineFingerprint && s.engineFingerprint !== st.engineFingerprintNow)
    log("  " + pad("提示", 8) + `引擎指纹已变（state ${s.engineFingerprint} → 当前 ${st.engineFingerprintNow}），下次启动自动重建`);
  if (st.engine) log("  " + pad("引擎", 8) + st.engine + (st.readOnly ? "（只读）" : ""));
  log("  " + pad("副本", 8) + st.shadowAiBase + (st.canShadow ? "" : "（本机不需要副本）"));
  if (!ready) log("\n  → npx dsh-purge-ios sync 重铺，然后完全退出宿主再打开");
}

async function main() {
  switch (cmd) {
    case "status": {
      const st = shadow.status({ home });
      if (json) process.stdout.write(JSON.stringify(st, null, 2) + "\n");
      else printStatus(st);
      return 0;
    }
    case "check": {
      // check 必须和热路径同一套判据：state 完整、哨兵在、引擎指纹一致。
      // 只看 state.complete 会在「副本被删了几个包」或「缺哨兵」时报 0，与运行期不一致。
      const ready = describeShadow(home);
      if (json) {
        const st = shadow.status({ home });
        process.stdout.write(JSON.stringify({ ...st, hotpath: ready }, null, 2) + "\n");
        return ready.ready ? 0 : 1;
      }
      const res = shadow.check({ home, log });
      if (res.code === 0 && !ready.ready) {
        log(`热路径未启用（${ready.notReadyReason}）：副本存在但不可当真，重跑 sync`);
        return 1;
      }
      return res.code;
    }
    case "sync": {
      const res = await shadow.sync({ home, log, verbose: flags.has("--verbose"), dryRun: flags.has("--dry-run") });
      if (json) process.stdout.write(JSON.stringify({ code: res.code, ok: res.ok, context: res.context, stats: res.stats, lines: res.lines }, null, 2) + "\n");
      return res.code;
    }
    case "rollback": {
      const rep = shadow.rollback({ home, log });
      if (json) process.stdout.write(JSON.stringify(rep, null, 2) + "\n");
      return 0;
    }
    case "boost": {
      if (flags.has("--on")) boost.writeBoost({ enabled: true }, home);
      if (flags.has("--off")) boost.writeBoost({ enabled: false }, home);
      const cfg = boost.readBoost(home);
      const recent = boost.readBoostLog(5, home);
      if (json) {
        process.stdout.write(JSON.stringify({ ...cfg, recent }, null, 2) + "\n");
        return 0;
      }
      log(`开关      ${cfg.enabled ? "开" : "关"}`);
      log(`重试      ${cfg.maxRetries} 次`);
      log(`采样      ${cfg.samplingProfile} · 基准 T=${cfg.temperature} · step ${cfg.temperatureStep}`);
      log(`模型回退  ${cfg.fallbackModels.length ? cfg.fallbackModels.join(" / ") + `（第 ${cfg.fallbackAttempt} 次起）` : "未配置"}`);
      log(`配置      ${boost.boostFile(home)}`);
      if (recent.length) {
        log("最近：");
        for (const r of recent)
          log(`  ${r.at || "-"}  ${r.event || "-"}  #${r.attempt ?? "-"}  ${r.arm || ""}  T=${r.temperature ?? "-"}  ${r.model || ""}`);
      }
      return 0;
    }
    case "doctor": {
      const st = shadow.status({ home });
      const payload = {
        ...st, hotpath: describeShadow(home), boost: boost.summary(home),
        node: process.version, platform: process.platform,
      };
      process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
      return 0;
    }
    default:
      log(`未知命令：${cmd}\n用法：status | check | sync [--verbose|--dry-run] | rollback | doctor [--json]`);
      return 2;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(`dsh-purge-ios: ${e && e.stack ? e.stack : e}\n`);
    process.exit(3);
  });
