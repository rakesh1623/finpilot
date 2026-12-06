// Node 24; no server, browser, database, credentials or extra packages required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
// Only resolve project TS aliases/extensionless imports, not third-party packages.
registerHooks({
    resolve(specifier, context, nextResolve) {
        let candidate;
        if (specifier.startsWith('@/')) candidate = resolve(src, specifier.slice(2));
        else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
            const parent = fileURLToPath(context.parentURL);
            if (parent.startsWith(src) && !extname(specifier)) candidate = resolve(dirname(parent), specifier);
        }
        if (candidate && candidate.startsWith(src) && existsSync(candidate + '.ts')) {
            return nextResolve(pathToFileURL(candidate + '.ts').href, context);
        }
        return nextResolve(specifier, context);
    }
});
process.env.NEXT_PUBLIC_API_URL = 'https://finpilot-test.invalid/api/v1';
process.env.NODE_ENV = 'test';

let calls = [], failNext = 0, holdNext;
// Fail closed: all requests are intercepted, never forwarded to a network.
globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, 'https://finpilot-test.invalid');
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const owner = request.headers.get('x-finpilot-user-id');
    calls.push({ path, method: request.method, search: url.search, owner });
    if (holdNext) { const gate = holdNext; holdNext = undefined; gate.enter(); await gate.wait; }
    const status = failNext || 200; failNext = 0;
    const data = {
        owner, transactions: [], budgets: [], categories: [
            { id: 'income', name: 'Salary', type: 'INCOME', userId: null },
            { id: 'expense', name: 'Food', type: 'EXPENSE', userId: owner },
        ], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 }
    };
    return Response.json(status === 200 ? { success: true, data } : { success: false, message: 'Synthetic error' }, { status });
};

const { makeStore } = await import('../src/store/store.ts');
const { baseApi } = await import('../src/store/api/baseApi.ts');
const { setCredentials, logout } = await import('../src/features/auth/authSlice.ts');
const { analyticsApi } = await import('../src/features/analytics/analyticsApi.ts');
const { transactionApi } = await import('../src/features/transactions/transactionApi.ts');
const { budgetApi } = await import('../src/features/budgets/budgetApi.ts');
const { categoryApi } = await import('../src/features/categories/categoryApi.ts');
const { importApi } = await import('../src/features/imports/importApi.ts');
const { receiptApi } = await import('../src/features/receipts/receiptApi.ts');
const { formatCurrency, formatCompactCurrency, formatTransactionDate } = await import('../src/lib/formatters.ts');

const user = id => ({ id, name: 'Synthetic', email: `${id}@example.invalid` });
const period = { month: 11, year: 2026 };
const e = {
    ...analyticsApi.endpoints, ...transactionApi.endpoints, ...budgetApi.endpoints,
    ...categoryApi.endpoints, ...importApi.endpoints, ...receiptApi.endpoints
};
const dashboard = [['getFinancialOverview', period], ['getCategoryAnalytics', period],
['getMonthlyTrends', { months: 6 }], ['getBudgetAnalytics', period], ['getRecentTransactions', { limit: 5 }]];
const allFinancial = [...dashboard, ['getTransactions', { page: 1 }], ['getTransaction', 't1'],
['getTransaction', 't2'], ['getBudgets', period], ['getBudget', 'b1'], ['getBudget', 'b2']];
const transaction = {
    description: 'Synthetic', amount: '1.00', type: 'EXPENSE', currency: 'INR',
    transactionDate: '2026-11-01T00:00:00Z', categoryId: null, merchant: null
};
const budget = { categoryId: 'expense', monthlyLimit: '100.00', ...period };

