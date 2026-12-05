import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import type { Prisma } from "../generated/prisma/index.js";

// No production service imports until the opt-in and database checks pass.
test("FinPilot import integrity against PostgreSQL", {
    skip: process.env.FINPILOT_RUN_DB_TESTS !== "1",
    timeout: 900_000,
}, async t => {
    assert.equal(process.env.NODE_ENV, "test", "Set NODE_ENV=test");
    const url = process.env.DATABASE_URL;
    assert.ok(url && process.env.FINPILOT_TEST_DATABASE_URL === url,
        "Explicitly set DATABASE_URL and FINPILOT_TEST_DATABASE_URL to the same disposable database");
    assert.ok(["postgresql:", "postgres:"].includes(new URL(url).protocol), "PostgreSQL required");
    // Isolated test process only; never use or print a production signing key.
    process.env.IMPORT_INTEGRITY_SECRET = randomBytes(32).toString("hex");
    process.env.IMPORT_SOURCE_SECRET = randomBytes(32).toString("hex");

    const { prisma } = await import("../src/lib/prisma.js");
    const { AppError } = await import("../src/utils/AppError.js");
    const { confirmImport, cancelImport, prepareImport, getImportPreview, listImports } = await import("../src/modules/imports/import.service.js");
    const { confirmStatementImport } = await import("../src/modules/imports/confirmation/statement-confirm.service.js");
    const { reviewTransaction, bulkReviewTransactions, getTransactionReviews } = await import("../src/modules/imports/review/review.service.js");
    const { sealNewStatement } = await import("../src/modules/imports/source/statement-integrity.service.js");
    const { lockStatementAccount } = await import("../src/modules/imports/source/fallback-duplicate.service.js");
    const { generateSourceFingerprint } = await import("../src/modules/imports/source/source-fingerprint.js");
    const { generateTransactionFingerprint } = await import("../src/modules/imports/import.fingerprint.js");
    const { getOverview, getBudgetAnalytics } = await import("../src/modules/analytics/analytics.service.js");
    const { searchFinancialTransactions } = await import("../src/modules/ai/financial-tools.service.js");
    const { createBudget } = await import("../src/modules/budgets/budget.service.js");

    const userIds: string[] = [];
    const period = { month: 11, year: 2026 };
    const date = "2026-11-15";
    const page = { page: 1, limit: 100 };
    const hash = (s: string) => createHash("sha256").update(s).digest("hex");
    const isError = (status: number, pattern?: RegExp) => (error: unknown) => {
        assert.ok(error instanceof AppError, "Expected application error, not a connection or timeout failure");
        // Accommodate the two common AppError property names without weakening the status assertion.
        const e = error as Error & { statusCode?: number; status?: number };
        assert.equal(e.statusCode ?? e.status, status);
        if (pattern) assert.match(e.message, pattern);
        return true;
    };
    const reject = (p: Promise<unknown>, status: number, pattern?: RegExp) => assert.rejects(p, isError(status, pattern));
    const createUser = async () => {
        const user = await prisma.user.create({ data: {
            name: "FinPilot isolated import test", email: `import-test-${randomUUID()}@example.invalid`,
            passwordHash: "not-a-valid-password-hash",
        } });
        userIds.push(user.id);
        const category = await prisma.category.create({ data: { userId: user.id, name: "Fixture expense", type: "EXPENSE" } });
        return { userId: user.id, categoryId: category.id, account: hash(user.id + ":fixture-account") };
    };
    type Owner = Awaited<ReturnType<typeof createUser>>;
    type Spec = { reference?: string; amount?: string; nature?: "REGULAR" | "INVESTMENT"; exact?: boolean; rejected?: boolean };
    // Signed synthetic staging fixture. Uses real seal and fingerprint functions;
    // deliberately bypasses PDF/XLSX parsing to isolate confirmation and review.
    async function stage(owner: Owner, specs: Spec[] = [{}], documentType: "PDF" | "XLSX" = "PDF") {
        let balance = 100000n;
        let debit = 0n;
        const format = (n: bigint) => `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
        const rows: Prisma.TransactionImportCreateManyImportBatchInput[] = specs.map((spec, i) => {
            const amount = spec.amount ?? "10.25";
            const paise = BigInt(amount.replace(".", "")); // fixture amounts always have exactly 2 decimal places
            balance -= paise; debit += paise;
            const reference = spec.reference ?? `REF${randomBytes(8).toString("hex").toUpperCase()}`;
            const description = "integrity-fixture expense";
            const rawData = { date, description, sourceDescription: description, amount, type: "EXPENSE", currency: "INR", sourceBank: "HDFC", reference, balance: format(balance), sourcePage: documentType === "PDF" ? "1" : "", sourceEndPage: documentType === "PDF" ? "1" : "", suggestedPaymentMethod: "UPI", statementReviewRequired: "true" };
            if (spec.rejected) return { rowNumber: i + 1, rawData, normalizedData: {}, fingerprint: `invalid:${randomUUID()}`, status: "REJECTED", errorMessage: "Synthetic rejected row" };
            const normalizedData = { date, description, amount, type: "EXPENSE" as const, currency: "INR" as const, merchant: null, category: "Fixture expense", categoryId: owner.categoryId };
            const sourceFingerprint = generateSourceFingerprint(owner.account, rawData);
            if (reference !== "0") assert.ok(sourceFingerprint, "Fixture strong identity must be generated");
            else assert.equal(sourceFingerprint, null);
            const sourceMetadata = { originalNarration: description, reference, originalDate: date, originalAmount: amount, originalType: "EXPENSE", currency: "INR", balance: rawData.balance, sourcePage: rawData.sourcePage, sourceEndPage: rawData.sourceEndPage };
            return { rowNumber: i + 1, rawData, normalizedData, fingerprint: generateTransactionFingerprint(normalizedData), sourceFingerprint, sourceMetadata,
                status: spec.exact ? "DUPLICATE" : "PENDING", reviewStatus: spec.exact ? "NOT_REQUIRED" : "PENDING", duplicateMatch: spec.exact ? "EXACT" : sourceFingerprint ? "NONE" : "POSSIBLE", suggestedNature: spec.nature ?? "REGULAR" };
        });
        const data = { id: randomUUID(), userId: owner.userId, filename: `fixture.${documentType.toLowerCase()}`, status: "REVIEW" as const, totalRows: rows.length, sourceFormat: "BANK_STATEMENT" as const, documentType, sourceBank: "HDFC", sourceAccountId: owner.account, sourceAccountLast4: "0001", fileHash: hash(randomUUID()), reconciliation: { status: "PASSED", transactionCount: rows.length, summaryVerified: true, errors: [], balanceMismatchCount: 0, debitCount: rows.length, creditCount: 0, debitTotal: format(debit), creditTotal: "0.00", openingBalance: "1000.00", closingBalance: format(balance) } };
        // Narrow JSON inputs to the structural snapshot expected by the seal.
        const sourceIntegritySeal = sealNewStatement(data, rows.map(r => ({ ...r, status: r.status ?? "PENDING" })));
        return prisma.importBatch.create({ data: { ...data, sourceIntegritySeal, rows: { createMany: { data: rows } } }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
    }
    type Batch = Awaited<ReturnType<typeof stage>>;
    const approve = (o: Owner, b: Batch, i = 0) => reviewTransaction(o.userId, b.id, b.rows[i].id, { action: "APPROVE", expectedVersion: b.rows[i].reviewVersion, ...(b.rows[i].duplicateMatch === "POSSIBLE" ? { duplicateResolution: "KEEP" as const } : {}) });
    const snapshot = async (o: Owner, id: string) => ({
        batch: await prisma.importBatch.findUniqueOrThrow({ where: { id } }),
        rows: await prisma.transactionImport.findMany({ where: { importBatchId: id }, orderBy: { rowNumber: "asc" } }),
        transactions: await prisma.transaction.findMany({ where: { userId: o.userId }, orderBy: { id: "asc" } }),
        overview: await getOverview(o.userId, period),
        budgets: await getBudgetAnalytics(o.userId, period),
    });
    async function unchanged(o: Owner, b: Batch, operation: () => Promise<unknown>, status = 409, pattern?: RegExp) {
        const before = await snapshot(o, b.id);
        await reject(operation(), status, pattern);
        assert.deepEqual(await snapshot(o, b.id), before);
        assert.equal(before.batch.status, "REVIEW");
    }
    async function final(o: Owner, id: string, counts: [number, number, number, number]) {
        const b = await prisma.importBatch.findUniqueOrThrow({ where: { id }, include: { rows: true } });
        assert.equal(b.status, "COMPLETED"); assert.ok(b.completedAt);
        assert.deepEqual([b.importedRows, b.excludedRows, b.duplicateRows, b.rejectedRows], counts);
        assert.equal(counts.reduce((a, n) => a + n, 0), b.totalRows);
        assert.equal(b.rows.length, b.totalRows);
        const statuses = ["IMPORTED", "EXCLUDED", "DUPLICATE", "REJECTED"];
        statuses.forEach((s, i) => assert.equal(b.rows.filter(r => r.status === s).length, counts[i]));
        const links = b.rows.filter(r => r.status === "IMPORTED").map(r => r.transactionId!);
        assert.ok(links.every(Boolean)); assert.equal(new Set(links).size, links.length);
        assert.equal(await prisma.transaction.count({ where: { userId: o.userId, id: { in: links } } }), links.length);
        assert.ok(b.rows.filter(r => r.status !== "IMPORTED").every(r => r.transactionId === null));
        return b;
    }
    const count = (o: Owner) => prisma.transaction.count({ where: { userId: o.userId } });
    const settle = <T>(tasks: Promise<T>[]) => Promise.allSettled(tasks);
    const rejected = (r: PromiseSettledResult<unknown>, status: number) => { assert.equal(r.status, "rejected"); if (r.status === "rejected") isError(status)(r.reason); };

    try {
        await t.test("pending review rejects and rolls back the PROCESSING claim", async () => {
            const o = await createUser(), b = await stage(o);
            await unchanged(o, b, () => confirmImport(o.userId, b.id));
        });
        await t.test("simultaneous stale review edits: exactly one succeeds", async () => {
            const o = await createUser(), b = await stage(o);
            const results = await settle(["first", "second"].map(merchant => reviewTransaction(o.userId, b.id, b.rows[0].id, { action: "SAVE", expectedVersion: 0, changes: { merchant } })));
            assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
            rejected(results.find(r => r.status === "rejected")!, 409);
            const row = await prisma.transactionImport.findUniqueOrThrow({ where: { id: b.rows[0].id } });
            assert.equal(row.reviewVersion, 1);
            const winner = results.findIndex(r => r.status === "fulfilled");
            assert.equal((row.reviewedData as { merchant: string }).merchant, ["first", "second"][winner]);
            assert.equal(await count(o), 0);
        });
        await t.test("bulk review rolls back earlier successful row when later row is stale", async () => {
            const o = await createUser(), b = await stage(o, [{}, {}]);
            await unchanged(o, b, () => bulkReviewTransactions(o.userId, b.id, { action: "APPROVE", rows: [{ rowId: b.rows[0].id, expectedVersion: 0 }, { rowId: b.rows[1].id, expectedVersion: 1 }] }));
        });
        await t.test("three concurrent confirmations and retry create exactly one transaction", async () => {
            const o = await createUser(), b = await stage(o); await approve(o, b);
            const results = await Promise.all(Array.from({ length: 3 }, () => confirmImport(o.userId, b.id)));
            assert.equal(results.filter(r => !r.alreadyCompleted).length, 1);
            assert.ok(results.every(r => r.batch.id === b.id && r.importedRows === 1));
            assert.equal(await count(o), 1); await final(o, b.id, [1,0,0,0]);
            const before = await snapshot(o, b.id);
            assert.equal((await confirmImport(o.userId, b.id)).alreadyCompleted, true);
            assert.deepEqual(await snapshot(o, b.id), before);
        });
        await t.test("review reset versus confirmation: only a valid serial outcome survives", async () => {
            const o = await createUser(), b = await stage(o); await approve(o, b);
            const [confirmation, reset] = await Promise.allSettled([confirmImport(o.userId, b.id), reviewTransaction(o.userId, b.id, b.rows[0].id, { action: "RESET", expectedVersion: 1 })]);
            if (confirmation.status === "fulfilled") { rejected(reset, 409); await final(o, b.id, [1,0,0,0]); assert.equal(await count(o), 1); }
            else { rejected(confirmation, 409); assert.equal(reset.status, "fulfilled"); const s = await snapshot(o, b.id); assert.equal(s.batch.status, "REVIEW"); assert.equal(s.rows[0].reviewStatus, "PENDING"); assert.equal(s.rows[0].reviewVersion, 2); assert.equal(s.transactions.length, 0); }
        });
        await t.test("bulk approval versus confirmation preserves an atomic review decision", async () => {
            const o = await createUser(), b = await stage(o,[{},{}]);
            const [confirmation, bulk] = await Promise.allSettled([confirmImport(o.userId,b.id),bulkReviewTransactions(o.userId,b.id,{action:"APPROVE",rows:b.rows.map(r=>({rowId:r.id,expectedVersion:0}))})]);
            assert.equal(bulk.status,"fulfilled");
            if (confirmation.status === "rejected") {
                isError(409)(confirmation.reason);
                const s = await snapshot(o,b.id); assert.equal(s.batch.status,"REVIEW"); assert.equal(s.transactions.length,0);
                assert.ok(s.rows.every(r=>r.reviewStatus === "APPROVED" && r.reviewVersion === 1));
                await confirmImport(o.userId,b.id);
            }
            await final(o,b.id,[2,0,0,0]); assert.equal(await count(o),2);
        });
        await t.test("account advisory lock excludes another connection and releases on commit", async () => {
            const o = await createUser();
            const key = JSON.stringify(["finpilot-statement-account-v1",o.userId,o.account]);
            const tryLock = (tx: Prisma.TransactionClient, value: string) => tx.$queryRaw<{ acquired: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtextextended(${value}, 0)) AS acquired`;
            await prisma.$transaction(async tx => {
                await lockStatementAccount(tx,o.userId,o.account);
                // Nested root-client transaction uses a separate connection while tx holds the lock.
                await prisma.$transaction(async contender => {
                    assert.equal((await tryLock(contender,key))[0].acquired,false);
                    assert.equal((await tryLock(contender,JSON.stringify(["finpilot-statement-account-v1",o.userId,hash(o.account+"other")])))[0].acquired,true);
                },{maxWait:10000,timeout:15000});
            },{maxWait:10000,timeout:30000});
            await prisma.$transaction(async tx => { assert.equal((await tryLock(tx,key))[0].acquired,true); });
        });
        await t.test("cancel versus confirmation cannot leave orphan financial records", async () => {
            const o = await createUser(), b = await stage(o); await approve(o, b);
            const [confirmation, cancellation] = await Promise.allSettled([confirmImport(o.userId, b.id), cancelImport(o.userId, b.id)]);
            if (confirmation.status === "fulfilled") { rejected(cancellation, 409); await final(o, b.id, [1,0,0,0]); assert.equal(await count(o), 1); }
            else { rejected(confirmation, 404); assert.equal(cancellation.status, "fulfilled"); assert.equal(await prisma.importBatch.count({ where: { id: b.id } }), 0); assert.equal(await prisma.transactionImport.count({ where: { importBatchId: b.id } }), 0); assert.equal(await count(o), 0); }
        });
        await t.test("overlapping strong identities in PDF/XLSX-labelled batches import once", async () => {
            const o = await createUser(), a = await stage(o, [{ reference: "REF123456" }]), b = await stage(o, [{ reference: "REF123456" }], "XLSX");
            assert.equal(a.rows[0].sourceFingerprint, b.rows[0].sourceFingerprint);
            await approve(o, a); await approve(o, b);
            const results = await Promise.all([confirmImport(o.userId, a.id), confirmImport(o.userId, b.id)]);
            assert.equal(results.reduce((n,r) => n+r.importedRows, 0), 1); assert.equal(await count(o), 1);
            for (const r of results) await final(o, r.batch.id, [r.importedRows,0,1-r.importedRows,0]);
        });
        await t.test("overlapping weak identities require a new review after the first commits", async () => {
            const o = await createUser(), a = await stage(o, [{ reference: "0" }]), b = await stage(o, [{ reference: "0" }], "XLSX");
            await approve(o,a); await approve(o,b);
            const results = await settle([confirmImport(o.userId,a.id), confirmImport(o.userId,b.id)]);
            assert.equal(results.filter(r=>r.status === "fulfilled").length, 1);
            const loser = results.findIndex(r=>r.status === "rejected");
            const failure = results[loser]; if (failure.status === "rejected") isError(409, /new possible duplicate/i)(failure.reason);
            const failed = [a,b][loser]; const winner = [a,b][1-loser];
            await final(o,winner.id,[1,0,0,0]); assert.equal(await count(o),1);
            const s = await snapshot(o,failed.id); assert.equal(s.batch.status,"REVIEW"); assert.equal(s.rows[0].reviewStatus,"APPROVED"); assert.equal(s.rows[0].transactionId,null);
            await unchanged(o,failed,()=>confirmImport(o.userId,failed.id),409,/new possible duplicate/i);
        });
        await t.test("tampered source data fails without changing review or financial state", async () => {
            const o = await createUser(), b = await stage(o); await approve(o,b);
            await prisma.transactionImport.update({ where: { id: b.rows[0].id }, data: { normalizedData: { ...(b.rows[0].normalizedData as Prisma.JsonObject), amount: "99.99" } } });
            await unchanged(o,b,()=>confirmImport(o.userId,b.id),409,/integrity/i);
        });
        await t.test("category deleted after approval blocks confirmation atomically", async () => {
            const o = await createUser(), b = await stage(o); await approve(o,b);
            await prisma.category.delete({ where: { id: o.categoryId } });
            await unchanged(o,b,()=>confirmImport(o.userId,b.id),409,/category/i);
        });
        await t.test("actual PostgreSQL unique conflict aborts all inserts and batch claim", async () => {
            const o = await createUser(), other = await createUser(), b = await stage(o,[{},{}]);
            await approve(o,b,0); await approve(o,b,1);
            // Deliberately inconsistent test-only data: the global unique source fingerprint
            // belongs to another owner. The scoped duplicate query must not see it.
            await prisma.transaction.create({ data: { userId: other.userId, amount: "10.25", type: "EXPENSE", description: "collision fixture", transactionDate: new Date(date), sourceFingerprint: b.rows[1].sourceFingerprint } });
            await unchanged(o,b,()=>confirmImport(o.userId,b.id),409,/identity conflict/i);
            assert.equal(await count(other),1);
        });
        await t.test("late injected failure after real writes rolls back transactions, links and completion", async () => {
            const o = await createUser(), b = await stage(o,[{},{}]); await approve(o,b,0); await approve(o,b,1);
            const before = await snapshot(o,b.id); const fault = new Error("TEST_ONLY_LATE_FAILURE");
            // Test the real inner confirmation service in a real outer transaction.
            // No production hooks, database triggers, or mocks are installed.
            await assert.rejects(prisma.$transaction(async tx => {
                await tx.$queryRaw`SELECT "id" FROM "ImportBatch" WHERE "id" = ${b.id} AND "userId" = ${o.userId} FOR UPDATE`;
                const batch = await tx.importBatch.findUniqueOrThrow({ where: { id: b.id } });
                await tx.importBatch.update({ where: { id: b.id }, data: { status: "PROCESSING" } });
                const result = await confirmStatementImport(tx,o.userId,batch);
                assert.equal(result.importedRows,2); assert.equal(result.batch.status,"COMPLETED");
                assert.equal(await tx.transaction.count({ where: { userId: o.userId } }),2);
                assert.equal(await tx.transactionImport.count({ where: { importBatchId: b.id, status: "IMPORTED" } }),2);
                throw fault;
            }, { isolationLevel: "ReadCommitted", maxWait: 10000, timeout: 60000 }), e => e === fault);
            assert.deepEqual(await snapshot(o,b.id),before);
            await confirmImport(o.userId,b.id); await final(o,b.id,[2,0,0,0]);
        });
        await t.test("foreign user cannot read, review, bulk review, confirm or cancel a batch", async () => {
            const o = await createUser(), other = await createUser(), b = await stage(o); const before = await snapshot(o,b.id);
            await reject(getImportPreview(other.userId,b.id,page),404);
            await reject(getTransactionReviews(other.userId,b.id,page),404);
            await reject(reviewTransaction(other.userId,b.id,b.rows[0].id,{ action:"APPROVE",expectedVersion:0 }),404);
            await reject(bulkReviewTransactions(other.userId,b.id,{ action:"APPROVE",rows:[{rowId:b.rows[0].id,expectedVersion:0}]}),404);
            await reject(confirmImport(other.userId,b.id),404); await reject(cancelImport(other.userId,b.id),404);
            assert.equal((await listImports(other.userId,1,100)).imports.length,0); assert.deepEqual(await snapshot(o,b.id),before); assert.equal(await count(other),0);
        });
        await t.test("mixed final outcomes reconcile with dashboard, budgets, AI and history", async () => {
            const o = await createUser();
            await createBudget(o.userId,{categoryId:o.categoryId,monthlyLimit:"100.00",...period});
            const prior = await stage(o,[{reference:"REFEXACT123"}]); await approve(o,prior); await confirmImport(o.userId,prior.id);
            const b = await stage(o,[{reference:"REFEXACT123",exact:true},{amount:"20.10"},{amount:"30.20",nature:"INVESTMENT"},{amount:"40.30"},{rejected:true}]);
            await approve(o,b,1); await approve(o,b,2);
            await reviewTransaction(o.userId,b.id,b.rows[3].id,{action:"EXCLUDE",expectedVersion:0});
            const result = await confirmImport(o.userId,b.id); assert.equal(result.importedRows,2); await final(o,b.id,[2,1,1,1]); assert.equal(await count(o),3);
            const overview = await getOverview(o.userId,period); assert.equal(overview.expenses,"30.35"); assert.equal(overview.cashFlow.outflow,"60.55");
            const budget = (await getBudgetAnalytics(o.userId,period)).budgets[0]; assert.equal(budget.spent,"30.35"); assert.equal(budget.remaining,"69.65");
            const ai = await searchFinancialTransactions(o.userId,{search:"integrity-fixture",type:null,...period,limit:1}); assert.equal(ai.totalMatches,3); assert.equal(ai.regularExpenses,"30.35"); assert.equal(ai.totalOutflow,"60.55");
            const preview = await getImportPreview(o.userId,b.id,{page:2,limit:1}); assert.equal(preview.summary.imported,2); assert.equal(preview.summary.excluded,1); assert.equal(preview.summary.duplicates,1); assert.equal(preview.summary.rejected,1);
            const history = (await listImports(o.userId,1,100)).imports.find(x=>x.id===b.id)!; assert.equal(history.historySummary.imported,2); assert.equal(history.historySummary.excluded,1); assert.equal(history.historySummary.duplicates,1); assert.equal(history.historySummary.rejected,1);
            await reject(reviewTransaction(o.userId,b.id,b.rows[1].id,{action:"RESET",expectedVersion:1}),409);
        });
        await t.test("zero-import finalization works for excluded-only and exact-only batches", async () => {
            const o = await createUser(), a = await stage(o,[{reference:"REFZERO123"}]);
            await approve(o,a); await confirmImport(o.userId,a.id);
            const excluded = await stage(o);
            await reviewTransaction(o.userId,excluded.id,excluded.rows[0].id,{action:"EXCLUDE",expectedVersion:0});
            assert.equal((await confirmImport(o.userId,excluded.id)).importedRows,0); await final(o,excluded.id,[0,1,0,0]);
            const exact = await stage(o,[{reference:"REFZERO123",exact:true}]);
            assert.equal((await confirmImport(o.userId,exact.id)).importedRows,0); await final(o,exact.id,[0,0,1,0]);
            assert.equal(await count(o),1);
        });
        await t.test("distinct strong references preserve identical legacy financial fields", async () => {
            const o = await createUser(), a = await stage(o,[{reference:"REFDISTINCT1"}]), b = await stage(o,[{reference:"REFDISTINCT2"}]);
            assert.equal(a.rows[0].fingerprint,b.rows[0].fingerprint); assert.notEqual(a.rows[0].sourceFingerprint,b.rows[0].sourceFingerprint);
            await approve(o,a); await approve(o,b); await Promise.all([confirmImport(o.userId,a.id),confirmImport(o.userId,b.id)]);
            await final(o,a.id,[1,0,0,0]); await final(o,b.id,[1,0,0,0]); assert.equal(await count(o),2);
        });
        await t.test("real CSV parsing and concurrent template confirmation remain compatible", async () => {
            const o = await createUser();
            const csv = Buffer.from("date,description,amount,type,merchant,category,currency\n2026-11-15,integrity-fixture CSV,12.34,EXPENSE,Fixture,Fixture expense,INR\n");
            const a = await prepareImport(o.userId,"fixture.csv",csv); assert.equal(a.batch.sourceFormat,"TRANSACTION_TEMPLATE"); assert.equal(a.summary.readyToImport,1);
            const b = await prepareImport(o.userId,"fixture.csv",csv); assert.equal(b.summary.readyToImport,1);
            const results = await Promise.all([confirmImport(o.userId,a.batch.id),confirmImport(o.userId,b.batch.id)]);
            assert.equal(results.reduce((n,r)=>n+r.importedRows,0),1); assert.equal(await count(o),1);
            for(const r of results) await final(o,r.batch.id,[r.importedRows,0,1-r.importedRows,0]);
        });
    } finally {
        try { if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } }); }
        finally { await prisma.$disconnect(); }
    }
});
