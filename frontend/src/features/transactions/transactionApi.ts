
import { baseApi } from "@/store/api/baseApi";

import type {
    ApiResponse,
} from "@/types/api.types";

import type {
    TransactionsResponse,
    TransactionResponse,
    TransactionQuery,
    CreateTransactionRequest,
    UpdateTransactionArgs,
} from "./transaction.types";

export const transactionApi =
    baseApi.injectEndpoints({
        endpoints: (builder) => ({
            getTransactions: builder.query<
                ApiResponse<TransactionsResponse>,
                TransactionQuery
            >({
                query: (params) => ({
                    url: "/transactions",
                    params,
                }),

                providesTags: [{ type: "Transaction", id: "LIST" }],
            }),

            getTransaction: builder.query<
                ApiResponse<TransactionResponse>,
                string
            >({
                query: (id) => `/transactions/${id}`,

                providesTags: (_result, _error, id) => [
                    { type: "Transaction", id },
                ],
            }),

            createTransaction: builder.mutation<
                ApiResponse<TransactionResponse>,
                CreateTransactionRequest
            >({
                query: (body) => ({
                    url: "/transactions",
                    method: "POST",
                    body,
                }),

                invalidatesTags: (_result, error) =>
                    error
                        ? []
                        : [{ type: "Transaction", id: "LIST" }, "Analytics", "Budget"],
            }),

            updateTransaction: builder.mutation<
                ApiResponse<TransactionResponse>,
                UpdateTransactionArgs
            >({
                query: ({ id, body }) => ({
                    url: `/transactions/${id}`,
                    method: "PATCH",
                    body,
                }),

                invalidatesTags: (_result, error, { id }) =>
                    error
                        ? []
                        : [{ type: "Transaction", id: "LIST" }, { type: "Transaction", id }, "Analytics", "Budget"],
            }),

            deleteTransaction: builder.mutation<
                {
                    success: boolean;
                    message?: string;
                },
                string
            >({
                query: (id) => ({
                    url: `/transactions/${id}`,
                    method: "DELETE",
                }),

                invalidatesTags: (_result, error, id) =>
                    error
                        ? []
                        : [{ type: "Transaction", id: "LIST" }, { type: "Transaction", id }, "Analytics", "Budget"],
            }),
        }),
    });

export const {
    useGetTransactionsQuery,
    useGetTransactionQuery,
    useCreateTransactionMutation,
    useUpdateTransactionMutation,
    useDeleteTransactionMutation,
} = transactionApi;
