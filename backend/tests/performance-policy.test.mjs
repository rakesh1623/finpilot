import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SIZES, PERIOD, SAMPLE_COUNT, PAGE_SIZE, CATEGORY_NAMES, fixtureRow, fixtureExpectations, requireDisposable, summarizeSamples, summarizePlan } from '../scripts/performance-policy.mjs';

const testUrl='postgresql://test:dummy@ep-test-pooler.example.invalid/db';
const devUrl='postgresql://dev:dummy@ep-dev.example.invalid/db';
const config={DATABASE_URL:testUrl,FINPILOT_TEST_DATABASE_URL:testUrl};
const cats=['a','b','c','d'];

test('benchmark is explicitly bounded to two sizes and 20 samples',()=>{assert.deepEqual(SIZES,[1000,10000]);assert.equal(SAMPLE_COUNT,20);assert.equal(PAGE_SIZE,20);assert.equal(CATEGORY_NAMES.length,4);});
test('database confirmation is mandatory',()=>assert.throws(()=>requireDisposable(config,{DATABASE_URL:devUrl},false),/confirmation/));
test('development URL must be present',()=>assert.throws(()=>requireDisposable(config,{},true),/Development/));
test('database URLs must match',()=>assert.throws(()=>requireDisposable({...config,FINPILOT_TEST_DATABASE_URL:devUrl},{DATABASE_URL:devUrl},true),/match/));
test('direct and pooled variants of same endpoint rejected',()=>assert.throws(()=>requireDisposable(config,{DATABASE_URL:'postgresql://other:dummy@ep-test.example.invalid/db'},true),/endpoints match/));
test('separate explicit database accepted',()=>assert.equal(requireDisposable(config,{DATABASE_URL:devUrl},true),testUrl));
test('latency summary uses median and nearest-rank p95 without mutating samples',()=>{const values=Array.from({length:20},(_,i)=>20-i);assert.deepEqual(summarizeSamples(values),{count:20,minMs:1,medianMs:10.5,p95Ms:19,maxMs:20,meanMs:10.5});assert.equal(values[0],20);});
test('invalid latency samples rejected',()=>{for(const x of [[],[NaN],[Infinity],[-1],null])assert.throws(()=>summarizeSamples(x));});
test('fixture rows are deterministic, user scoped and contain exact decimal strings',()=>{const rows=Array.from({length:1000},(_,i)=>fixtureRow(i,'owner',cats));assert.deepEqual(rows[123],fixtureRow(123,'owner',cats));for(const r of rows){assert.equal(r.userId,'owner');assert.match(r.amount,/^\d+\.\d{2}$/);assert.equal(r.transactionDate.getUTCFullYear(),2026);if(r.type==='EXPENSE')assert.ok(cats.includes(r.categoryId));else assert.equal(r.categoryId,null);}assert.equal(new Set(rows.map(r=>r.transactionDate.getUTCMonth())).size,12);});
test('fixture expectations exclude USD and transfers from ordinary totals but include INR transfer search',()=>{const row={currency:'INR',nature:'REGULAR',type:'EXPENSE',amount:'0.10',transactionDate:new Date(Date.UTC(PERIOD.year,PERIOD.month-1,1)),description:'Fixture cafe',merchant:'other'};assert.deepEqual(fixtureExpectations([row,{...row,amount:'0.20'},{...row,type:'INCOME',amount:'1.01'},{...row,nature:'TRANSFER',amount:'9.00'},{...row,currency:'USD',amount:'8.00'},{...row,transactionDate:new Date('2026-10-01'),amount:'7.00'}]),{income:'1.01',expenses:'0.30',searchMatches:5});});
test('plan report keeps structural fields but excludes filters and SQL text',()=>{const plan=[{Plan:{'Node Type':'Limit','Actual Rows':5,Plans:[{'Node Type':'Index Scan','Index Name':'idx','Shared Hit Blocks':3,Filter:'secret-value'}]},'Planning Time':0.1,'Execution Time':0.2,Query:'secret-value'}];const result=summarizePlan(JSON.stringify(plan));assert.equal(result.plan.children[0].index,'idx');assert.equal(result.plan.children[0].sharedHitBlocks,3);assert.ok(!JSON.stringify(result).includes('secret-value'));assert.throws(()=>summarizePlan([]));});
test('CLI without explicit confirmation fails before database access',()=>{const result=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/performance-baseline.mjs',import.meta.url))],{encoding:'utf8'});assert.equal(result.status,1);assert.match(result.stderr,/could not start or finish/);});
