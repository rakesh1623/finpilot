import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { verifySummary } from '../../backend/scripts/security-gate.mjs';

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
const minimum = 26;
const suites = ['tests/performance-contract.test.mjs', 'tests/performance-runtime.test.mjs'];
const args = ['--experimental-strip-types', '--test', '--test-timeout=30000', '--test-reporter=tap', ...suites];

try {
    for (const suite of suites) {
        if (!existsSync(join(frontend, suite))) throw new Error(`Required frontend suite missing: ${suite}`);
    }
    const child = spawn(process.execPath, args, { cwd: frontend, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    let tail = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
        process.stdout.write(chunk);
        tail = (tail + chunk).slice(-16384);
    });
    const result = await new Promise((ok, fail) => {
        child.once('error', fail);
        child.once('close', (code, signal) => ok({ code, signal }));
    });
    if (result.code !== 0 || result.signal) throw new Error('Frontend regression tests did not exit successfully');
    const count = verifySummary(tail, minimum);
    console.log(`FRONTEND TEST GATE PASSED: ${count} tests; no failed, skipped, cancelled or TODO tests.`);
} catch (error) {
    console.error(`Frontend gate failed: ${error.message}`);
    process.exitCode = 1;
}
