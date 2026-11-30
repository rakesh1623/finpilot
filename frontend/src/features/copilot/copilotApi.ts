import { baseApi } from "@/store/api/baseApi";

import type { ApiResponse } from "@/types/api.types";

import type {
    Conversation,
    ConversationListQuery,
    ConversationListResponse,
    ConversationHistoryQuery,
    ConversationHistoryResponse,
    RenameConversationRequest,
} from "./copilot.types";

export const copilotApi = baseApi.injectEndpoints({
    endpoints: (builder) => ({

        getConversations: builder.query<
            ApiResponse<ConversationListResponse>,
            ConversationListQuery
        >({
            query: (params) => ({
                url: "/ai/conversations",
                params,
            }),

            providesTags: (result) => [
                { type: "Conversation", id: "LIST" },

                ...(result?.data.conversations ?? []).map(
                    (conversation) => ({
                        type: "Conversation" as const,
                        id: conversation.id,
                    })
                ),
            ],
        }),

        getConversation: builder.query<
            ApiResponse<ConversationHistoryResponse>,
            ConversationHistoryQuery
        >({
            query: ({ id, limit }) => ({
                url: `/ai/conversations/${id}`,
                params: { limit },
            }),

            providesTags: (_result, _error, { id }) => [
                { type: "Conversation", id },
            ],
        }),

        renameConversation: builder.mutation<
            ApiResponse<Conversation>,
            RenameConversationRequest
        >({
            query: ({ id, title }) => ({
                url: `/ai/conversations/${id}`,
                method: "PATCH",
                body: { title },
            }),

            invalidatesTags: (_result, error, { id }) =>
                error
                    ? []
                    : [
                        { type: "Conversation", id },
                        { type: "Conversation", id: "LIST" },
                    ],
        }),

        deleteConversation: builder.mutation<
            { success: boolean; message: string },
            string
        >({
            query: (id) => ({
                url: `/ai/conversations/${id}`,
                method: "DELETE",
            }),

            invalidatesTags: (_result, error, id) =>
                error
                    ? []
                    : [
                        { type: "Conversation", id },
                        { type: "Conversation", id: "LIST" },
                    ],
        }),

    }),
});

export const {
    useGetConversationsQuery,
    useGetConversationQuery,
    useLazyGetConversationQuery,
    useRenameConversationMutation,
    useDeleteConversationMutation,
} = copilotApi;