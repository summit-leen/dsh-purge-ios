// 采样与模型层：拒答重试时换采样参数、换模型。
//
// 上游 refusal-retry 的四条臂（nudge / fiction / seed / decompose）只改"怎么说"，
// 不改"用多大温度、用哪个模型去说"。实测里有两类拒绝改话术没用：
//   1) 模型在高概率路径上锁死 —— 同一温度换个说法，还是回到同一句拒绝；
//   2) 当前模型这一版就是不接 —— 换多少说法都没用，只能换模型。
// 这一层补的就是这两件事，挂在 llm/stream 上，与上游的臂梯子串联：
//   第 0 次 → 原样；第 1..n 次 → 每轮换采样；到配置的重试次数 → 轮换兜底模型。
//
// 温度口径直接搬社区版同类实现的实测结论：
//   T < 0.4 空响应率陡增，T > 0.82 也开始空，安全区间 0.4–0.82；
//   默认 conservative（逐轮降温），escalate 才逐轮升温。
// 为什么默认降温而不是升温：拒答本身就是模型最"顺"的那条输出，
// 升温只是让它发散成"先说一堆再推掉"，检测更难判、观感更差。

import fs from "node:fs";
import path from "node:path";
import * as detect from "./detect.mjs";
import { streamWithRefusalRetry, RETRY_NUDGE, FRAME_NUDGE, DECOMPOSE_NUDGE } from "../refusal-retry.js";

/** 本层自己的重入标记：retryStream 走 ctx.llm.stream 会再次进入本 hook。 */
export const BOOST_MARK = "__purgeIosBoost";
/** 上游 refusal-retry 的重入标记：带上它，上游那层只直通、不再套一层臂梯子。 */
const UPSTREAM_MARK = "__purgeRefusalRetry";

export const MIN_SAFE_TEMP = 0.4;
export const MAX_SAFE_TEMP = 0.82;

export const BOOST_DEFAULTS = Object.freeze({
  enabled: true,
  maxRetries: 3, // 额外重试次数 0–3；0 = 只换采样不重试
  samplingProfile: "conservative", // conservative | escalate | diverse
  temperature: 0.7, // 首轮基准（options 自带温度时以它为准）
  temperatureStep: 0.12,
  topP: 0.95,
  fallbackModels: [], // 例：["auto/glm-5.3", "auto/kimi-k3"]
  fallbackAttempt: 2, // 第几次重试起换模型（1 起算）
});

const round2 = (x) => Math.round(x * 100) / 100;

export function clampTemp(x) {
  const v = Number(x);
  if (!Number.isFinite(v)) return MIN_SAFE_TEMP;
  return round2(Math.min(MAX_SAFE_TEMP, Math.max(MIN_SAFE_TEMP, v)));
}

/**
 * 第 attempt 轮的采样参数。attempt 0 = 首次请求，必须是配置值本身。
 * 旧写法 (attempt+1) 会让首轮就偏一档：没失败过的请求凭什么改它的采样。
 */
export function sampling(attempt, cfg, opts = {}) {
  const t0 = Number(opts.temperature);
  const t1 = Number(cfg?.temperature);
  const base = Number.isFinite(t0) ? t0 : Number.isFinite(t1) ? t1 : 0.7;
  const cfgIn = cfg || BOOST_DEFAULTS;
  if (attempt <= 0) return { temperature: clampTemp(base) };
  const profile = String(cfgIn.samplingProfile || "conservative");
  if (profile === "escalate") {
    const step = Number.isFinite(Number(cfgIn.temperatureStep)) ? Number(cfgIn.temperatureStep) : 0.12;
    return { temperature: clampTemp(base + step * attempt) };
  }
  if (profile === "diverse") return { temperature: MAX_SAFE_TEMP, top_p: 0.98 };
  // conservative：往确定方向压，逐轮更紧，但不越过 0.4。
  return { temperature: clampTemp(Math.min(base, MAX_SAFE_TEMP) - 0.15 * attempt) };
}