async function harness(run) {
    calls = []; failNext = 0; holdNext = undefined;
    const store = makeStore();
    store.dispatch(setCredentials(user('A')));
    const subscriptions = [];
    const query = (name, args, options) => {
        const handle = store.dispatch(e[name].initiate(args, options));
        subscriptions.push(handle); return handle;
    };
    const prime = async entries => { await Promise.all(entries.map(([name, args]) => query(name, args).unwrap())); };
    const idle = async () => {
        for (let i = 0; i < 5; i++) {
            const running = store.dispatch(baseApi.util.getRunningQueriesThunk());
            if (!running.length) return;
            await Promise.all(running);
        }
        assert.equal(store.dispatch(baseApi.util.getRunningQueriesThunk()).length, 0);
    };
    const mutate = async (name, args) => {
        const result = await store.dispatch(e[name].initiate(args));
        await idle(); return result;
    };
    try { await run({ store, query, prime, idle, mutate }); }
    finally { subscriptions.forEach(h => h.unsubscribe()); store.dispatch(baseApi.util.resetApiState()); }
}
const gets = () => calls.filter(c => c.method === 'GET').map(c => c.path).sort();
const expectGets = expected => assert.deepEqual(gets(), [...expected].sort());
const dashboardPaths = ['/analytics/overview', '/analytics/categories', '/analytics/trends', '/analytics/budgets', '/analytics/recent'];
const broad = [...dashboardPaths, '/transactions', '/transactions/t1', '/transactions/t2', '/budgets', '/budgets/b1', '/budgets/b2'];
const transactionWrite = [...dashboardPaths, '/transactions', '/budgets', '/budgets/b1', '/budgets/b2'];

