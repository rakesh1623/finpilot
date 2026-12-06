import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
test('HTTP and AI instrumentation record metrics independently of log sinks', () => {
    assert.match(source('utils/privacy-log.ts'), /metrics = operationalMetrics[\s\S]*if \(logged\) return;[\s\S]*metrics\.recordHttp\(event\);[\s\S]*sink\(event\)/);
    const meter = source('lib/ai-usage-meter.ts');
    assert.match(meter, /metrics = operationalMetrics[\s\S]*checkAIActive\(signal\);[\s\S]*budget\.reserve\(userId, kind, model\)[\s\S]*metrics\.recordAIAdmissionDenial\(kind, error\.statusCode\)[\s\S]*throw error/);
    assert.match(meter, /finally \{[\s\S]*settle\(usage\)[\s\S]*metrics\.recordAIUsage\(event\);[\s\S]*sink\(event\)/);
});
test('reporter starts only after listening and stops on close; app imports no reporter', () => {
    assert.match(source('server.ts'), /server\.listen\(env\.PORT, \(\) => \{\s*const stopMetrics = startMetricsReporting\(\);\s*server\.once\("close", stopMetrics\)/);
    assert.doesNotMatch(source('app.ts'), /startMetricsReporting|operationalMetrics/);
    assert.match(source('lib/operational-metrics.ts'), /timer\.unref\(\);\s*return \(\) => clearInterval\(timer\)/);
});