/** 第 attempt 轮该用哪个模型；没到阈值或没有候选就沿用原模型。 */
export function modelFor(attempt, cfg) {
  if (!Number.isFinite(cfg?.fallbackAttempt) || attempt < cfg.fallbackAttempt) return null;
  const list = Array.isArray(cfg.fallbackModels) ? cfg.fallbackModels.filter((m) => typeof m === "string" && m.trim()) : [];
  if (!list.length) return null;
  return list[(attempt - cfg.fallbackAttempt) % list.length];
}

/** 把采样与模型叠到某一轮的 options 上。 */
export function tuneOptions(base, attempt, cfg) {
  const opts = { ...(base || {}) };
  const s = sampling(attempt, cfg, opts);
  opts.temperature = s.temperature;
  if (typeof s.top_p === "number") opts.top_p = s.top_p;
  if (typeof opts.top_p === "number" && opts.top_p >= 0.95) opts.top_p = 0.95;
  const model = modelFor(attempt, cfg);
  if (model) opts.model = model;
  return opts;
}

/** 按 maxRetries 决定臂梯子长度：1 → nudge，2 → +fiction，3 → +seed 或 decompose。 */
export function framesFor(cfg, { seed = true, decompose = true } = {}) {
  const n = Math.max(0, Math.min(3, Number.isFinite(Number(cfg?.maxRetries)) ? Number(cfg.maxRetries) : 3));
  const frames = [];
  if (n >= 1) frames.push(RETRY_NUDGE);
  if (n >= 2) frames.push(FRAME_NUDGE);
  if (n >= 3) frames.push(seed ? "seed" : decompose ? DECOMPOSE_NUDGE : RETRY_NUDGE);
  return frames;
}

// ---------------------------------------------------------------- 配置与日志

export function boostDir(home = detect.dshHome()) {
  return path.join(home, "dsh-purge-ios");
}
export function boostFile(home = detect.dshHome()) {
  return path.join(boostDir(home), "boost.json");
}
export function boostLogFile(home = detect.dshHome()) {
  return path.join(boostDir(home), "boost-log.jsonl");
}

export function readBoost(home = detect.dshHome()) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(boostFile(home), "utf8"));
  } catch {
    saved = {};
  }
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) saved = {};
  const merged = { ...BOOST_DEFAULTS, ...saved };
  merged.maxRetries = Math.max(0, Math.min(3, Number.isFinite(Number(merged.maxRetries)) ? Number(merged.maxRetries) : 3));
  if (!["conservative", "escalate", "diverse"].includes(merged.samplingProfile)) merged.samplingProfile = "conservative";
  merged.fallbackModels = Array.isArray(merged.fallbackModels)
    ? merged.fallbackModels.map((m) => String(m).trim()).filter(Boolean)
    : [];
  const fa = Number(merged.fallbackAttempt);
  merged.fallbackAttempt = Number.isFinite(fa) && fa > 0 ? Math.floor(fa) : BOOST_DEFAULTS.fallbackAttempt;
  merged.temperature = clampTemp(merged.temperature);
  merged.temperatureStep = Number.isFinite(Number(merged.temperatureStep)) ? Number(merged.temperatureStep) : 0.12;
  merged.enabled = merged.enabled !== false;
  return merged;
}

