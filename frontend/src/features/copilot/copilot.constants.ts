export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export const CONVERSATION_PAGE_SIZE = 20;

export const MESSAGE_HISTORY_LIMIT = 100;

export const STREAM_TIMEOUT_MS = 130_000;

export const SUGGESTED_PROMPTS = [
    {
        title: "Analyze my spending",
        description: "Understand where your money goes",
        prompt:
            "Analyze my spending this month and identify my largest expense categories.",
    },
    {
        title: "Review my budgets",
        description: "Find categories approaching their limits",
        prompt:
            "Review my budgets for this month and identify any overspending risks.",
    },
    {
        title: "Compare monthly expenses",
        description: "Discover changes in spending patterns",
        prompt:
            "Compare my spending this month with the previous month.",
    },
    {
        title: "Improve my savings",
        description: "Find practical opportunities to save",
        prompt:
            "Analyze my income, expenses and savings and suggest practical ways to improve my savings.",
    },
    {
        title: "Find largest expenses",
        description: "Identify your biggest transactions",
        prompt:
            "Show me my five largest expenses this month.",
    },
    {
        title: "Spending trends",
        description: "Understand long-term financial patterns",
        prompt:
            "Analyze my spending trends over the last six months.",
    },
] as const;

export const FINANCIAL_TOOL_LABELS: Record<
    string,
    string
> = {
    get_financial_overview:
        "Analyzing financial overview",

    get_category_spending:
        "Analyzing category spending",

    get_budget_status:
        "Checking budget utilization",

    compare_monthly_spending:
        "Comparing monthly spending",

    get_spending_trends:
        "Analyzing spending trends",

    search_transactions:
        "Searching transactions",

    get_top_expenses:
        "Identifying largest expenses",

    get_budget_recommendations:
        "Evaluating budget recommendations",

    get_savings_analysis:
        "Analyzing savings performance",
};