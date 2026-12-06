import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTransactionSchema, updateTransactionSchema } from "../src/modules/transactions/transaction.validation.js";
import { registerSchema, loginSchema } from "../src/modules/auth/auth.validation.js";
import { createBudgetSchema } from "../src/modules/budgets/budget.validation.js";
import { createCategorySchema } from "../src/modules/categories/category.validation.js";
import { chatSchema, searchTransactionsSchema } from "../src/modules/ai/ai.validation.js";
import { updateReceiptSchema } from "../src/modules/receipts/receipt.validation.js";
import { reviewActionSchema, bulkReviewSchema } from "../src/modules/imports/review/review.validation.js";

const userId = randomUUID();
const transaction = { amount: "12.34", description: "Synthetic", type: "EXPENSE", transactionDate: "2026-11-15" };
const login = { email: "test@example.invalid", password: "synthetic passphrase" };
const reject = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) => assert.equal(schema.safeParse(value).success, false);

test("transaction create rejects ownership and server-managed source fields", () => {
    for (const fields of [{ userId }, { id: randomUUID() }, { sourceFingerprint: "forged" }, { nature: "TRANSFER" }, { user: { connect: { id: userId } } }]) reject(createTransactionSchema, { ...transaction, ...fields });
});
test("transaction patch rejects ownership and nested relation assignment", () => {
    for (const fields of [{ userId }, { category: { connect: { id: randomUUID() } } }, { fingerprint: "forged" }]) reject(updateTransactionSchema, { description: "Updated", ...fields });
});
test("transaction patch does not implicitly change currency", () => assert.deepEqual(updateTransactionSchema.parse({ description: "Updated" }), { description: "Updated" }));
test("empty transaction patch is rejected", () => reject(updateTransactionSchema, {}));
test("transaction creation retains default INR", () => assert.equal(createTransactionSchema.parse(transaction).currency, "INR"));
test("register and login reject injected owner and session fields", () => {
    reject(registerSchema, { ...login, name: "Test user", userId });
    reject(loginSchema, { ...login, sid: randomUUID() });
});
test("category and budget reject ownership fields", () => {
    reject(createCategorySchema, { name: "Synthetic", type: "EXPENSE", userId });
    reject(createBudgetSchema, { categoryId: randomUUID(), monthlyLimit: "100.00", month: 11, year: 2026, userId });
});
test("receipt update rejects transaction links and ownership fields", () => {
    reject(updateReceiptSchema, { amount: "12.34", userId });
    reject(updateReceiptSchema, { amount: "12.34", transactionId: randomUUID() });
});
test("review update rejects nested source and ownership fields", () => {
    reject(reviewActionSchema, { action: "SAVE", expectedVersion: 0, changes: { description: "Updated", userId } });
    reject(bulkReviewSchema, { action: "EXCLUDE", rows: [{ rowId: randomUUID(), expectedVersion: 0, userId }] });
});
test("chat and financial tool inputs cannot override authenticated user", () => {
    reject(chatSchema, { message: "Synthetic", userId });
    reject(searchTransactionsSchema, { search: "Synthetic", type: null, month: null, year: null, limit: 10, userId });
});
