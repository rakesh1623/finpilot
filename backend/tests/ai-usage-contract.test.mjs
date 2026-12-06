import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { childEnvironment } from '../scripts/security-gate.mjs';
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
test('one shared budget for both chat transports and receipt extraction', () => {
    const s = source('lib/ai-usage.ts');
    assert.equal((s.match(/new AIUsageBudget\(/g) || []).length, 1);
    assert.match(s, /readUsagePolicy\(process.env, \[env.OPENAI_MODEL, env.OPENAI_VISION_MODEL\]\)/);
    assert.match(s, /createUsageMeter\(budget, userId, kind, model\)/);
});
test('JSON meters each provider round before response validation', () => {
    const s = source('modules/ai/ai.service.ts');
    assert.match(s, /meterAIRequest\(userId, "copilot_json"\)/);
    assert.match(s, /requestRound:[\s\S]*meter\.run\(providerSignal, async recordUsage =>[\s\S]*openai\.responses\.create\([\s\S]*recordUsage\(response.usage\);\s*return/);
    assert.match(s, /max_output_tokens: 1200/);
});
test('SSE accounts for completed, failed and incomplete responses before cancellation check', () => {
    const s = source('modules/ai/ai.streaming.service.ts');
    assert.match(s, /meterAIRequest\(userId, "copilot_stream"\)/);
    assert.match(s, /meter\.run\(providerSignal, async recordUsage =>[\s\S]*openai\.responses\.create\([\s\S]*return consumeCopilotStream\(stream, providerSignal, recordUsage,/);
    const consumer = source('modules/ai/copilot-stream.ts');
    assert.match(consumer, /event.type === "response.completed" \|\| event.type === "response.failed" \|\| event.type === "response.incomplete"/);
    assert.match(consumer, /if \(terminal\) recordUsage\(response\?\.usage\);\s*checkAIActive\(signal\)/);
    assert.match(s, /max_output_tokens: 1200/);
});
test('receipt uses authenticated owner, dedup before model, usage before receipt validation', () => {
    const s = source('modules/receipts/receipt.service.ts'); const e = source('modules/receipts/receipt.extraction.ts');
    assert.match(s, /if \(existing\)[\s\S]*extractReceiptData\(\s*userId, image.buffer, signal/);
    assert.match(e, /meterAIRequest\(userId, "receipt"\)/);
    assert.match(e, /meter\.run\(providerSignal, async recordUsage =>[\s\S]*openai\.responses\.parse\([\s\S]*recordUsage\(response.usage\);[\s\S]*validateReceiptModelOutput/);
    assert.match(e, /max_output_tokens: 1500/);
});
test('test gate replaces inherited AI pricing and budgets with explicit synthetic values', () => {
    const s = readFileSync(new URL('../scripts/security-gate.mjs', import.meta.url), 'utf8');
    assert.match(s, /FINPILOT_\.\*/); assert.match(s, /NODE_ENV: 'test'/);
    const inherited = {
        FINPILOT_AI_PRICING_JSON: 'not-test-pricing',
        FINPILOT_AI_USER_DAILY_USD: '0.000001',
        FINPILOT_AI_GLOBAL_DAILY_USD: '0.000001',
        finpilot_ai_user_daily_usd: '0.000002',
        OPENAI_MODEL: 'not-test-model',
        OPENAI_VISION_MODEL: 'not-test-vision',
        DOTENV_CONFIG_OVERRIDE: 'true',
    };
    for (const databaseUrl of [undefined, 'postgresql://fixture:fixture@ep-test.example.invalid/finpilot']) {
        for (const parent of [{}, inherited]) {
            const e = childEnvironment(parent, databaseUrl, 'empty.env');
            assert.equal(e.NODE_ENV, 'test');
            assert.equal(e.OPENAI_MODEL, 'gpt-4.1-mini');
            assert.equal(e.OPENAI_VISION_MODEL, 'gpt-4.1-mini');
            assert.deepEqual(JSON.parse(e.FINPILOT_AI_PRICING_JSON), {
                'gpt-4.1-mini': { inputUsdPerMillion: '0.40', outputUsdPerMillion: '1.60' },
            });
            assert.equal(e.FINPILOT_AI_USER_DAILY_USD, '1.00');
            assert.equal(e.FINPILOT_AI_GLOBAL_DAILY_USD, '10.00');
            assert.equal(e.finpilot_ai_user_daily_usd, undefined);
            assert.equal(e.DOTENV_CONFIG_OVERRIDE, undefined);
            assert.equal(e.DOTENV_CONFIG_PATH, 'empty.env');
        }
    }
});
