// Source-level guardrails; runtime cache behavior is tested separately.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
const dashboard = read('features/analytics/components/financial-dashboard.tsx');
const txPage = read('features/transactions/components/transactions-page.tsx');
const base = read('store/api/baseApi.ts');
test('category options share unfiltered currentData and direction filter', () => {
    const hook=read('features/categories/use-category-options.ts');
    assert.match(hook,/useGetCategoriesQuery\(\{\}, \{ skip \}\)/);
    assert.match(hook,/query\.currentData\?\.data\.categories/);
    assert.match(hook,/category\.type === type/);
    for (const [file,pattern] of [
        ['features/transactions/components/transaction-dialog.tsx',/useCategoryOptions\(selectedType, !open\)/],
        ['features/budgets/components/budget-dialog.tsx',/useCategoryOptions\("EXPENSE", !open \|\| isEditing\)/],
        ['features/receipts/components/receipt-review-form.tsx',/useCategoryOptions\(type\)/],
    ]) assert.match(read(file),pattern);
});
test('transaction search retains debounce, page reset, invalid-date skip and currentData', () => {
    assert.match(txPage,/useDebounce\(\s*filters\.search\.trim\(\),\s*400/);
    assert.match(txPage,/skip: invalidDateRange \|\| isSearchPending/);
    assert.match(txPage,/setFilters\(nextFilters\);\s*setPage\(1\)/);
    assert.match(txPage,/transactionsQuery\.currentData/);
});
test('dashboard retains current-argument data and refresh controls', () => {
    for(const q of ['overview','categories','trends','budgets','recent']) {
        assert.match(dashboard,new RegExp(q+'Query\\.currentData'));
        assert.match(dashboard,new RegExp(q+'Query\\.refetch\\(\\)'));
    }
    assert.match(dashboard,/refetchOnFocus: true/); assert.match(dashboard,/refetchOnReconnect: true/);
});
test('dashboard memo boundaries and stable retry callbacks are module-scoped', () => {
    const before=dashboard.split('export function FinancialDashboard')[0];
    for(const name of ['FinancialSummary','CashFlowSummary','LazyMonthlyTrends','LazySpendingBreakdown','BudgetUtilization','RecentTransactions','DashboardFilters']) {
        assert.ok(before.includes(`memo(${name})`)); assert.ok(dashboard.includes(`<Memo${name}`));
    }
    for(const name of ['Overview','Categories','Trends','Budgets','Recent']) assert.match(dashboard,new RegExp('onRetry=\\{retry'+name+'\\}'));
    assert.match(txPage,/const MemoTransactionTable = memo\(TransactionTable\)/);
    assert.match(txPage,/const handleEdit = useCallback/);
});
test('charts remain dynamically imported and memoize derived data', () => {
    const lazy=read('features/analytics/components/lazy-charts.tsx');
    for(const name of ['monthly-trends','spending-breakdown']) {
        assert.ok(lazy.includes(`import("./${name}")`));
        assert.match(read(`features/analytics/components/${name}.tsx`),/const chartData = useMemo/);
    }
    assert.equal((lazy.match(/ssr: false/g)||[]).length,2);
});
test('auth guard and reset logic remain present, auth query retains zero unused lifetime', () => {
    assert.match(base,/x-finpilot-user-id/); assert.match(base,/startedAuth !== currentAuth/);
    assert.match(base,/baseApi\.util\.resetApiState\(\)/); assert.match(base,/credentials: "include"/);
    assert.match(read('features/auth/authApi.ts'),/keepUnusedDataFor: 0/);
    for(const p of ['features/auth/components/login-form.tsx','features/auth/components/register-form.tsx','components/providers/auth-provider.tsx']) assert.match(read(p),/resetApiState\(\)/);
});
test('cache freshness does not override explicit review refetch behavior', () => {
    assert.match(base,/refetchOnMountOrArgChange: 60/);
    for(const p of ['features/imports/components/import-preview.tsx','features/imports/components/transaction-review-centre.tsx','features/receipts/components/receipt-review.tsx']) assert.match(read(p),/refetchOnMountOrArgChange: true/);
});
test('Intl formatter cache is bounded and UTC formatting is preserved', () => {
    const f=read('lib/formatters.ts');
    assert.match(f,/MAX_CURRENCY_FORMATTERS = 32/); assert.match(f,/currencyFormatters\.delete\(oldest\.value\)/);
    assert.match(f,/timeZone: "UTC"/); assert.match(f,/currencyFormatter\(currency\)\.format\(value\)/);
});
