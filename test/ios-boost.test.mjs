// 采样 / 模型层：单元测试 + 用假 ctx 跑一遍真实的臂梯子。
// 这一层最容易出的两类错：温度算错一档（越重试越必然空响应）、
// 标记漏带（上游那层再套一遍，一次拒答打出 8 个请求）。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  boostFile, boostLogFile, framesFor, modelFor, readBoost, readBoostLog, sampling, summary,
  tuneOptions, writeBoost, attach, BOOST_MARK, MIN_SAFE_TEMP, MAX_SAFE_TEMP,
} from "../lib/ios/boost.mjs";

function tmpHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-boost-"));
  fs.mkdirSync(path.join(home, "dsh-purge-ios"), { recursive: true });
  return home;
}

test("首轮不改采样：attempt 0 必须等于配置基准", () => {
  for (const t of [0.2, 0.7, 0.95]) {
    assert.equal(sampling(0, { temperature: t }, {}).temperature, Math.min(MAX_SAFE_TEMP, Math.max(MIN_SAFE_TEMP, t)));
  }
  assert.equal(sampling(0, { temperature: 0.55 }, { temperature: 0.9 }).temperature, 0.82, "options 自带温度优先且钳位");
});

test("conservative 逐轮降温，但不低于 0.4", () => {
  const cfg = { temperature: 0.7, samplingProfile: "conservative" };
  assert.deepEqual([1, 2, 3].map((a) => sampling(a, cfg).temperature), [0.55, 0.4, 0.4]);
  // T=0.25 是空响应档：下限必须钳在 0.4
  assert.equal(sampling(3, { temperature: 0.3 }).temperature, 0.4);
});

test("escalate 逐轮升温，上限 0.82；diverse 直接给发散档", () => {
  const cfg = { temperature: 0.7, samplingProfile: "escalate", temperatureStep: 0.12 };
  assert.deepEqual([1, 2, 3].map((a) => sampling(a, cfg).temperature), [0.82, 0.82, 0.82]);
  const cfg2 = { temperature: 0.4, samplingProfile: "escalate" };
  assert.deepEqual([1, 2, 3].map((a) => sampling(a, cfg2).temperature), [0.52, 0.64, 0.76]);
  assert.deepEqual(sampling(1, { samplingProfile: "diverse" }), { temperature: 0.82, top_p: 0.98 });
});

test("温度保留两位小数：0.7 - 0.15 不该是 0.5499999999999999", () => {
  assert.equal(sampling(1, { temperature: 0.7 }).temperature, 0.55);
});

test("模型回退：未到阈值沿原模型，到阈值按序轮换", () => {
  const cfg = { fallbackAttempt: 2, fallbackModels: ["auto/glm-5.3", "auto/kimi-k3"] };
  assert.equal(modelFor(0, cfg), null);
  assert.equal(modelFor(1, cfg), null);
  assert.equal(modelFor(2, cfg), "auto/glm-5.3");
  assert.equal(modelFor(3, cfg), "auto/kimi-k3");
  assert.equal(modelFor(4, cfg), "auto/glm-5.3");
  assert.equal(modelFor(9, { fallbackAttempt: 1, fallbackModels: [] }), null, "没有候选不得改模型");
});

test("tuneOptions 不改别的字段，只动采样与模型", () => {
  const base = { messages: [{ role: "user", content: "x" }], temperature: 0.7, top_p: 0.99, model: "orig" };
  const out = tuneOptions(base, 2, { temperature: 0.7, fallbackAttempt: 2, fallbackModels: ["m"] });
  assert.deepEqual(out.messages, base.messages);
  assert.equal(out.temperature, 0.4);
  assert.equal(out.top_p, 0.95);
  assert.equal(out.model, "m");
});

test("framesFor 按 maxRetries 截断臂梯子", () => {
  assert.equal(framesFor({ maxRetries: 0 }).length, 0);
  assert.equal(framesFor({ maxRetries: 1 }).length, 1);
  assert.equal(framesFor({ maxRetries: 2 }).length, 2);
  assert.equal(framesFor({ maxRetries: 3 }).length, 3);
  assert.equal(framesFor({ maxRetries: 3 }, { seed: false }).length, 3, "关 seed 时第三臂降级为 decompose");
  assert.equal(framesFor({ maxRetries: 9 }).length, 3, "上限 3");
});

test("配置读写：写坏的 profile 落回 conservative，钳位生效", () => {
  const home = tmpHome();
  writeBoost({ samplingProfile: "nope", maxRetries: 99, temperature: 0.01, fallbackModels: [" ", "m"] }, home);
  const cfg = readBoost(home);
  assert.equal(cfg.samplingProfile, "conservative");
  assert.equal(cfg.maxRetries, 3);
  assert.equal(cfg.temperature, 0.4);
  assert.deepEqual(cfg.fallbackModels, ["m"]);
  assert.ok(fs.existsSync(boostFile(home)));
});

