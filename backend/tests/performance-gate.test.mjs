import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readReport, validateReport, compareReports } from '../scripts/performance-gate.mjs';
import { summarizeSamples } from '../scripts/performance-policy.mjs';
import { classifyTests, UNIT_MIN, DB_MIN } from '../scripts/security-gate.mjs';

const reference = readReport(fileURLToPath(new URL('../performance-reference/14.3.2.json', import.meta.url)));
// A synthetic replay of the reference, never presented as a newly measured run.
const fresh = () => ({...structuredClone(reference), runId:'00000000-0000-4000-8000-000000000001', startedAt:'2026-12-06T00:00:00.000Z', finishedAt:'2026-12-06T00:03:00.000Z'});
const scenario = (r,size,label) => r.workloads.find(w=>w.transactions===size).scenarios.find(s=>s.label===label);
function setSamples(s,samples) { Object.assign(s,summarizeSamples(samples),{samplesMs:samples}); }
const reject = (mutate,pattern) => { const r=fresh(); mutate(r); assert.throws(()=>compareReports(reference,r),pattern); };
const cli = fileURLToPath(new URL('../scripts/performance-gate.mjs', import.meta.url));
function runCli(data) {
  const dir=mkdtempSync(join(tmpdir(),'finpilot-perf-'));
  try { const path=join(dir,'candidate.json'); writeFileSync(path,typeof data==='string'?data:JSON.stringify(data)); return spawnSync(process.execPath,[cli,path],{encoding:'utf8',timeout:10000}); }
  finally { rmSync(dir,{recursive:true,force:true}); }
}