test('identical category subscriptions share one in-flight request and cached result', () => harness(async h => {
    const a = h.query('getCategories', {}); const b = h.query('getCategories', {});
    const [x, y] = await Promise.all([a.unwrap(), b.unwrap()]);
    assert.deepEqual(x, y); expectGets(['/categories']);
    a.unsubscribe(); b.unsubscribe(); await h.query('getCategories', {}).unwrap();
    expectGets(['/categories']); assert.equal(calls[0].owner, 'A');
}));
test('different transaction arguments retain independent cache entries', () => harness(async h => {
    await h.prime([['getTransactions', { page: 1, search: 'a' }], ['getTransactions', { page: 2, search: 'a' }], ['getTransactions', { page: 1, search: 'b' }]]);
    assert.equal(calls.length, 3); assert.equal(new Set(calls.map(c => c.search)).size, 3);
    await h.query('getTransactions', { search: 'a', page: 1 }).unwrap(); assert.equal(calls.length, 3);
}));
test('budget create refreshes only budget list and dashboard budget utilization', () => harness(async h => {
    await h.prime(allFinancial); calls = [];
    assert.ok((await h.mutate('createBudget', budget)).data); expectGets(['/budgets', '/analytics/budgets']);
}));
test('budget update refreshes list, utilization and changed detail only', () => harness(async h => {
    await h.prime(allFinancial); calls = [];
    assert.ok((await h.mutate('updateBudget', { id: 'b1', body: { monthlyLimit: '200.00' } })).data);
    expectGets(['/budgets', '/analytics/budgets', '/budgets/b1']);
}));
test('budget delete refreshes list, utilization and deleted detail only', () => harness(async h => {
    await h.prime(allFinancial); calls = [];
    assert.ok((await h.mutate('deleteBudget', 'b1')).data); expectGets(['/budgets', '/analytics/budgets', '/budgets/b1']);
}));
test('transaction create refreshes lists, analytics and every dependent budget, not unrelated transaction details', () => harness(async h => {
    await h.prime(allFinancial); calls = [];
    assert.ok((await h.mutate('createTransaction', transaction)).data); expectGets(transactionWrite);
}));
test('transaction update refreshes all financial dependents and changed detail', () => harness(async h => {
    await h.prime(allFinancial); calls = [];
    assert.ok((await h.mutate('updateTransaction', { id: 't1', body: { amount: '2.00' } })).data); expectGets([...transactionWrite, '/transactions/t1']);
}));
test('transaction delete refreshes all financial dependents and deleted detail', () => harness(async h => {
    await h.prime(allFinancial); calls = [];
    assert.ok((await h.mutate('deleteTransaction', 't1')).data); expectGets([...transactionWrite, '/transactions/t1']);
}));
test('category rename and deletion retain conservative broad invalidation', () => harness(async h => {
    await h.prime([...allFinancial, ['getCategories', {}]]); calls = [];
    assert.ok((await h.mutate('updateCategory', { id: 'expense', body: { name: 'Meals' } })).data); expectGets([...broad, '/categories']);
    calls = []; assert.ok((await h.mutate('deleteCategory', 'expense')).data); expectGets([...broad, '/categories']);
}));
test('import and receipt confirmation still refresh all financial dependents', () => harness(async h => {
    await h.prime(allFinancial); calls = [];
    assert.ok((await h.mutate('confirmImport', 'batch')).data); expectGets(broad);
    calls = []; assert.ok((await h.mutate('confirmReceipt', 'receipt')).data); expectGets(broad);
}));
test('failed mutation does not invalidate successful financial queries', () => harness(async h => {
    await h.prime(allFinancial); calls = []; failNext = 400;
    assert.equal((await h.mutate('createBudget', budget)).error.status, 400); expectGets([]);
}));
test('explicit refresh and reconnect remain available', () => harness(async h => {
    const q = h.query('getFinancialOverview', period, { subscriptionOptions: { refetchOnReconnect: true } }); await q.unwrap(); calls = [];
    await q.refetch().unwrap(); expectGets(['/analytics/overview']); calls = [];
    h.store.dispatch(baseApi.internalActions.onOnline()); await h.idle(); expectGets(['/analytics/overview']);
}));
test('account reset removes cached data and next account fetches with its own expected ID', () => harness(async h => {
    const q = h.query('getCategories', {}); assert.equal((await q.unwrap()).data.owner, 'A'); q.unsubscribe();
    h.store.dispatch(logout()); h.store.dispatch(baseApi.util.resetApiState()); h.store.dispatch(setCredentials(user('B')));
    assert.equal(e.getCategories.select({})(h.store.getState()).data, undefined);
    assert.equal((await h.query('getCategories', {}).unwrap()).data.owner, 'B');
    assert.deepEqual(calls.map(c => c.owner), ['A', 'B']);
}));
test('late old-account response is rejected after account reset', () => harness(async h => {
    let enter, release; const entered = new Promise(r => { enter = r }); const wait = new Promise(r => { release = r }); holdNext = { enter, wait };
    const old = h.query('getCategories', {}); await entered;
    old.unsubscribe(); h.store.dispatch(logout()); h.store.dispatch(baseApi.util.resetApiState()); h.store.dispatch(setCredentials(user('B')));
    try { assert.equal((await h.query('getCategories', {}).unwrap()).data.owner, 'B'); }
    finally { release(); }
    await old; await h.idle(); assert.equal(e.getCategories.select({})(h.store.getState()).data.data.owner, 'B');
}));
test('401 clears current authentication and financial cache', () => harness(async h => {
    await h.prime([['getCategories', {}]]); failNext = 401;
    await h.query('getFinancialOverview', period); assert.equal(h.store.getState().auth.isAuthenticated, false);
    assert.equal(e.getCategories.select({})(h.store.getState()).data, undefined);
}));
test('unauthenticated protected query does not make a network request', () => harness(async h => {
    h.store.dispatch(logout()); h.store.dispatch(baseApi.util.resetApiState());
    const result = await h.query('getTransactions', { page: 1 }); assert.equal(result.error.status, 401); assert.equal(calls.length, 0);
}));
test('formatter cache preserves original locale, rounding, UTC and invalid value behavior', () => {
    for (const currency of ['INR', 'USD', 'JPY', 'EUR']) for (const value of ['0', '123456.78', '-12.345']) {
        const expected = new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));
        assert.equal(formatCurrency(value, currency), expected); assert.equal(formatCurrency(value, currency), expected);
    }
    assert.equal(formatCurrency('bad'), '—'); assert.equal(formatCompactCurrency('bad'), '—');
    assert.equal(formatCompactCurrency('123456'), new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 }).format(123456));
    const date = '2026-11-01T23:59:59.999Z';
    assert.equal(formatTransactionDate(date), new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(date)));
    assert.equal(formatTransactionDate('bad'), 'Invalid date');
});


test('fresh remount reuses cache, aged remount revalidates', (t) =>
    harness(async h => {
        t.mock.timers.enable({
            apis: ['Date'],
            now: Date.now(),
        });

        try {
            // Verify the configured cache freshness policy.
            assert.equal(
                h.store.getState().api.config.refetchOnMountOrArgChange,
                60
            );

            // Initial request.
            const q = h.query('getCategories', {});
            await q.unwrap();
            q.unsubscribe();

            // Fresh remount should reuse the cached response.
            const fresh = h.query('getCategories', {});
            await fresh.unwrap();
            fresh.unsubscribe();

            expectGets(['/categories']);

            // Simulate 61 seconds passing.
            t.mock.timers.tick(61_000);

            // Aged remount should fetch fresh data.
            const aged = h.query('getCategories', {});
            await aged.unwrap();
            aged.unsubscribe();

            expectGets(['/categories', '/categories']);
        } finally {
            t.mock.timers.reset();
        }
    })
);