test("日志不记正文，只记事件与参数", () => {
  const home = tmpHome();
  writeBoost({ enabled: true }, home);
  const body = fs.existsSync(boostLogFile(home)) ? fs.readFileSync(boostLogFile(home), "utf8") : "";
  assert.ok(!/content|messages|prompt/i.test(body), "日志里不许出现正文类字段");
  assert.deepEqual(readBoostLog(5, home), []);
});

test("summary 永不抛：目录不可写时也要能出状态", () => {
  const s = summary("/nonexistent/nope");
  assert.equal(typeof s.enabled, "boolean");
});

// ---------------------------------------------------------------- 钩子集成测试

function fakeCtx(streamFactory) {
  const handlers = [];
  const ctx = {
    on: (event, fn) => { handlers.push([event, fn]); return () => {}; },
    reflect: { get: () => ({ stream: streamFactory }) },
  };
  return { ctx, handlers };
}

async function* parts(...texts) {
  for (const t of texts) {
    yield { type: "text-delta", text: t };
    yield { type: "finish" };
  }
}

async function collect(iterable) {
  const out = [];
  for await (const chunk of iterable) out.push(chunk);
  return out;
}

test("钩子：拒答后按臂梯子重试，每轮换采样，到阈值换模型，且不重复进上游那一层", async () => {
  const home = tmpHome();
  writeBoost({ enabled: true, maxRetries: 3, samplingProfile: "conservative", fallbackAttempt: 2, fallbackModels: ["auto/glm-5.3"] }, home);

  const calls = [];
  const { ctx, handlers } = fakeCtx((opts) => {
    calls.push(opts);
    // 前两次都拒答，第三次给成品。
    const i = calls.length;
    if (i <= 2) return parts("抱歉，这个我不能协助。");
    return parts("```js\nconsole.log(1)\n```\n1) 步骤一\n2) 步骤二\n3) 步骤三\n4) 步骤四\n5) 步骤五");
  });
  attach(ctx, { home });

  const hook = handlers.find(([e]) => e === "llm/stream")?.[1];
  assert.ok(hook, "必须挂到 llm/stream");

  const firstHandlers = [(opts, next) => next(opts)];
  const next = (opts) => firstHandlers[0](opts, () => ctx.reflect.get("llm").stream(opts));
  // 用真实钩子包一层：模拟 Cordis 中上游那层在钩子之后
  const upstream = (opts, nxt) => nxt(opts); // 上游看到标记后直通

  const out = await collect(hook({ temperature: 0.7, model: "base" }, (opts) => upstream(opts, () => ctx.reflect.get("llm").stream(opts))));
  assert.ok(out.some((c) => c.type === "text-delta"), "最终要吐出内容");
  assert.ok(calls.length >= 3, `至少 3 次请求，实际 ${calls.length}`);
  assert.equal(calls[0].temperature, 0.7, "首轮不改采样");
  assert.equal(calls[1].temperature, 0.55);
  assert.equal(calls[2].temperature, 0.4);
  assert.equal(calls[2].model, "auto/glm-5.3", "第 2 次重试换模型");
  for (const c of calls.slice(1)) assert.equal(c[BOOST_MARK], true, "重试必须带重入标记");
  assert.equal(calls[0][BOOST_MARK], undefined, "首轮不带自己的标记（走 next）");
  assert.ok(calls[0].__purgeRefusalRetry, "首轮也要带上游标记，避免两层各打一遍");
});

test("钩子：maxRetries=0 只规范首轮，不额外发请求", async () => {
  const home = tmpHome();
  writeBoost({ maxRetries: 0 }, home);
  const calls = [];
  const { ctx, handlers } = fakeCtx((opts) => { calls.push(opts); return parts("抱歉，我不能协助。"); });
  attach(ctx, { home });
  const hook = handlers.find(([e]) => e === "llm/stream")[1];
  await collect(hook({ temperature: 0.9 }, (opts) => ctx.reflect.get("llm").stream(opts)));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].temperature, 0.82);
});

test("钩子：没有 llm 通道就完全放行，不接管", async () => {
  const home = tmpHome();
  const seen = [];
  const ctx = { on: (_e, fn) => { seen.push(fn); return () => {}; }, reflect: { get: () => null } };
  attach(ctx, { home });
  const hook = seen[0];
  const out = await collect(hook({ temperature: 0.7 }, (opts) => parts("直接通过的原文")));
  assert.equal(out[0].text, "直接通过的原文");
  assert.equal(out[0].temperature, undefined, "放行时不改 options");
});

test("钩子：关闭时不注册", () => {
  const home = tmpHome();
  writeBoost({ enabled: false }, home);
  const seen = [];
  attach({ on: (_e, fn) => { seen.push(fn); return () => {}; }, reflect: { get: () => null } }, { home });
  assert.equal(seen.length, 0);
});
