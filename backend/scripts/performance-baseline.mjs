import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { childEnvironment } from './security-gate.mjs';
import { SIZES, PERIOD, SAMPLE_COUNT, PAGE_SIZE, SEARCH, CATEGORY_NAMES, requireDisposable, summarizeSamples, fixtureRow, fixtureExpectations, summarizePlan } from './performance-policy.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)), '..');
function configuration(confirmed) {
  // No fallback to inherited database credentials. Both files must exist.
  let test, dev;
  try { test=parseEnv(readFileSync(join(root,'.env.test'),'utf8')); dev=parseEnv(readFileSync(join(root,'.env'),'utf8')); }
  catch { throw new Error('Cannot read .env and .env.test'); }
  return requireDisposable(test,dev,confirmed);
}

async function benchmark(label, operation) {
  const start=performance.now();
  const first=await operation();
  const firstMs=performance.now()-start;
  await operation(); // additional warm-up, excluded from sample distribution
  const samples=[];
  let result=first;
  for(let i=0;i<SAMPLE_COUNT;i++) {
    const t=performance.now();
    result=await operation();
    samples.push(performance.now()-t);
  }
  const metrics={ label, firstMs:Math.round(firstMs*100)/100, ...summarizeSamples(samples), responseBytes:Buffer.byteLength(JSON.stringify(result)), samplesMs:samples.map(x=>Math.round(x*100)/100) };
  console.log(`${label}: median ${metrics.medianMs} ms | p95 ${metrics.p95Ms} ms | ${metrics.responseBytes} bytes`);
  return metrics;
}

