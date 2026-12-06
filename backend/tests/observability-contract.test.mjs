import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
test('request logger precedes admission, body parsing and CORS; response ID exposed', () => {
    const app = source('app.ts');
    assert.match(app, /app\.use\(createRequestLogger\(\)\);[\s\S]*app\.use\(cors\([\s\S]*apiProtection\.ip, apiProtection\.global[\s\S]*app\.use\(express\.json/);
    assert.match(app, /exposedHeaders: \["Retry-After", "X-Request-Id"\]/);
    assert.doesNotMatch(app, /pinoHttp\(/);
});
test('SSE errors mark logical status before error event; post-header errors marked', () => {
    assert.match(source('modules/ai/ai.controller.ts'), /markRequestFailure\(error instanceof AppError \? error.statusCode : 500\);\s*sse.send\("error"/);
    assert.match(source('middleware/error.middleware.ts'), /if \(res.headersSent\) \{\s*markRequestFailure\(500\)/);
});
