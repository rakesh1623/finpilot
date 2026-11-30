
import { baseApi } from "@/store/api/baseApi";

import type {
    ApiResponse,
} from "@/types/api.types";

import type {
    CategoriesResponse,
    CategoryResponse,
    CategoryQuery,
    CreateCategoryRequest,
    UpdateCategoryRequest,
} from "./category.types";

export const categoryApi =
    baseApi.injectEndpoints({
        endpoints: (builder) => ({
            getCategories: builder.query<
                ApiResponse<CategoriesResponse>,
                CategoryQuery
            >({
                query: (params) => ({
                    url: "/categories",
                    params,
                }),

                providesTags: ["Category"],
            }),

            createCategory: builder.mutation<
                ApiResponse<CategoryResponse>,
                CreateCategoryRequest
            >({
                query: (body) => ({
                    url: "/categories",
                    method: "POST",
                    body,
                }),

                invalidatesTags: (_result, error) =>
                    error ? [] : ["Category"],
            }),

            updateCategory: builder.mutation<
                ApiResponse<CategoryResponse>,
                UpdateCategoryRequest
            >({
                query: ({ id, body }) => ({
                    url: `/categories/${id}`,
                    method: "PATCH",
                    body,
                }),

                invalidatesTags: (_result, error) =>
                    error
                        ? []
                        : [
                            "Category",
                            "Transaction",
                            "Analytics",
                            "Budget",
                        ],
            }),

            deleteCategory: builder.mutation<
                {
                    success: boolean;
                    message?: string;
                },
                string
            >({
                query: (id) => ({
                    url: `/categories/${id}`,
                    method: "DELETE",
                }),

                invalidatesTags: (_result, error) =>
                    error
                        ? []
                        : [
                            "Category",
                            "Transaction",
                            "Analytics",
                            "Budget",
                        ],
            }),
        }),
    });

export const {
    useGetCategoriesQuery,
    useCreateCategoryMutation,
    useUpdateCategoryMutation,
    useDeleteCategoryMutation,
} = categoryApi;
