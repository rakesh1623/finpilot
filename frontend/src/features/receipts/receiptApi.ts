
import { baseApi } from "@/store/api/baseApi";

import type {
    ApiResponse,
} from "@/types/api.types";

import type {
    ReceiptScan,
    ReceiptResponse,
    ScanReceiptResponse,
    ReceiptHistoryResponse,
    ReceiptHistoryQuery,
    UpdateReceiptRequest,
} from "./receipt.types";

export const receiptApi = baseApi.injectEndpoints({
    endpoints: (builder) => ({
        scanReceipt: builder.mutation<
            ApiResponse<ScanReceiptResponse>,
            File
        >({
            query: (file) => {
                const formData = new FormData();

                formData.append("file", file);

                return {
                    url: "/receipts/scan",
                    method: "POST",
                    body: formData,
                    timeout: 90000,
                };
            },

            invalidatesTags: (_result, error) =>
                error ? [] : ["Receipt"],
        }),

        getReceipts: builder.query<
            ApiResponse<ReceiptHistoryResponse>,
            ReceiptHistoryQuery
        >({
            query: (params) => ({
                url: "/receipts",
                params,
            }),

            providesTags: ["Receipt"],
        }),

        getReceipt: builder.query<
            ApiResponse<ReceiptScan>,
            string
        >({
            query: (id) => `/receipts/${id}`,

            providesTags: (_result, _error, id) => [
                { type: "Receipt", id },
            ],
        }),

        updateReceipt: builder.mutation<
            ApiResponse<ReceiptScan>,
            UpdateReceiptRequest
        >({
            query: ({ id, data }) => ({
                url: `/receipts/${id}`,
                method: "PATCH",
                body: data,
            }),

            invalidatesTags: (_result, error) =>
                error ? [] : ["Receipt"],
        }),

        confirmReceipt: builder.mutation<
            ApiResponse<ReceiptResponse>,
            string
        >({
            query: (id) => ({
                url: `/receipts/${id}/confirm`,
                method: "POST",
            }),

            invalidatesTags: (_result, error) =>
                error
                    ? []
                    : [
                        "Receipt",
                        "Transaction",
                        "Analytics",
                        "Budget",
                    ],
        }),

        cancelReceipt: builder.mutation<
            {
                success: boolean;
                message?: string;
            },
            string
        >({
            query: (id) => ({
                url: `/receipts/${id}`,
                method: "DELETE",
            }),

            invalidatesTags: (_result, error) =>
                error ? [] : ["Receipt"],
        }),
    }),
});

export const {
    useScanReceiptMutation,
    useGetReceiptsQuery,
    useGetReceiptQuery,
    useUpdateReceiptMutation,
    useConfirmReceiptMutation,
    useCancelReceiptMutation,
} = receiptApi;
