import { validateDatabase } from './security-gate.mjs';

export const SIZES = Object.freeze([1000, 10000]);
export const PERIOD = Object.freeze({ month: 11, year: 2026 });
export const SAMPLE_COUNT = 20;
export const PAGE_SIZE = 20;
export const SEARCH = 'fixture cafe';
export const CATEGORY_NAMES = Object.freeze(['Fixture food', 'Fixture transport', 'Fixture bills', 'Fixture shopping']);

export function requireDisposable(test, development, confirmed) {
  if (!confirmed) throw new Error('Explicit disposable database confirmation required');
  if (!development?.DATABASE_URL) throw new Error('Development .env DATABASE_URL required for separation check');
  return validateDatabase(test, development);
}

export function summarizeSamples(samples) {
  if (!Array.isArray(samples) || samples.length === 0 || samples.some(x => !Number.isFinite(x) || x < 0)) throw new Error('Invalid latency samples');
  const sorted = [...samples].sort((a,b) => a-b);
  const n = sorted.length;
  const round = x => Math.round(x*100)/100;
  return { count:n, minMs:round(sorted[0]), medianMs:round(n%2 ? sorted[(n-1)/2] : (sorted[n/2-1]+sorted[n/2])/2), p95Ms:round(sorted[Math.ceil(n*.95)-1]), maxMs:round(sorted[n-1]), meanMs:round(sorted.reduce((a,b)=>a+b,0)/n) };
}

// Deterministic synthetic fixture. Never derived from uploaded bank statements.
export function fixtureRow(i, userId, categoryIds) {
  if (!Number.isSafeInteger(i) || i<0 || categoryIds.length !== CATEGORY_NAMES.length) throw new Error('Invalid fixture row');
  const month = i%12;
  const day = 1+Math.floor(i/12)%28;
  const type = i%11===0 ? 'INCOME' : 'EXPENSE';
  const nature = i%13===0 ? 'TRANSFER' : 'REGULAR';
  const currency = i%17===0 ? 'USD' : 'INR';
  const paise = 10000 + (i*137)%490000;
  return { userId, categoryId:type==='EXPENSE' ? categoryIds[Math.floor(i/12)%4] : null, amount:`${Math.floor(paise/100)}.${String(paise%100).padStart(2,'0')}`, currency, type, nature, description:i%7===0 ? 'Fixture cafe purchase' : 'Fixture transaction', merchant:i%7===0 ? 'Fixture cafe' : 'Fixture merchant', transactionDate:new Date(Date.UTC(2026,month,day,Math.floor(i/336)%24,i%60)) };
}

export function fixtureExpectations(rows) {
  let income=0n, expenses=0n, searchMatches=0;
  for (const r of rows) {
    if (r.currency !== 'INR') continue;
    if (r.description.toLowerCase().includes(SEARCH) || r.merchant.toLowerCase().includes(SEARCH)) searchMatches++;
    if (r.nature !== 'REGULAR' || r.transactionDate.getUTCMonth()!==PERIOD.month-1 || r.transactionDate.getUTCFullYear()!==PERIOD.year) continue;
    const paise=BigInt(r.amount.replace('.',''));
    if (r.type==='INCOME') income+=paise; else expenses+=paise;
  }
  const money=n=>`${n/100n}.${String(n%100n).padStart(2,'0')}`;
  return { income:money(income), expenses:money(expenses), searchMatches };
}

// Only numeric metrics and structural plan fields; never filters, parameters or row contents.
export function summarizePlan(raw) {
  const parsed=typeof raw==='string'?JSON.parse(raw):raw;
  const doc=Array.isArray(parsed)?parsed[0]:undefined;
  if (!doc?.Plan || typeof doc.Plan['Node Type']!=='string') throw new Error('Unexpected query plan shape');
  function node(p) {
    const out={ type:p['Node Type'] };
    for (const [src,dst] of [['Actual Rows','actualRows'],['Actual Loops','loops'],['Plan Rows','estimatedRows'],['Shared Hit Blocks','sharedHitBlocks'],['Shared Read Blocks','sharedReadBlocks'],['Temp Read Blocks','tempReadBlocks'],['Temp Written Blocks','tempWrittenBlocks'],['Rows Removed by Filter','rowsRemovedByFilter']]) {
      if (Number.isFinite(p[src])) out[dst]=p[src];
    }
    if (typeof p['Index Name']==='string') out.index=p['Index Name'];
    if (Array.isArray(p.Plans)) out.children=p.Plans.map(node);
    return out;
  }
  return { planningMs:doc['Planning Time'], executionMs:doc['Execution Time'], plan:node(doc.Plan) };
}
