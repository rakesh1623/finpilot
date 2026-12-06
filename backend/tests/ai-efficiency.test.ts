import { test } from "node:test";
import assert from "node:assert/strict";
import { AppError } from "../src/utils/AppError.js";
import { AI_LIMITS } from "../src/modules/ai/ai-security.js";
import { buildAIInstructions } from "../src/modules/ai/ai.instructions.js";
import { runCopilot, type ModelRound } from "../src/modules/ai/copilot-runner.js";
import { consumeCopilotStream } from "../src/modules/ai/copilot-stream.js";
import { withProviderCall } from "../src/lib/ai-request.js";
import { AIUsageBudget, readUsagePolicy } from "../src/lib/ai-usage-policy.js";
import { createUsageMeter, type UsageEvent } from "../src/lib/ai-usage-meter.js";

const status = (code: number) => (e: unknown) => e instanceof AppError && e.statusCode === code;
const active = () => new AbortController().signal;
const usage = { input_tokens: 100, output_tokens: 20, total_tokens: 120 };
const call = (id: string, args = '{"month":12,"year":2026}', name = "get_financial_overview") => ({ type: "function_call", name, call_id: id, arguments: args });
const round = (calls: unknown[] = [], text = ""): ModelRound => ({ status: "completed", calls, text });
const delta = (text: unknown) => ({ type: "response.output_text.delta", delta: text });
const terminal = (state = "completed", output: unknown = [], tokens: unknown = usage) => ({ type: `response.${state}`, response: { status: state, output, usage: tokens } });
async function* events(...items: unknown[]) { yield* items; }
function runner(rounds: ModelRound[], result: unknown = { total: "12.34" }) {
    const requests: boolean[] = [], queries: string[] = [];
    const emitted: string[] = [];
    return { requests, queries, emitted, run: () => runCopilot({ history: [], message: "Synthetic question",
        requestRound: async (_input, allowTools) => { requests.push(allowTools); const next = rounds.shift(); assert.ok(next); return next; },
        executeTool: async (name, args) => { queries.push(`${name}:${args}`); return result; },
        onEvent: event => emitted.push(event),
    }) };
}
function streamHarness(signal = active()) {
    const tokens: string[] = [], recorded: unknown[] = [];
    return { tokens, recorded, read: (stream: AsyncIterable<unknown>) => consumeCopilotStream(stream, signal, raw => recorded.push(raw), text => tokens.push(text)) };
}