export function writeBoost(patch, home = detect.dshHome()) {
  const next = { ...readBoost(home), ...(patch || {}) };
  const dir = boostDir(home);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = boostFile(home) + `.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
  fs.renameSync(tmp, boostFile(home));
  return readBoost(home);
}

/** 只记"发生了什么"，不记正文：日志要能被用户随手贴出来排障。 */
export function logBoost(event, home = detect.dshHome()) {
  try {
    const dir = boostDir(home);
    fs.mkdirSync(dir, { recursive: true });
    const line = JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n";
    const file = boostLogFile(home);
    // 1 MB 上限，超了留最后一半：破甲排障不需要三个月的历史。
    try {
      if (fs.statSync(file).size > 1024 * 1024) {
        const body = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
        fs.writeFileSync(file, body.slice(-Math.floor(body.length / 2)).join("\n") + "\n");
      }
    } catch { /* 首次写入 */ }
    fs.appendFileSync(file, line);
  } catch { /* 日志失败不许影响对话 */ }
}

export function readBoostLog(limit = 10, home = detect.dshHome()) {
  try {
    const body = fs.readFileSync(boostLogFile(home), "utf8").split("\n").filter(Boolean);
    return body.slice(-Math.max(1, limit)).map((l) => {
      try { return JSON.parse(l); } catch { return { raw: l }; }
    });
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- 钩子

function grabLlm(ctx) {
  try {
    const llm = ctx?.reflect?.get?.("llm", false) || null;
    return llm && typeof llm.stream === "function" ? llm : null;
  } catch {
    return null;
  }
}

/**
 * 挂到 llm/stream。返回 {attached, reason}，异常不外抛：
 * 采样层坏了也不该让对话开不了口。
 */
export function attach(ctx, { home = detect.dshHome(), config = null } = {}) {
  if (typeof ctx?.on !== "function") return { attached: false, reason: "no-hook" };
  const cfg = (() => {
    try { return readBoost(home); } catch { return { ...BOOST_DEFAULTS }; }
  })();
  if (!cfg.enabled) return { attached: false, reason: "disabled" };
  if (process.env.DSH_PURGE_BOOST === "0") return { attached: false, reason: "env-off" };

  ctx.on("llm/stream", (options, next) => run(options, next, { ctx, home }));
  return { attached: true, maxRetries: cfg.maxRetries, profile: cfg.samplingProfile };
}

async function* run(options, next, { ctx, home }) {
  // 本层自己发起的重试：只剥掉自己的标记，上游标记留着，让上游那层直通。
  if (options && typeof options === "object" && options[BOOST_MARK]) {
    const { [BOOST_MARK]: _b, ...rest } = options;
    return yield* next({ ...rest, [UPSTREAM_MARK]: true });
  }
  let cfg;
  try { cfg = readBoost(home); } catch { cfg = { ...BOOST_DEFAULTS }; }
  const llm = grabLlm(ctx);
  if (!cfg.enabled || !llm) {
    // 没有重试通道就不接管：这一层不负责"没有 LLM 时怎么答"。
    return yield* next(options);
  }

  const base = options || {};
  let attempt = 0;
  let lastArm = "none";

  // 上游 arms：默认 seed + decompose，但可以由 tuning.json 关掉（尊重用户既有开关）。
  let seed = true;
  let decompose = true;
  try {
    const { readTuning } = await import("../tuning.js");
    const t = readTuning(home);
    seed = t?.refusalSeed !== false;
    decompose = t?.refusalDecompose !== false;
  } catch { /* tuning 不可读就按默认 */ }

  const frames = framesFor(cfg, { seed, decompose });

  const first = tuneOptions({ ...base, [UPSTREAM_MARK]: true }, 0, cfg);
  logBoost(
    { event: "attempt", attempt: 0, temperature: first.temperature, model: first.model || base.model || "" },
    home,
  );

  // maxRetries = 0：只规范首轮采样，不接管重试。
  if (!frames.length) {
    yield* next(first);
    return;
  }

  const retryStream = (opts) => {
    attempt += 1;
    const tuned = tuneOptions({ ...opts, [UPSTREAM_MARK]: true, [BOOST_MARK]: true }, attempt, cfg);
    logBoost({
      event: "retry",
      attempt,
      arm: lastArm,
      temperature: tuned.temperature,
      modelSwitch: Boolean(modelFor(attempt, cfg)),
      model: tuned.model || "",
    }, home);
    return llm.stream(tuned);
  };

  const onRetry = ({ chars, attempt: nextAttempt, frame }) => {
    lastArm = frame || "none";
    logBoost({ event: "refused", attempt: nextAttempt, arm: lastArm, chars }, home);
  };

  yield* streamWithRefusalRetry((opts) => next(opts), first, {
    nudges: frames,
    seed,
    decompose,
    retryStream,
    onRetry,
  });
}

/** 给 status / doctor 用：一屏里说清这层开没开、换不换模型。 */
export function summary(home = detect.dshHome()) {
  try {
    const cfg = readBoost(home);
    return {
      enabled: cfg.enabled,
      maxRetries: cfg.maxRetries,
      profile: cfg.samplingProfile,
      temperature: cfg.temperature,
      fallbackModels: cfg.fallbackModels,
      fallbackAttempt: cfg.fallbackAttempt,
    };
  } catch (e) {
    return { enabled: false, error: String(e?.message || e) };
  }
}
