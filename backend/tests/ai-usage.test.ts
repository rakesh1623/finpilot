import { test } from "node:test";
import assert from "node:assert/strict";
import { AIUsageBudget, RESERVATION, estimateMicrousd, parseProviderUsage, readUsagePolicy, type UsagePolicy } from "../src/lib/ai-usage-policy.js";
import { createUsageMeter, type UsageEvent } from "../src/lib/ai-usage-meter.js";
import { withProviderCall } from "../src/lib/ai-request.js";
import { AppError } from "../src/utils/AppError.js";

const rates = { input: 400_000n, output: 1_600_000n };
const raw = { input_tokens: 1000, output_tokens: 500, total_tokens: 1500, input_tokens_details: { cached_tokens: 200 } };
const reported = parseProviderUsage(raw)!;
const config = { FINPILOT_AI_PRICING_JSON: JSON.stringify({ model: { inputUsdPerMillion: "0.4", outputUsdPerMillion: "1.6" } }) };
const reserveChat = estimateMicrousd(RESERVATION.copilot_json, rates);
const reserveReceipt = estimateMicrousd(RESERVATION.receipt, rates);
const policy = (userDaily = 1_000_000n, globalDaily = 10_000_000n): UsagePolicy => ({ rates: new Map([["model", rates]]), userDaily, globalDaily });
const status = (code: number) => (e: unknown) => e instanceof AppError && e.statusCode === code;
const active = () => new AbortController().signal;

