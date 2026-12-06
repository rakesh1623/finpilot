import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIZES, PERIOD, SAMPLE_COUNT, summarizeSamples } from './performance-policy.mjs';

// Reviewed thresholds in milliseconds. Changes require an explicit code review.
export const TARGETS = Object.freeze({
  'dashboard.overview': 250,
  'dashboard.categories': 300,
  'dashboard.trends12': 280,
  'dashboard.budgets': 300,
  'dashboard.recent': 300,
  'transactions.firstPage': 350,
  'transactions.deepPage': 350,
  'transactions.search': 350,
  'ai.search': 400,
});
const LABELS = Object.keys(TARGETS);
const PLAN_NAMES = ['recent', 'trends', 'deepPage', 'search'];
const METRICS = ['minMs', 'medianMs', 'p95Ms', 'maxMs', 'meanMs'];
const referencePath = fileURLToPath(new URL('../performance-reference/14.3.2.json', import.meta.url));
const MAX_REPORT_BYTES = 256 * 1024;
const finite = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const positive = x => finite(x) && x > 0;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const timestamp = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
const round = x => Math.round(x * 100) / 100;
function requireThat(condition, message) { if (!condition) throw new Error(message); }

export function readReport(path) {
  let raw;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > MAX_REPORT_BYTES) throw new Error();
    raw = readFileSync(path);
    if (raw.length > MAX_REPORT_BYTES) throw new Error();
    return JSON.parse(raw.toString('utf8'));
  } catch { throw new Error('Cannot read a valid benchmark JSON file (maximum 256 KiB).'); }
}

// The original runner rounds each raw sample independently of its summary.
// Allow 0.02 ms for rounding, not arbitrary changes to reported statistics.
export function validateReport(report) {
  requireThat(object(report) && report.version === 1, 'Unsupported report version');
  requireThat(report.status === 'complete' && report.cleanup === 'verified' && !Object.hasOwn(report, 'failureStage') && !Object.hasOwn(report, 'errorCode'), 'Benchmark incomplete, failed or cleanup not verified');
  requireThat(uuid(report.runId) && timestamp(report.startedAt) && timestamp(report.finishedAt) && Date.parse(report.finishedAt) > Date.parse(report.startedAt), 'Invalid benchmark identity or timestamps');
  requireThat(typeof report.nodeVersion === 'string' && /^v\d+\.\d+\.\d+$/.test(report.nodeVersion), 'Invalid Node version');
  requireThat(report.period?.month === PERIOD.month && report.period?.year === PERIOD.year && report.samplesPerScenario === SAMPLE_COUNT, 'Benchmark period or sample count changed');
  requireThat(Array.isArray(report.fixtureSizes) && report.fixtureSizes.length === SIZES.length && SIZES.every((s,i) => report.fixtureSizes[i] === s), 'Fixture sizes changed');
  requireThat(positive(report.connectAndProbeMs), 'Invalid connection probe');
  requireThat(Array.isArray(report.workloads) && report.workloads.length === SIZES.length, 'Missing or extra workloads');
  const result = new Map();
  for (const w of report.workloads) {
    requireThat(object(w) && SIZES.includes(w.transactions) && !result.has(w.transactions), 'Invalid or duplicate workload');
    requireThat(positive(w.insertMs), 'Invalid fixture insert timing');
    requireThat(object(w.plans) && PLAN_NAMES.every(n => object(w.plans[n]) && finite(w.plans[n].planningMs) && finite(w.plans[n].executionMs) && object(w.plans[n].plan) && typeof w.plans[n].plan.type === 'string'), 'Missing or invalid representative plan');
    requireThat(Array.isArray(w.scenarios) && w.scenarios.length === LABELS.length, 'Missing or extra scenarios');
    const scenarios = new Map();
    for (const s of w.scenarios) {
      requireThat(object(s) && LABELS.includes(s.label) && !scenarios.has(s.label), 'Unknown or duplicate scenario');
      const prefix = `${w.transactions}/${s.label}`;
      requireThat(s.count === SAMPLE_COUNT && Array.isArray(s.samplesMs) && s.samplesMs.length === SAMPLE_COUNT && s.samplesMs.every(positive), `${prefix}: invalid samples`);
      requireThat(positive(s.firstMs) && Number.isSafeInteger(s.responseBytes) && s.responseBytes > 0, `${prefix}: invalid first timing or response size`);
      const computed = summarizeSamples(s.samplesMs);
      requireThat(METRICS.every(m => positive(s[m]) && Math.abs(s[m] - computed[m]) <= 0.02000001), `${prefix}: summary does not match samples`);
      scenarios.set(s.label, s);
    }
    result.set(w.transactions, scenarios);
  }
  return result;
}

