#!/usr/bin/env node
// dsh-purge-ios：iOS 副本层命令行。
//
//   dsh-purge-ios status [--json]   看状态（只读）
//   dsh-purge-ios check             自检（只读），0 = 已就绪
//   dsh-purge-ios sync [--verbose]  整 scope 铺平 + 打补丁
//   dsh-purge-ios rollback          删掉副本，回到安全态
//   dsh-purge-ios doctor            汇总诊断（JSON），给智能体/反馈用
//
// 退出码与同步脚本保持一致：
//   0 完成 / 无需改动   1 待同步   2 找不到 profile 或插件   3 运行期异常
//   4 依赖版本闸门未过（一个补丁都没写）   5 副本全部加载不了（已中止）

import * as shadow from "../lib/ios/shadow.mjs";
import * as detect from "../lib/ios/detect.mjs";
import { describeShadow } from "../lib/ios/hotpath.mjs";

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("-")) || "status";
const flags = new Set(argv.filter((a) => a.startsWith("-")));
const json = flags.has("--json");
const home = process.env.DSH_HOME || detect.dshHome();
const log = (s = "") => {
  if (!json) process.stdout.write(s + "\n");
};

function printStatus(st) {
  const s = st.state;
  log(`插件      ${st.plugin} ${st.version}`);
  log(`profile   ${st.profile || "(未找到)"}`);
  log(`引擎      ${st.engine || "(未找到)"}${st.readOnly ? " · 只读" : " · 可写"}`);
  log(`副本      ${st.shadowAiBase}${st.canShadow ? "" : "（本机不需要）"}`);
  log(`包体      ${st.packages.inShadow}/${st.packages.total}${st.packages.missing ? `，缺 ${st.packages.missing}` : ""}`);
  if (!s) {
    log("state     无（还没铺）");
  } else {
    log(`state     complete=${s.complete}  preparedAt=${s.preparedAt}`);
    log(`补丁      ${s.patches?.ok ?? "?"}/${s.patches?.total ?? "?"}${s.patches?.pending ? `，待应用 ${s.patches.pending}` : ""}`);
    const stale = s.engineFingerprint && s.engineFingerprint !== st.engineFingerprintNow;
    log(`引擎指纹  ${st.engineFingerprintNow}${stale ? `（state 是 ${s.engineFingerprint}，已过期）` : "（一致）"}`);
  }
  const d = describeShadow(home);
  log(`热路径    ${d.ready ? "命中副本" : `未启用${d.notReadyReason ? `（${d.notReadyReason}）` : ""}`}`);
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
    case "doctor": {
      const st = shadow.status({ home });
      const payload = { ...st, hotpath: describeShadow(home), node: process.version, platform: process.platform };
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
