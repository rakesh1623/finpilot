import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { childEnvironment } from '../scripts/security-gate.mjs';
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
test('liveness bypasses admission only after logger, helmet, CORS and no-store; readiness and metrics remain limited', () => {
    const app = source('app.ts');
    assert.match(app, /app\.use\(createRequestLogger\(\)\);[\s\S]*app\.use\(helmet\(\)\);[\s\S]*app\.use\(cors\([\s\S]*res\.setHeader\("Cache-Control", "no-store"\);[\s\S]*app\.get\("\/api\/v1\/health\/live", monitoring\.live\);[\s\S]*app\.use\("\/api\/v1", apiProtection\.ip, apiProtection\.global\);[\s\S]*app\.get\("\/api\/v1\/health\/ready", monitoring\.ready\);[\s\S]*app\.get\("\/api\/v1\/health\/metrics", monitoring\.metrics\);/);
    assert.match(app, /app\.get\("\/api\/v1\/health", \(req, res\) => \{[\s\S]*message: "FinPilot API is running"/);
});
test('readiness checks real Prisma with a constant SELECT and separate monitoring credential', () => {
    assert.match(source('app.ts'), /createMonitoringHandlers\(\s*createReadinessProbe\(\(\) => prisma\.\$queryRaw`SELECT 1`\),\s*process\.env\.FINPILOT_MONITORING_TOKEN/);
    assert.doesNotMatch(source('lib/monitoring.ts'), /openai|authenticate|JWT_SECRET|DATABASE_URL/);
});
test('test runner explicitly disables inherited monitoring credentials', () => {
    for (const url of [undefined, 'postgresql://fixture:fixture@ep-test.example.invalid/finpilot']) {
        const env = childEnvironment({ FINPILOT_MONITORING_TOKEN: 'private-token', finpilot_monitoring_token: 'other-token', DOTENV_CONFIG_OVERRIDE: 'true' }, url, 'empty.env');
        assert.equal(env.FINPILOT_MONITORING_TOKEN, ''); assert.equal(env.finpilot_monitoring_token, undefined); assert.equal(env.DOTENV_CONFIG_OVERRIDE, undefined);
    }
});
