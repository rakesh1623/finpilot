
import { baseApi } from "@/store/api/baseApi";

import type {
    ApiResponse,
} from "@/types/api.types";

import type {
    ImportHistoryResponse,
    ImportPreviewResponse,
    UploadImportResponse,
    ConfirmImportResponse,
    ImportHistoryQuery,
    ImportPreviewQuery,
} from "./import.types";

export const importApi = baseApi.injectEndpoints({
    endpoints: (builder) => ({
        uploadImport: builder.mutation<
            ApiResponse<UploadImportResponse>,
            File
        >({
            query: (file) => {
                const formData = new FormData();

                formData.append("file", file);

                return {
                    url: "/imports/upload",
                    method: "POST",
                    body: formData,
                };
            },

            invalidatesTags: (_result, error) =>
                error ? [] : ["Import"],
        }),

        getImports: builder.query<
            ApiResponse<ImportHistoryResponse>,
            ImportHistoryQuery
        >({
            query: (params) => ({
                url: "/imports",
                params,
            }),

            providesTags: ["Import"],
        }),

        getImportPreview: builder.query<
            ApiResponse<ImportPreviewResponse>,
            ImportPreviewQuery
        >({
            query: ({ id, ...params }) => ({
                url: `/imports/${id}`,
                params,
            }),

            providesTags: (_result, _error, args) => [
                { type: "Import", id: args.id },
            ],
        }),

        confirmImport: builder.mutation<
            ApiResponse<ConfirmImportResponse>,
            string
        >({
            query: (id) => ({
                url: `/imports/${id}/confirm`,
                method: "POST",
            }),

            invalidatesTags: (_result, error) =>
                error
                    ? []
                    : [
                        "Import",
                        "Transaction",
                        "Analytics",
                        "Budget",
                    ],
        }),

        cancelImport: builder.mutation<
            {
                success: boolean;
                message?: string;
            },
            string
        >({
            query: (id) => ({
                url: `/imports/${id}`,
                method: "DELETE",
            }),

            invalidatesTags: (_result, error) =>
                error ? [] : ["Import"],
        }),
    }),
});

export const {
    useUploadImportMutation,
    useGetImportsQuery,
    useGetImportPreviewQuery,
    useConfirmImportMutation,
    useCancelImportMutation,
} = importApi;
