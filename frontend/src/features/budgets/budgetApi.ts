
import { baseApi } from "@/store/api/baseApi";

import type {
    ApiResponse,
} from "@/types/api.types";

import type {
    BudgetsResponse,
    BudgetResponse,
    BudgetQuery,
    CreateBudgetRequest,
    UpdateBudgetArgs,
} from "./budget.types";

export const budgetApi = baseApi.injectEndpoints({
    endpoints: (builder) => ({
        getBudgets: builder.query<
            ApiResponse<BudgetsResponse>,
            BudgetQuery
        >({
            query: (params) => ({
                url: "/budgets",
                params,
            }),

            providesTags: ["Budget"],
        }),

        getBudget: builder.query<
            ApiResponse<BudgetResponse>,
            string
        >({
            query: (id) => `/budgets/${id}`,

            providesTags: (_result, _error, id) => [
                { type: "Budget", id },
            ],
        }),

        createBudget: builder.mutation<
            ApiResponse<BudgetResponse>,
            CreateBudgetRequest
        >({
            query: (body) => ({
                url: "/budgets",
                method: "POST",
                body,
            }),

            invalidatesTags: (_result, error) =>
                error
                    ? []
                    : ["Budget", "Analytics"],
        }),

        updateBudget: builder.mutation<
            ApiResponse<BudgetResponse>,
            UpdateBudgetArgs
        >({
            query: ({ id, body }) => ({
                url: `/budgets/${id}`,
                method: "PATCH",
                body,
            }),

            invalidatesTags: (_result, error) =>
                error
                    ? []
                    : ["Budget", "Analytics"],
        }),

        deleteBudget: builder.mutation<
            {
                success: boolean;
                message?: string;
            },
            string
        >({
            query: (id) => ({
                url: `/budgets/${id}`,
                method: "DELETE",
            }),

            invalidatesTags: (_result, error) =>
                error
                    ? []
                    : ["Budget", "Analytics"],
        }),
    }),
});

export const {
    useGetBudgetsQuery,
    useGetBudgetQuery,
    useCreateBudgetMutation,
    useUpdateBudgetMutation,
    useDeleteBudgetMutation,
} = budgetApi;