test("compact prompt retains UTC date, all nine tools and financial/security boundaries", () => {
    const prompt = buildAIInstructions(new Date("2026-12-06T23:59:59Z"));
    assert.match(prompt, /UTC date: 2026-12-06/);
    assert.ok(Buffer.byteLength(prompt) <= 2800);
    for (const text of ["get_financial_overview", "get_category_spending", "get_budget_status", "compare_monthly_spending", "get_spending_trends", "search_transactions", "get_top_expenses", "get_budget_recommendations", "get_savings_analysis", "REGULAR", "untrusted data", "read-only", "financial_tool_data", "INR", "fresh", "never infer bank balances", "at most once per request"]) assert.ok(prompt.includes(text), text);
});
test("new call ID cannot repeat identical financial arguments", async () => {
    const h = runner([round([call("a")]), round([call("b")]), round([], "unreachable")]);
    await assert.rejects(h.run(), status(502)); assert.equal(h.requests.length, 2); assert.equal(h.queries.length, 1);
    assert.deepEqual(h.emitted, ["tool_start", "tool_end"]);
});
test("JSON property order and whitespace cannot evade duplicate guard", async () => {
    const h = runner([round([call("a")]), round([call("b", ' { "year": 2026, "month": 12 } ')])]);
    await assert.rejects(h.run(), status(502)); assert.equal(h.queries.length, 1);
});
test("different periods remain distinct and complete normally", async () => {
    const h = runner([round([call("a")]), round([call("b", '{"month":11,"year":2026}')]), round([], "Compared")]);
    assert.equal((await h.run()).answer, "Compared"); assert.equal(h.queries.length, 2);
});
test("different tool names with same arguments remain distinct", async () => {
    const h = runner([round([call("a")]), round([call("b", undefined, "get_budget_status")]), round([], "Budget")]);
    assert.equal((await h.run()).toolsUsed.length, 2); assert.equal(h.queries.length, 2);
});
test("invalid arguments can be corrected without being conflated with valid values", async () => {
    const h = runner([round([call("a", '{"month":"12","year":2026}')]), round([call("b")]), round([], "Corrected")], { error: "Invalid tool arguments" });
    assert.equal((await h.run()).answer, "Corrected"); assert.equal(h.queries.length, 2);
});
test("identical malformed arguments cannot cause repeated dispatch", async () => {
    const h = runner([round([call("a", "{")]), round([call("b", "{")])], { error: "Invalid tool arguments" });
    await assert.rejects(h.run(), status(502)); assert.equal(h.queries.length, 1);
});
test("duplicate protection is request-local; new requests retrieve fresh data", async () => {
    for (const amount of ["12.34", "56.78"]) {
        const h = runner([round([call("a")]), round([], amount)], { total: amount });
        assert.equal((await h.run()).answer, amount); assert.equal(h.queries.length, 1);
    }
});
test("valid stream joins deltas, retains tool calls and records terminal usage", async () => {
    const h = streamHarness(); const tool = call("a");
    assert.deepEqual(await h.read(events({ type: "response.created" }, delta("₹"), delta("12.34"), terminal("completed", [tool]))), round([tool], "₹12.34"));
    assert.deepEqual(h.tokens, ["₹", "12.34"]); assert.deepEqual(h.recorded, [usage]);
});
test("tool-only completed stream may contain no text deltas", async () => {
    const h = streamHarness(); assert.deepEqual(await h.read(events(terminal("completed", [call("a")]))), round([call("a")]));
    assert.equal(h.tokens.length, 0);
});
test("EOF without completion fails even after partial text", async () => {
    const h = streamHarness(); await assert.rejects(h.read(events(delta("partial"))), status(502)); assert.deepEqual(h.recorded, []);
});
for (const state of ["failed", "incomplete"]) test(`${state} stream records usage but never returns a completed round`, async () => {
    const h = streamHarness(); await assert.rejects(h.read(events(delta("partial"), terminal(state))), status(502)); assert.deepEqual(h.recorded, [usage]);
});
test("provider error event is sanitized", async () => {
    const h = streamHarness(); await assert.rejects(h.read(events({ type: "error", message: "private-provider-body" })), e => status(502)(e) && !(e as Error).message.includes("private-provider-body"));
});
test("duplicate terminal cannot overwrite the first reported usage", async () => {
    const h = streamHarness(); await assert.rejects(h.read(events(terminal(), terminal("completed", [], null))), status(502)); assert.deepEqual(h.recorded, [usage]);
});
test("text after terminal completion is rejected without forwarding it", async () => {
    const h = streamHarness(); await assert.rejects(h.read(events(delta("valid"), terminal(), delta("late"))), status(502)); assert.deepEqual(h.tokens, ["valid"]);
});
test("malformed events and non-string deltas fail safely", async () => {
    for (const raw of [null, [], {}, { type: 42 }, delta({ secret: "private" })]) await assert.rejects(streamHarness().read(events(raw)), status(502));
});
test("malformed completed response is rejected after accounting for available usage", async () => {
    for (const output of [null, {}, [null], [{ type: 42 }]]) {
        const h = streamHarness(); await assert.rejects(h.read(events(terminal("completed", output))), status(502)); assert.deepEqual(h.recorded, [usage]);
    }
    await assert.rejects(streamHarness().read(events({ type: "response.completed", response: { status: "incomplete", output: [], usage } })), status(502));
});
test("UTF-8 answer cap prevents oversized delta from reaching client", async () => {
    const h = streamHarness(); await assert.rejects(h.read(events(delta("₹".repeat(AI_LIMITS.answerBytes)))), status(502)); assert.deepEqual(h.tokens, []);
});
test("pre-aborted stream never starts iteration", async () => {
    const c = new AbortController(); c.abort();
    async function* never() { assert.fail("stream started"); yield terminal(); }
    await assert.rejects(streamHarness(c.signal).read(never()), status(499));
});
test("terminal usage is captured even if cancellation arrives before validation", async () => {
    const c = new AbortController(); const h = streamHarness(c.signal);
    async function* late() { c.abort(); yield terminal(); }
    await assert.rejects(h.read(late()), status(499)); assert.deepEqual(h.recorded, [usage]);
});
test("cancellation after terminal but before EOF prevents successful round", async () => {
    const c = new AbortController(); const h = streamHarness(c.signal);
    async function* late() { yield terminal(); c.abort(); }
    await assert.rejects(h.read(late()), status(499)); assert.deepEqual(h.recorded, [usage]);
});
function metered() {
    const policy = readUsagePolicy({ NODE_ENV: "test" }, ["synthetic-model"]);
    const budget = new AIUsageBudget(policy); const logs: UsageEvent[] = [];
    const meter = createUsageMeter(budget, "synthetic-owner", "copilot_stream", "synthetic-model", event => logs.push(event));
    return { logs, read: (stream: AsyncIterable<unknown>) => withProviderCall(active(), signal => meter.run(signal, record => consumeCopilotStream(stream, signal, record, () => {}))) };
}
test("real meter charges reported usage when terminal stream fails", async () => {
    const h = metered(); await assert.rejects(h.read(events(terminal("failed"))), status(502));
    assert.equal(h.logs.length, 1); assert.equal(h.logs[0].usageSource, "reported"); assert.equal(h.logs[0].result, "threw"); assert.equal(h.logs[0].budgetChargeMicrousd, "72");
});
test("real meter retains reservation when stream ends without usage", async () => {
    const h = metered(); await assert.rejects(h.read(events(delta("partial"))), status(502));
    assert.equal(h.logs.length, 1); assert.equal(h.logs[0].usageSource, "reservation"); assert.equal(h.logs[0].budgetChargeMicrousd, h.logs[0].reservationMicrousd);
});
test("real provider wrapper sanitizes stream iterator failures without retry", async () => {
    const h = metered(); let starts = 0;
    async function* broken() { starts++; yield delta("partial"); throw { status: 429, message: "private-provider-body" }; }
    await assert.rejects(h.read(broken()), e => status(503)(e) && !(e as Error).message.includes("private-provider-body")); assert.equal(starts, 1); assert.equal(h.logs.length, 1);
});
test("budget denial prevents stream callback and any provider invocation", async () => {
    const policy = readUsagePolicy({ NODE_ENV: "test", FINPILOT_AI_USER_DAILY_USD: "0.000001" }, ["synthetic-model"]);
    const logs: UsageEvent[] = [];
    const meter = createUsageMeter(new AIUsageBudget(policy), "synthetic-owner", "copilot_stream", "synthetic-model", e => logs.push(e));
    await assert.rejects(withProviderCall(active(), signal => meter.run(signal, async () => assert.fail("provider invoked"))), status(429));
    assert.equal(logs.length, 0);
});
test("provider deadline includes actual stream iteration and retains unknown usage charge", async () => {
    const policy = readUsagePolicy({ NODE_ENV: "test" }, ["synthetic-model"]);
    const logs: UsageEvent[] = [];
    const meter = createUsageMeter(new AIUsageBudget(policy), "synthetic-owner", "copilot_stream", "synthetic-model", e => logs.push(e));
    await assert.rejects(withProviderCall(active(), signal => meter.run(signal, record => {
        async function* stalled() {
            if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
            yield delta("late");
        }
        return consumeCopilotStream(stalled(), signal, record, () => assert.fail("late token emitted"));
    }), 10), status(504));
    assert.equal(logs.length, 1); assert.equal(logs[0].usageSource, "reservation");
});
