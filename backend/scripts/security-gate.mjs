import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Minimum baseline, not a fixed ceiling. New *.test.ts/mjs files are included.
export const UNIT_MIN = 715;
export const DB_MIN = 120;
const requiredUnit = [
    'reconciliation-policy', 'source-integrity', 'statement-integrity-contract',
    'fallback-duplicate', 'row-consistency', 'financial-math', 'financial-summary',
    'auth-policy', 'auth-contract', 'authorization-contract', 'api-protection',
    'api-protection.http', 'upload-policy', 'upload-security.http', 'document-security',
    'ai-security', 'ai-security-contract',
].map(name => `${name}.test.ts`).concat('security-gate.test.mjs', 'performance-policy.test.mjs', 'performance-gate.test.mjs', 'ai-reliability.test.ts', 'ai-reliability-contract.test.mjs', 'ai-usage.test.ts', 'ai-usage-contract.test.mjs', 'ai-efficiency.test.ts', 'observability.test.ts', 'observability-contract.test.mjs', 'operational-metrics.test.ts', 'operational-metrics-contract.test.mjs', 'monitoring.test.ts', 'monitoring-contract.test.mjs');
const requiredDb = [
    'financial-services', 'import-integrity', 'auth-session', 'authorization',
    'ai-security', 'security-regression', 'financial-read-models',
].map(name => `${name}.integration.test.ts`);

export function classifyTests(names) {
    const files = [...new Set(names)].filter(name => /\.test\.(?:ts|mjs)$/.test(name)).sort();
    for (const name of [...requiredUnit, ...requiredDb]) {
        if (!files.includes(name)) throw new Error(`Required regression suite missing: ${name}`);
    }
    const db = files.filter(name => /\.integration\.test\.(?:ts|mjs)$/.test(name));
    return { unit: files.filter(name => !db.includes(name)), db };
}

function postgresUrl(value) {
    if (typeof value !== 'string' || !value.trim() || value !== value.trim()) throw new Error('Missing or invalid PostgreSQL test URL');
    let url;
    try { url = new URL(value); } catch { throw new Error('Missing or invalid PostgreSQL test URL'); }
    if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2 || url.hash) {
        throw new Error('Missing or invalid PostgreSQL test URL');
    }
    return url;
}

function endpoint(url) {
    // Neon pooled and direct hostnames can refer to the same database.
    return `${url.hostname.toLowerCase().replace(/-pooler(?=\.)/, '')}:${url.port || '5432'}${url.pathname}`;
}

export function validateDatabase(test, development = {}) {
    const url = postgresUrl(test.DATABASE_URL);
    if (test.DATABASE_URL !== test.FINPILOT_TEST_DATABASE_URL) throw new Error('Test database URLs must match exactly');
    if (development.DATABASE_URL) {
        let dev;
        try { dev = postgresUrl(development.DATABASE_URL); } catch { throw new Error('Cannot verify development database separation'); }
        if (endpoint(url) === endpoint(dev)) throw new Error('Test and development database endpoints match; use a separate disposable branch');
    }
    return test.DATABASE_URL;
}

export function childEnvironment(parent, databaseUrl, emptyEnvPath) {
    // Do not inherit application secrets or Node preload hooks. Keep OS variables for native modules.
    const env = Object.fromEntries(Object.entries(parent).filter(([key]) =>
        !/^(?:DATABASE_URL|DIRECT_URL|PRISMA_DATABASE_URL|NODE_ENV|NODE_OPTIONS|NODE_PATH|FRONTEND_URL|TRUST_PROXY_CIDRS|PORT|FINPILOT_.*|OPENAI_.*|JWT_.*|IMPORT_.*|DOTENV_.*)$/i.test(key)));
    const url = databaseUrl ?? 'postgresql://unused:unused@127.0.0.1:1/disabled';
    return {
        ...env, NODE_ENV: 'test', DATABASE_URL: url,
        FINPILOT_TEST_DATABASE_URL: databaseUrl ?? '', FINPILOT_RUN_DB_TESTS: databaseUrl ? '1' : '0',
        JWT_SECRET: randomBytes(32).toString('hex'), JWT_EXPIRES_IN: '1d',
        IMPORT_SOURCE_SECRET: randomBytes(32).toString('hex'), IMPORT_INTEGRITY_SECRET: randomBytes(32).toString('hex'),
        FRONTEND_URL: 'http://localhost:3000', TRUST_PROXY_CIDRS: '',
        OPENAI_API_KEY: 'test-only-not-a-real-api-key', OPENAI_MODEL: 'gpt-4.1-mini', OPENAI_VISION_MODEL: 'gpt-4.1-mini',
        // Pin synthetic pricing and budgets, not just the model names. A later
        // .env loader (including Prisma's) must not fill these from development.
        FINPILOT_AI_PRICING_JSON: JSON.stringify({ 'gpt-4.1-mini': { inputUsdPerMillion: '0.40', outputUsdPerMillion: '1.60' } }),
        FINPILOT_AI_USER_DAILY_USD: '1.00', FINPILOT_AI_GLOBAL_DAILY_USD: '10.00',
        FINPILOT_MONITORING_TOKEN: '', // Never inherit a real monitoring credential.
        DOTENV_CONFIG_PATH: emptyEnvPath, DOTENV_CONFIG_QUIET: 'true',
    };
}

