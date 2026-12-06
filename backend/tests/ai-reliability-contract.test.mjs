import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
test('SDK automatic retries disabled', () => assert.match(source('lib/openai.ts'), /maxRetries:\s*0\b/));
test('JSON chat passes client cancellation, overall deadline and provider signal', () => {
    const controller = source('modules/ai/ai.controller.ts');
    const service = source('modules/ai/ai.service.ts');
    assert.match(controller, /withClientCancellation\(res, async signal =>/);
    assert.match(controller, /askFinancialCopilot\(req\.user!\.userId, message, conversationId, signal\)/);
    assert.match(service, /withAIDeadline\(AI_DEADLINES\.copilotMs, parent/);
    assert.match(service, /history, message, signal,/);
    assert.match(service, /withProviderCall\(signal, providerSignal => meter\.run\(providerSignal, async recordUsage =>/);
    assert.match(service, /\}, \{ signal: providerSignal \}\)/);
    assert.match(service, /checkAIActive\(signal\);\s*const conversation = await saveConversationExchange/);
});
test('SSE validates ownership before headers and uses same overall deadline', () => {
    const s = source('modules/ai/ai.controller.ts').split('export async function streamChat')[1];
    assert.match(s, /withClientCancellation\(res, async clientSignal =>/);
    assert.match(s, /withAIDeadline\(AI_DEADLINES\.copilotMs, clientSignal/);
    assert.match(s, /await getConversationContext[\s\S]*checkAIActive\(signal\);\s*sse = createSSEStream/);
    assert.match(s, /if \(!sse\) throw error/);
    assert.match(s, /finally\s*\{\s*sse\?\.close\(\)/);
});
test('SSE provider deadline encloses stream consumption and no automatic fallback', () => {
    const s = source('modules/ai/ai.streaming.service.ts');
    assert.match(s, /withProviderCall\(signal, providerSignal => meter\.run\(providerSignal, async recordUsage =>[\s\S]*signal: providerSignal[\s\S]*return consumeCopilotStream\(stream, providerSignal, recordUsage,/);
    const consumer = source('modules/ai/copilot-stream.ts');
    assert.match(consumer, /for await \(const raw of stream\)/);
    assert.match(consumer, /checkAIActive\(signal\)/);
    assert.match(s, /checkAIActive\(signal\);\s*const conversation = await saveConversationExchange[\s\S]*checkAIActive\(signal\);\s*send\("done"/);
    assert.equal((s.match(/openai\.responses\.create\(/g) || []).length, 1);
});
test('receipt deadline includes image work, deduplication, extraction and persistence', () => {
    const controller = source('modules/receipts/receipt.controller.ts');
    const s = source('modules/receipts/receipt.service.ts');
    const extraction = source('modules/receipts/receipt.extraction.ts');
    assert.match(controller, /withClientCancellation\(res, async signal =>/);
    assert.match(controller, /file\.buffer, signal/);
    assert.match(s, /withAIDeadline\(AI_DEADLINES\.receiptMs, parent/);
    assert.match(s, /if \(existing\)[\s\S]*extractReceiptData\(\s*userId, image\.buffer, signal/);
    assert.match(s, /checkAIActive\(signal\);\s*const receipt = await prisma\.receiptScan\.create/);
    assert.match(extraction, /withProviderCall\(signal, providerSignal => meter\.run\(providerSignal, async recordUsage =>[\s\S]*openai\.responses\.parse/);
    assert.match(extraction, /\}, \{ signal: providerSignal \}\)/);
    assert.match(extraction, /validateReceiptModelOutput\(response\.status, response\.output_parsed\)/);
});