test('actual optimized reference contains both workloads and all 360 samples',()=>{ const m=validateReport(reference); assert.equal(m.size,2); assert.equal([...m.values()].reduce((n,w)=>n+[...w.values()].reduce((k,s)=>k+s.count,0),0),360); });
test('synthetic replay passes all 18 latency and nine scaling checks',()=>{const r=compareReports(reference,fresh()); assert.equal(r.pass,true); assert.equal(r.rows.length,18); assert.equal(r.scaling.length,9); assert.deepEqual(r.warnings,[]);});
test('workload and scenario ordering do not affect comparison',()=>{const r=fresh(); r.workloads.reverse(); r.workloads.forEach(w=>w.scenarios.reverse()); assert.equal(compareReports(reference,r).pass,true);});
test('unsupported report version rejected',()=>reject(r=>r.version=2,/version/));
test('incomplete report rejected',()=>reject(r=>r.status='incomplete',/incomplete/));
test('unverified cleanup rejected',()=>reject(r=>r.cleanup='not-verified',/cleanup/));
test('failure metadata cannot accompany complete report',()=>reject(r=>r.errorCode='P2028',/failed/));
test('same run cannot be compared to itself',()=>assert.throws(()=>compareReports(reference,reference),/distinct run/));
test('older candidate rejected',()=>reject(r=>{r.startedAt='2026-12-04T00:00:00.000Z';r.finishedAt='2026-12-04T00:03:00.000Z';},/after the reference/));
test('invalid timestamps rejected',()=>reject(r=>r.finishedAt=r.startedAt,/timestamps/));
test('different Node version rejected',()=>reject(r=>r.nodeVersion='v24.15.0',/Node version differs/));
test('different benchmark period or sample count rejected',()=>{reject(r=>r.period.month=12,/period/);reject(r=>r.samplesPerScenario=19,/sample count/);});
test('different fixture sizes rejected',()=>reject(r=>r.fixtureSizes[1]=5000,/Fixture sizes/));
test('missing or duplicate workload rejected',()=>{reject(r=>r.workloads.pop(),/workloads/);reject(r=>r.workloads[1]=structuredClone(r.workloads[0]),/duplicate workload/);});
test('missing or duplicate scenario rejected',()=>{reject(r=>r.workloads[0].scenarios.pop(),/scenarios/);reject(r=>r.workloads[0].scenarios[1]=structuredClone(r.workloads[0].scenarios[0]),/duplicate scenario/);});
test('unknown scenario rejected without echoing arbitrary input',()=>reject(r=>r.workloads[0].scenarios[0].label='secret-input',e=>e.message==="Unknown or duplicate scenario"));
test('missing, negative, nonfinite or string samples rejected',()=>{for(const value of [-1,NaN,Infinity,'236',null]) reject(r=>r.workloads[0].scenarios[0].samplesMs[0]=value,/invalid samples/); reject(r=>r.workloads[0].scenarios[0].samplesMs.pop(),/invalid samples/);});
test('forged median or p95 summary rejected',()=>{reject(r=>r.workloads[0].scenarios[0].medianMs=1,/summary/);reject(r=>r.workloads[0].scenarios[0].p95Ms=1,/summary/);});
test('missing representative plan or invalid response size rejected',()=>{reject(r=>delete r.workloads[0].plans.search,/plan/);reject(r=>r.workloads[0].scenarios[0].responseBytes=0,/response size/);});
test('absolute median target enforced even when relative allowance is higher',()=>{const r=fresh();setSamples(scenario(r,10000,'dashboard.overview'),Array(20).fill(251));const x=compareReports(reference,r);assert.equal(x.pass,false);assert.equal(x.rows.find(s=>s.size===10000&&s.label==='dashboard.overview').medianLimit,250);});
test('relative median threshold detects regression below original absolute target',()=>{const r=fresh();setSamples(scenario(r,10000,'ai.search'),Array(20).fill(310));const x=compareReports(reference,r);assert.equal(x.pass,false);assert.equal(x.rows.find(s=>s.size===10000&&s.label==='ai.search').pass,false);});
test('p95 regression fails even with a healthy median',()=>{const r=fresh();setSamples(scenario(r,10000,'ai.search'),[...Array(18).fill(240),450,460]);const x=compareReports(reference,r);assert.equal(x.pass,false);assert.equal(x.rows.find(s=>s.size===10000&&s.label==='ai.search').medianMs,240);});
test('scaling regression fails independently of absolute latency',()=>{const r=fresh();setSamples(scenario(r,1000,'ai.search'),Array(20).fill(180));setSamples(scenario(r,10000,'ai.search'),Array(20).fill(240));const x=compareReports(reference,r);assert.ok(x.rows.every(s=>s.pass));assert.equal(x.scaling.find(s=>s.label==='ai.search').pass,false);assert.equal(x.pass,false);});
test('response size drift and isolated maximum outlier produce warnings, not a false latency failure',()=>{const r=fresh();const s=scenario(r,10000,'ai.search');s.responseBytes*=2;setSamples(s,[...Array(19).fill(240),1000]);const x=compareReports(reference,r);assert.equal(x.pass,true);assert.equal(x.warnings.length,2);});
test('CLI exits zero for a passing synthetic replay',()=>{const x=runCli(fresh());assert.equal(x.status,0,x.stderr);assert.match(x.stdout,/PERFORMANCE GATE PASSED/);});
test('CLI exits nonzero for regression or malformed JSON without printing input',()=>{const r=fresh();setSamples(scenario(r,10000,'ai.search'),Array(20).fill(600));const x=runCli(r);assert.equal(x.status,1);assert.match(x.stdout,/PERFORMANCE GATE FAILED/);const bad=runCli('secret-not-json');assert.equal(bad.status,1);assert.doesNotMatch(bad.stderr,/secret-not-json/);});
test('security gate requires the performance suite and preserves the database minimum',()=>{assert.equal(UNIT_MIN,715);assert.equal(DB_MIN,120);const names=['reconciliation-policy','source-integrity','statement-integrity-contract','fallback-duplicate','row-consistency','financial-math','financial-summary','auth-policy','auth-contract','authorization-contract','api-protection','api-protection.http','upload-policy','upload-security.http','document-security','ai-security','ai-security-contract'].map(n=>n+'.test.ts').concat('security-gate.test.mjs','performance-policy.test.mjs','ai-reliability.test.ts','ai-reliability-contract.test.mjs','ai-usage.test.ts','ai-usage-contract.test.mjs','ai-efficiency.test.ts','observability.test.ts','observability-contract.test.mjs','operational-metrics.test.ts','operational-metrics-contract.test.mjs','monitoring.test.ts','monitoring-contract.test.mjs',['financial-services','import-integrity','auth-session','authorization','ai-security','security-regression','financial-read-models'].map(n=>n+'.integration.test.ts'));assert.throws(()=>classifyTests(names),/performance-gate.test.mjs/);const complete=[...names,'performance-gate.test.mjs'];assert.ok(classifyTests(complete).unit.includes('performance-gate.test.mjs'));for(const required of ['ai-reliability.test.ts','ai-reliability-contract.test.mjs','ai-usage.test.ts','ai-usage-contract.test.mjs','ai-efficiency.test.ts','observability.test.ts','observability-contract.test.mjs','operational-metrics.test.ts','operational-metrics-contract.test.mjs','monitoring.test.ts','monitoring-contract.test.mjs'])assert.throws(()=>classifyTests(complete.filter(n=>n!==required)),/Required regression suite missing/);});