async function worker(url) {
  if(process.env.NODE_ENV!=='test'||process.env.DATABASE_URL!==url||process.env.FINPILOT_TEST_DATABASE_URL!==url||process.env.OPENAI_API_KEY!=='test-only-not-a-real-api-key') throw new Error('Isolated worker environment required');
  // No application imports before the environment is checked.
  const {prisma}=await import('../src/lib/prisma.ts');
  const analytics=await import('../src/modules/analytics/analytics.service.ts');
  const transactions=await import('../src/modules/transactions/transaction.service.ts');
  const ai=await import('../src/modules/ai/financial-tools.service.ts');
  const runId=randomUUID();
  const fixtures=SIZES.map(size=>({size,id:randomUUID(),email:`perf-${runId}-${size}@example.invalid`}));
  const report={version:1,runId,startedAt:new Date().toISOString(),nodeVersion:process.version,period:PERIOD,samplesPerScenario:SAMPLE_COUNT,fixtureSizes:SIZES,workloads:[],cleanup:'pending',status:'incomplete'};
  const dir=join(root,'performance-reports');
  const path=join(dir,`baseline-${runId}.json`);
  mkdirSync(dir,{recursive:true});
  // Record fixture identity before writing anything. No passwords or connection strings.
  const manifest=join(dir,`fixtures-${runId}.json`);
  writeFileSync(manifest,JSON.stringify({runId,fixtures},null,2),{flag:'wx'});
  console.log(`Run ${runId}; fixture manifest: performance-reports/fixtures-${runId}.json`);
  let stage='connect', failed=false;
  try {
    const t=performance.now(); await prisma.$connect(); await prisma.$queryRaw`SELECT 1`; report.connectAndProbeMs=Math.round((performance.now()-t)*100)/100;
    // Seed both accounts before either benchmark so they share the same database population.
    for(const f of fixtures) {
      stage=`seed-${f.size}`;
      await prisma.user.create({data:{id:f.id,email:f.email,name:'FinPilot synthetic performance fixture',passwordHash:'not-a-valid-password-hash'}});
      const categories=[];
      for(const name of CATEGORY_NAMES) categories.push(await prisma.category.create({data:{userId:f.id,name,type:'EXPENSE'}}));
      await prisma.budget.createMany({data:categories.map(c=>({userId:f.id,categoryId:c.id,monthlyLimit:'50000.00',...PERIOD}))});
      const rows=Array.from({length:f.size},(_,i)=>fixtureRow(i,f.id,categories.map(c=>c.id)));
      f.expected=fixtureExpectations(rows);
      const seedStart=performance.now();
      for(let i=0;i<rows.length;i+=500) await prisma.transaction.createMany({data:rows.slice(i,i+500)});
      f.insertMs=Math.round((performance.now()-seedStart)*100)/100;
      assert.equal(await prisma.transaction.count({where:{userId:f.id}}),f.size);
      console.log(`Seeded ${f.size} synthetic transactions`);
    }
    for(const f of fixtures) {
      stage=`sanity-${f.size}`;
      const user=f.id;
      const overview=await analytics.getOverview(user,PERIOD);
      assert.equal(overview.income,f.expected.income); assert.equal(overview.expenses,f.expected.expenses);
      const searchInput={search:SEARCH,type:null,month:null,year:null,limit:20};
      assert.equal((await ai.searchFinancialTransactions(user,searchInput)).totalMatches,f.expected.searchMatches);
      const page={page:1,limit:PAGE_SIZE,sort:'newest'};
      assert.equal((await transactions.getTransactions(user,page)).pagination.total,f.size);
      const deepPage=Math.floor(f.size/PAGE_SIZE*.9)+1;
      const workload={transactions:f.size,insertMs:f.insertMs,scenarios:[],plans:{}};
      report.workloads.push(workload);
      console.log(`\n=== ${f.size} transactions ===`);
      const scenarios=[
        ['dashboard.overview',()=>analytics.getOverview(user,PERIOD)],
        ['dashboard.categories',()=>analytics.getCategoryBreakdown(user,PERIOD)],
        ['dashboard.trends12',()=>analytics.getMonthlyTrends(user,{...PERIOD,months:12})],
        ['dashboard.budgets',()=>analytics.getBudgetAnalytics(user,PERIOD)],
        ['dashboard.recent',()=>analytics.getRecentTransactions(user,5)],
        ['transactions.firstPage',()=>transactions.getTransactions(user,page)],
        ['transactions.deepPage',()=>transactions.getTransactions(user,{...page,page:deepPage})],
        ['transactions.search',()=>transactions.getTransactions(user,{...page,search:SEARCH})],
        ['ai.search',()=>ai.searchFinancialTransactions(user,searchInput)],
      ];
      for(const [label,operation] of scenarios) {stage=`${f.size}:${label}`; workload.scenarios.push(await benchmark(label,operation));}
      stage=`plans-${f.size}`;
      const start=new Date(Date.UTC(PERIOD.year,PERIOD.month-12,1));
      const end=new Date(Date.UTC(PERIOD.year,PERIOD.month,1));
      const offset=(deepPage-1)*PAGE_SIZE;
      const pattern=`%${SEARCH}%`;
      // Representative SELECT-only SQL, not captured Prisma-generated statements.
      const plans=[
        ['recent',()=>prisma.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT "id", "transactionDate", "createdAt" FROM "Transaction" WHERE "userId"=${user} ORDER BY "transactionDate" DESC, "createdAt" DESC LIMIT 5`],
        ['trends',()=>prisma.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT "type", "transactionDate", SUM("amount") FROM "Transaction" WHERE "userId"=${user} AND "currency"='INR' AND "nature"='REGULAR' AND "transactionDate">=${start} AND "transactionDate"<${end} GROUP BY "type", "transactionDate"`],
        ['deepPage',()=>prisma.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT "id", "transactionDate" FROM "Transaction" WHERE "userId"=${user} ORDER BY "transactionDate" DESC LIMIT ${PAGE_SIZE} OFFSET ${offset}`],
        ['search',()=>prisma.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT COUNT(*) FROM "Transaction" WHERE "userId"=${user} AND ("description" ILIKE ${pattern} OR "merchant" ILIKE ${pattern})`],
      ];
      for(const [name,operation] of plans) {const result=await operation();workload.plans[name]=summarizePlan(result[0]?.['QUERY PLAN']);}
    }
    report.status='measured';
  } catch(error) {
    failed=true; report.failureStage=stage; report.errorCode=typeof error?.code==='string'&&/^P\d{4}$/.test(error.code)?error.code:'BENCHMARK_FAILED';
    console.error(`Benchmark failed at ${stage} (${report.errorCode}). Raw error suppressed to protect database credentials.`);
  } finally {
    let clean=true;
    for(const f of fixtures) {
      try {await prisma.user.deleteMany({where:{id:f.id,email:f.email}}); if(await prisma.user.count({where:{id:f.id}})!==0) clean=false;}
      catch {clean=false;}
    }
    try {await prisma.$disconnect();} catch {clean=false;}
    report.cleanup=clean?'verified':'not-verified';
    report.status=!failed&&clean?'complete':'incomplete';
    report.finishedAt=new Date().toISOString();
    writeFileSync(path,JSON.stringify(report,null,2),{flag:'wx'});
    console.log(`Report: performance-reports/baseline-${runId}.json`);
    console.log(`Fixture cleanup: ${report.cleanup}`);
    if(!clean) console.error('Do not rerun until the disposable branch and fixture manifest have been checked.');
    if(failed||!clean) process.exitCode=1;
  }
}

async function main(args) {
  const isWorker=args.length===2&&args[0]==='--worker'&&args[1]==='--confirm-disposable';
  const confirmed=isWorker||(args.length===1&&args[0]==='--confirm-disposable');
  if(!confirmed) throw new Error('Usage: node scripts/performance-baseline.mjs --confirm-disposable (only after verifying .env.test in Neon)');
  const url=configuration(confirmed);
  if(isWorker) return worker(url);
  const env=childEnvironment(process.env,url,join(root,'scripts','security-test.env'));
  const result=spawnSync(process.execPath,['--import','tsx',fileURLToPath(import.meta.url),'--worker','--confirm-disposable'],{cwd:root,env,stdio:'inherit',windowsHide:true});
  process.exitCode=result.status??1;
}
main(process.argv.slice(2)).catch(()=>{console.error('Performance baseline could not start or finish. Verify explicit confirmation, .env/.env.test separation, installed dependencies and generated Prisma client. No raw errors printed.');process.exitCode=1;});