test("explicit decimal model rates and daily budgets are exact", () => {
    const p = readUsagePolicy({ ...config, FINPILOT_AI_USER_DAILY_USD: "0.123456", FINPILOT_AI_GLOBAL_DAILY_USD: "2" }, ["model", "model"]);
    assert.deepEqual(p.rates.get("model"), rates); assert.equal(p.userDaily, 123456n); assert.equal(p.globalDaily, 2000000n);
});
test("non-test startup requires explicit pricing without echoing config", () => {
    assert.throws(() => readUsagePolicy({}, ["model"]), /Invalid FinPilot AI usage configuration/);
    assert.throws(() => readUsagePolicy({ FINPILOT_AI_PRICING_JSON: "private-value" }, ["model"]), e => e instanceof Error && !e.message.includes("private-value"));
});
test("test fallback is synthetic and covers both model names", () => {
    const p = readUsagePolicy({ NODE_ENV: "test" }, ["model", "vision"]);
    assert.deepEqual(p.rates.get("model"), rates); assert.deepEqual(p.rates.get("vision"), rates);
});
test("pricing must cover exactly the configured models", () => {
    assert.throws(() => readUsagePolicy(config, ["model", "vision"]));
    assert.throws(() => readUsagePolicy(config, ["other"]));
    assert.throws(() => readUsagePolicy(config, ["invalid model name"]));
});
test("invalid rate values and extra properties fail closed", () => {
    for (const input of [0.4, "0", "-1", "1e-2", "0.0000001", "10001", null]) {
        assert.throws(() => readUsagePolicy({ FINPILOT_AI_PRICING_JSON: JSON.stringify({ model: { inputUsdPerMillion: input, outputUsdPerMillion: "1" } }) }, ["model"]));
    }
    assert.throws(() => readUsagePolicy({ FINPILOT_AI_PRICING_JSON: '{"model":{"inputUsdPerMillion":"1","outputUsdPerMillion":"1","extra":true}}' }, ["model"]));
});
test("invalid daily budgets and user above global fail closed", () => {
    for (const value of ["0", "-1", "NaN", "1e2", "11", "0.0000001"]) assert.throws(() => readUsagePolicy({ ...config, FINPILOT_AI_USER_DAILY_USD: value }, ["model"]));
});
test("usage parser preserves reported tokens and cached subset", () => assert.deepEqual(reported, { input: 1000, output: 500, cached: 200 }));
test("missing or malformed usage never becomes free usage", () => {
    for (const value of [null, undefined, {}, [], { ...raw, input_tokens: 0 }, { ...raw, output_tokens: -1 }, { ...raw, output_tokens: 0.5 }, { ...raw, total_tokens: 2 }, { ...raw, input_tokens: "1000" }, { ...raw, input_tokens: Number.MAX_SAFE_INTEGER + 1 }]) assert.equal(parseProviderUsage(value), null);
});
test("missing or impossible cached count is unknown, not a discount", () => {
    for (const value of [undefined, { cached_tokens: 1001 }, { cached_tokens: -1 }]) assert.deepEqual(parseProviderUsage({ ...raw, input_tokens_details: value }), { input: 1000, output: 500, cached: null });
});
test("cost uses integer microdollars, rounds up and does not double-count reasoning", () => {
    assert.equal(estimateMicrousd(reported, rates), 1200n);
    assert.equal(estimateMicrousd({ input: 1, output: 0 }, rates), 1n);
    assert.equal(estimateMicrousd(parseProviderUsage({ ...raw, output_tokens_details: { reasoning_tokens: 100 } })!, rates), 1200n);
    assert.equal(estimateMicrousd({ input: Number.MAX_SAFE_INTEGER, output: 0 }, { input: 10_000_000_000n, output: 1n }), BigInt(Number.MAX_SAFE_INTEGER) * 10000n);
});
test("reservation matches configured rates and output caps", () => {
    assert.equal(reserveChat, 106778n); assert.equal(reserveReceipt, 15508n);
});
test("concurrent reservation blocks a second call from using the same user headroom", () => {
    const b = new AIUsageBudget(policy(reserveChat, reserveChat * 2n));
    b.reserve("a", "copilot_json", "model");
    assert.throws(() => b.reserve("a", "copilot_stream", "model"), status(429));
    assert.doesNotThrow(() => b.reserve("b", "copilot_stream", "model"));
});
test("global reservation is shared across users and feature types", () => {
    const b = new AIUsageBudget(policy(reserveChat, reserveChat));
    b.reserve("a", "copilot_json", "model");
    assert.throws(() => b.reserve("b", "receipt", "model"), status(503));
});
test("successful usage returns unused headroom and records actual estimate", () => {
    const b = new AIUsageBudget(policy(reserveChat + 1200n));
    const settle = b.reserve("a", "copilot_json", "model");
    const result = settle(reported); assert.equal(result.estimatedCostMicrousd, "1200"); assert.equal(result.budgetChargeMicrousd, "1200");
    assert.doesNotThrow(() => b.reserve("a", "copilot_stream", "model"));
});
test("unknown usage retains the full reservation", () => {
    const b = new AIUsageBudget(policy(reserveChat));
    const r = b.reserve("a", "copilot_json", "model")(null);
    assert.equal(r.estimatedCostMicrousd, null); assert.equal(r.budgetChargeMicrousd, reserveChat.toString());
    assert.throws(() => b.reserve("a", "receipt", "model"), status(429));
});
test("settlement is idempotent and cannot refund twice", () => {
    const b = new AIUsageBudget(policy(reserveChat + 1200n));
    const settle = b.reserve("a", "copilot_json", "model");
    const first = settle(reported); assert.equal(settle(null), first);
    b.reserve("a", "copilot_json", "model"); assert.throws(() => b.reserve("a", "receipt", "model"), status(429));
});
test("reported usage above reservation is charged and blocks later calls", () => {
    const b = new AIUsageBudget(policy(reserveChat));
    const r = b.reserve("a", "copilot_json", "model")({ input: 1_000_000, output: 1200, cached: null });
    assert.equal(r.reservationExceeded, true); assert.equal(r.budgetChargeMicrousd, "401920");
    assert.throws(() => b.reserve("a", "receipt", "model"), status(429));
});
test("UTC rollover isolates settlement of previous-day work", () => {
    let now = Date.parse("2026-12-05T23:59:59Z");
    const b = new AIUsageBudget(policy(reserveChat), () => now);
    const old = b.reserve("a", "copilot_json", "model"); now += 2000;
    const current = b.reserve("a", "copilot_json", "model");
    assert.equal(old(reported).utcDay, "2026-12-05");
    assert.throws(() => b.reserve("a", "receipt", "model"), status(429));
    assert.equal(current(null).utcDay, "2026-12-06");
});
test("backward clock cannot reset budget", () => {
    let now = Date.parse("2026-12-06T00:00:00Z");
    const b = new AIUsageBudget(policy(reserveChat), () => now); b.reserve("a", "copilot_json", "model"); now -= 1000;
    assert.throws(() => b.reserve("a", "receipt", "model"), status(429));
});
test("bounded user map rejects new keys rather than evicting live charges", () => {
    const b = new AIUsageBudget(policy(), Date.now, 1); b.reserve("a", "receipt", "model")(reported);
    assert.throws(() => b.reserve("b", "receipt", "model"), status(503)); assert.doesNotThrow(() => b.reserve("a", "receipt", "model"));
});
test("unconfigured model cannot reserve", () => assert.throws(() => new AIUsageBudget(policy()).reserve("a", "receipt", "other"), status(503)));
test("meter correlates rounds without logging user IDs, prompts or provider payload", async () => {
    const events: UsageEvent[] = []; const m = createUsageMeter(new AIUsageBudget(policy()), "private-user-id", "copilot_json", "model", e => events.push(e));
    for (let i = 0; i < 2; i++) assert.equal(await m.run(active(), async record => { record({ ...raw, secret: "private-provider-payload" }); return "private-answer"; }), "private-answer");
    assert.equal(events.length, 2); assert.equal(events[0].operationId, events[1].operationId); assert.deepEqual(events.map(e => e.round), [1, 2]);
    assert.equal(events[0].inputTokens, 1000); assert.equal(events[0].usageSource, "reported"); assert.equal(events[0].estimatedCostMicrousd, "1200");
    assert.ok(!JSON.stringify(events).includes("private-"));
});
test("budget denial never invokes the provider callback, including through reliability wrapper", async () => {
    const b = new AIUsageBudget(policy(reserveChat)); const m = createUsageMeter(b, "a", "copilot_json", "model", () => {});
    await m.run(active(), async () => {}); let calls = 0;
    await assert.rejects(withProviderCall(active(), s => m.run(s, async () => { calls++; })), status(429)); assert.equal(calls, 0);
});
test("pre-aborted request never reserves or logs", async () => {
    const b = new AIUsageBudget(policy(reserveChat)); const events: UsageEvent[] = []; const m = createUsageMeter(b, "a", "copilot_stream", "model", e => events.push(e));
    const c = new AbortController(); c.abort(); await assert.rejects(m.run(c.signal, async () => assert.fail()), status(499)); assert.equal(events.length, 0);
    assert.doesNotThrow(() => b.reserve("a", "copilot_json", "model"));
});
test("provider failure without usage retains charge and does not leak error", async () => {
    const events: UsageEvent[] = []; const m = createUsageMeter(new AIUsageBudget(policy()), "a", "receipt", "model", e => events.push(e));
    await assert.rejects(m.run(active(), async () => { throw new Error("private-error"); }), /private-error/);
    assert.equal(events[0].result, "threw"); assert.equal(events[0].usageSource, "reservation"); assert.equal(events[0].budgetChargeMicrousd, reserveReceipt.toString()); assert.ok(!JSON.stringify(events).includes("private-error"));
});
test("reported terminal usage survives subsequent failure", async () => {
    const events: UsageEvent[] = []; const m = createUsageMeter(new AIUsageBudget(policy()), "a", "copilot_stream", "model", e => events.push(e));
    await assert.rejects(m.run(active(), async record => { record(raw); throw new AppError(502, "Incomplete"); }), status(502));
    assert.equal(events[0].usageSource, "reported"); assert.equal(events[0].budgetChargeMicrousd, "1200"); assert.equal(events[0].result, "threw");
});
test("logging failure does not change the provider result or refund charge", async () => {
    const b = new AIUsageBudget(policy(reserveChat)); const m = createUsageMeter(b, "a", "copilot_json", "model", () => { throw Error("sink unavailable"); });
    assert.equal(await m.run(active(), async () => "answer"), "answer"); assert.throws(() => b.reserve("a", "receipt", "model"), status(429));
});
