import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { AppError } from "../src/utils/AppError.js";
import { AI_DEADLINES, checkAIActive, providerError, withAIDeadline, withProviderCall, withClientCancellation } from "../src/lib/ai-request.js";

const status = (code: number) => (e: unknown) => e instanceof AppError && e.statusCode === code;
const active = () => new AbortController().signal;
function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(r => { resolve = r; });
    return { promise, resolve };
}
function untilAbort(signal: AbortSignal) {
    return new Promise<void>(resolve => {
        if (signal.aborted) resolve();
        else signal.addEventListener("abort", () => resolve(), { once: true });
    });
}
class FakeResponse extends EventEmitter {
    destroyed = false;
    writableEnded = false;
    disconnect() { this.destroyed = true; this.emit("close"); }
}

test("deadline defaults are bounded and provider deadline is shorter than request deadlines", () => {
    assert.deepEqual(AI_DEADLINES, { copilotMs: 120000, receiptMs: 60000, providerMs: 30000 });
});
test("successful work returns its original result", async () => {
    const value = { answer: "synthetic" };
    assert.equal(await withAIDeadline(1000, undefined, async signal => { checkAIActive(signal); return value; }), value);
});
test("invalid deadline rejected before work", async () => {
    for (const ms of [0, -1, NaN, Infinity, 1.5, 2147483648]) await assert.rejects(withAIDeadline(ms, undefined, async () => assert.fail()), RangeError);
});
test("pre-cancelled parent prevents provider work", async () => {
    const c = new AbortController(); c.abort("private reason");
    await assert.rejects(withProviderCall(c.signal, async () => assert.fail()), status(499));
});
test("pre-expired parent reports timeout", async () => {
    const c = new AbortController(); c.abort(new DOMException("private", "TimeoutError"));
    await assert.rejects(withAIDeadline(1000, c.signal, async () => assert.fail()), status(504));
});
test("parent cancellation reaches in-flight provider", async () => {
    const c = new AbortController(); let observed = false;
    const pending = withProviderCall(c.signal, async signal => { await untilAbort(signal); observed = signal.aborted; return "late"; });
    c.abort(); await assert.rejects(pending, status(499)); assert.ok(observed);
});
test("overall deadline aborts provider even when per-call deadline is longer", async () => {
    await assert.rejects(withAIDeadline(10, undefined, signal => withProviderCall(signal, async providerSignal => { await untilAbort(providerSignal); return "late"; }, 1000)), status(504));
});
test("provider deadline covers body consumption, not just headers", async () => {
    let headers = false;
    await assert.rejects(withProviderCall(active(), async signal => { headers = true; await untilAbort(signal); return "late stream"; }, 10), status(504));
    assert.ok(headers);
});
test("deadline does not release work while non-cooperative operation is still running", async () => {
    const release = deferred(); const expired = deferred(); let settled = false;
    const pending = withAIDeadline(10, undefined, async signal => { await untilAbort(signal); expired.resolve(); await release.promise; });
    const checked = assert.rejects(pending, status(504)).then(() => { settled = true; });
    await expired.promise; await Promise.resolve(); assert.equal(settled, false);
    release.resolve(); await checked; assert.ok(settled);
});
test("local application errors outside provider are preserved", async () => {
    const error = new AppError(404, "Conversation not found");
    await assert.rejects(withAIDeadline(1000, undefined, async () => { throw error; }), e => e === error);
});
test("local stream protocol errors are preserved", async () => {
    const error = new AppError(502, "AI stream ended unexpectedly");
    await assert.rejects(withProviderCall(active(), async () => { throw error; }), e => e === error);
});
for (const [name, error, expected] of [
    ["provider rate limit", { status: 429 }, 503],
    ["provider server failure", { status: 500 }, 503],
    ["provider unavailable", { status: 503 }, 503],
    ["connection failure", { name: "APIConnectionError" }, 503],
    ["provider timeout", { name: "APIConnectionTimeoutError" }, 504],
    ["provider HTTP timeout", { status: 408 }, 504],
    ["invalid provider credentials", { status: 401 }, 502],
    ["provider bad request", { status: 400 }, 502],
    ["unknown SDK failure", {}, 502],
] as const) {
    test(`${name}: safe error and no retry`, async () => {
        let calls = 0;
        const upstream = { ...error, message: "private prompt sk-secret", headers: { authorization: "secret" } };
        await assert.rejects(withProviderCall(active(), async () => { calls++; throw upstream; }), e => status(expected)(e) && !String(e).includes("secret") && !String(e).includes("private"));
        assert.equal(calls, 1);
    });
}
test("primitive upstream errors are sanitized", () => { assert.equal(providerError("private prompt").statusCode, 502); assert.ok(!providerError("private prompt").message.includes("private")); });
test("already closed response prevents work", async () => {
    const res = new FakeResponse(); res.disconnect();
    assert.equal(await withClientCancellation(res, async () => assert.fail()), undefined);
    assert.equal(res.listenerCount("close"), 0);
});
test("response close propagates cancellation and removes listener", async () => {
    const res = new FakeResponse(); let observed = false;
    const pending = withClientCancellation(res, async signal => { await untilAbort(signal); observed = signal.aborted; checkAIActive(signal); });
    res.disconnect(); assert.equal(await pending, undefined); assert.ok(observed); assert.equal(res.listenerCount("close"), 0);
});
test("client disconnect does not release pending work", async () => {
    const res = new FakeResponse(); const release = deferred(); let settled = false;
    const pending = withClientCancellation(res, async () => { await release.promise; }).then(() => { settled = true; });
    res.disconnect(); await Promise.resolve(); assert.equal(settled, false);
    release.resolve(); await pending; assert.equal(res.listenerCount("close"), 0);
});
test("live response success cleans up close listener", async () => {
    const res = new FakeResponse(); assert.equal(await withClientCancellation(res, async () => 42), 42); assert.equal(res.listenerCount("close"), 0);
});
test("live response failure propagates and cleans up listener", async () => {
    const res = new FakeResponse(); const error = new AppError(502, "safe");
    await assert.rejects(withClientCancellation(res, async () => { throw error; }), e => e === error); assert.equal(res.listenerCount("close"), 0);
});