export function compareReports(reference, candidate) {
  const ref = validateReport(reference);
  const next = validateReport(candidate);
  requireThat(reference.runId.toLowerCase() !== candidate.runId.toLowerCase() && Date.parse(candidate.startedAt) >= Date.parse(reference.finishedAt), 'Use a distinct run collected after the reference benchmark');
  requireThat(reference.nodeVersion === candidate.nodeVersion, 'Node version differs from reference; review comparability before rebaselining');
  const rows = [], scaling = [], warnings = [];
  for (const size of SIZES) {
    for (const label of LABELS) {
      const a = ref.get(size).get(label), b = next.get(size).get(label);
      // Relative allowance plus a small absolute noise floor, capped by the original target.
      const medianLimit = round(Math.min(TARGETS[label], Math.max(a.medianMs * 1.25, a.medianMs + 40)));
      const p95Limit = round(Math.min(400, Math.max(a.p95Ms * 1.4, a.p95Ms + 75)));
      const pass = b.medianMs <= medianLimit && b.p95Ms <= p95Limit;
      rows.push({ size, label, medianMs:b.medianMs, medianLimit, p95Ms:b.p95Ms, p95Limit, pass });
      if (Math.abs(b.responseBytes-a.responseBytes) > Math.max(512,a.responseBytes*.1)) warnings.push(`${size}/${label}: response size changed substantially; review API compatibility`);
      if (b.maxMs > p95Limit * 2) warnings.push(`${size}/${label}: maximum sample exceeds twice the p95 limit; investigate tail latency`);
    }
  }
  for (const label of LABELS) {
    const small = next.get(SIZES[0]).get(label).medianMs;
    const large = next.get(SIZES[1]).get(label).medianMs;
    const ratio = large / small;
    // A separate diagnostic gate catches growth even when individual timings pass.
    scaling.push({ label, ratio, limit:1.25, pass:ratio <= 1.25 });
  }
  return { pass:rows.every(r=>r.pass) && scaling.every(r=>r.pass), rows, scaling, warnings };
}

function main(args) {
  requireThat(args.length === 1 && !args[0].startsWith('-'), 'Usage: node scripts/performance-gate.mjs <new-benchmark-report.json>');
  const result = compareReports(readReport(referencePath), readReport(args[0]));
  console.log('FinPilot performance regression gate — reference 14.3.2');
  for (const r of result.rows) console.log(`${r.pass?'PASS':'FAIL'} ${r.size}/${r.label}: median ${r.medianMs}/${r.medianLimit} ms; p95 ${r.p95Ms}/${r.p95Limit} ms`);
  for (const s of result.scaling) console.log(`${s.pass?'PASS':'FAIL'} scaling/${s.label}: ${s.ratio.toFixed(3)}x (limit ${s.limit}x)`);
  for (const w of result.warnings) console.warn(`WARNING ${w}`);
  console.log(`${result.rows.filter(r=>r.pass).length}/18 latency scenarios; ${result.scaling.filter(s=>s.pass).length}/9 scaling checks; 360 timed samples validated.`);
  console.log(result.pass ? 'PERFORMANCE GATE PASSED' : 'PERFORMANCE GATE FAILED');
  if (!result.pass) process.exitCode = 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(`PERFORMANCE GATE FAILED: ${error.message}`); process.exitCode = 1; }
}