export function verifySummary(output, minimum) {
    const counts = {};
    for (const match of output.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$/gm)) counts[match[1]] = Number(match[2]);
    for (const key of ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo']) {
        if (!Number.isSafeInteger(counts[key])) throw new Error('Test summary missing or incomplete');
    }
    if (counts.tests < minimum || counts.pass !== counts.tests || counts.fail || counts.cancelled || counts.skipped || counts.todo) {
        throw new Error('Regression gate failed: missing, failed, skipped, cancelled or TODO tests');
    }
    return counts.tests;
}

function readEnvFile(path) {
    try { return parseEnv(readFileSync(path, 'utf8')); }
    catch { throw new Error(`Cannot read ${path.endsWith('.env.test') ? '.env.test' : '.env'} safely`); }
}

async function runSuite(label, files, minimum, env) {
    console.log(`\n=== ${label}: ${files.length} test files ===`);
    const child = spawn(process.execPath, ['--import', 'tsx', '--test', '--test-concurrency=1', '--test-timeout=1200000', '--test-reporter=tap', ...files.map(name => join('tests', name))], {
        cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
    });
    // Retain only a bounded tail for the TAP summary; stream all output to the developer.
    let tail = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { process.stdout.write(chunk); tail = (tail + chunk).slice(-16384); });
    const result = await new Promise((ok, fail) => {
        child.once('error', fail);
        child.once('close', (code, signal) => ok({ code, signal }));
    });
    if (result.code !== 0 || result.signal) throw new Error(`${label} did not exit successfully`);
    const count = verifySummary(tail, minimum);
    console.log(`${label}: ${count} passed; no skipped, failed, cancelled or TODO tests.`);
    return count;
}

async function main(args) {
    if (args.length > 1 || (args.length && !['--db', '--list'].includes(args[0]))) throw new Error('Usage: node scripts/security-gate.mjs [--db|--list]');
    const files = classifyTests(readdirSync(join(root, 'tests'), { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name));
    if (args[0] === '--list') {
        console.log('Unit/contract/HTTP:', files.unit.join('\n  '));
        console.log('Database:', files.db.join('\n  '));
        return;
    }
    let url;
    if (args[0] === '--db') {
        const dev = join(root, '.env');
        url = validateDatabase(readEnvFile(join(root, '.env.test')), existsSync(dev) ? readEnvFile(dev) : {});
        console.log('Database opt-in accepted. You must independently verify this is a disposable test branch.');
    }
    const emptyEnvPath = join(root, 'scripts', 'security-test.env');
    if (!existsSync(emptyEnvPath)) throw new Error('Missing scripts/security-test.env');
    const unit = await runSuite('Unit/contract/HTTP', files.unit, UNIT_MIN, childEnvironment(process.env, undefined, emptyEnvPath));
    if (!url) { console.log(`PARTIAL GATE: ${unit} passed. Database suites not executed; run --db for the full gate.`); return; }
    const db = await runSuite('Database integration', files.db, DB_MIN, childEnvironment(process.env, url, emptyEnvPath));
    console.log(`FULL TEST GATE PASSED: ${unit + db} tests (${unit} non-DB + ${db} DB). Builds, dependency audit and deployment checks are separate.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).catch(error => { console.error(`Security gate failed: ${error.message}`); process.exitCode = 1; });
}
