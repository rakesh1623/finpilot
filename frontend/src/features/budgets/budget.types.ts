
export type BudgetStatus =
    | "ON_TRACK"
    | "WARNING"
    | "EXCEEDED";

export interface Budget {
    id: string;
    userId: string;
    categoryId: string;
    monthlyLimit: string;
    month: number;
    year: number;

    category: {
        id: string;
        name: string;
    };

    spent: string;
    remaining: string;
    percentageUsed: number;
    status: BudgetStatus;

    createdAt?: string;
    updatedAt?: string;
}

export interface BudgetsResponse {
    budgets: Budget[];
}

export interface BudgetResponse {
    budget: Budget;
}

export interface BudgetQuery {
    month: number;
    year: number;
}

export interface CreateBudgetRequest {
    categoryId: string;
    monthlyLimit: string;
    month: number;
    year: number;
}

export interface UpdateBudgetRequest {
    monthlyLimit: string;
}

export interface UpdateBudgetArgs {
    id: string;
    body: UpdateBudgetRequest;
}

export interface BudgetSummary {
    totalBudget: number;
    totalSpent: number;
    totalRemaining: number;
    utilization: number;
    totalBudgets: number;
    onTrackCount: number;
    warningCount: number;
    exceededCount: number;
}
