import {
    createApi,
    fetchBaseQuery,
} from "@reduxjs/toolkit/query/react";

import type {
    BaseQueryFn,
    FetchArgs,
    FetchBaseQueryError,
} from "@reduxjs/toolkit/query";

import type {
    AuthState,
} from "@/features/auth/auth.types";

import {
    logout,
} from "@/features/auth/authSlice";

const baseQuery = fetchBaseQuery({
    baseUrl:
        process.env.NEXT_PUBLIC_API_URL ??
        "http://localhost:5000/api/v1",

    credentials: "include",

    prepareHeaders: (headers, { getState, endpoint }) => {
        headers.set("x-auth-mode", "cookie");
        const auth = (getState() as { auth: AuthState }).auth;
        if (auth.isAuthenticated && auth.user && endpoint !== "login" && endpoint !== "register") {
            headers.set("x-finpilot-user-id", auth.user.id);
        }

        return headers;
    },
});

const baseQueryWithAuth: BaseQueryFn<
    string | FetchArgs,
    unknown,
    FetchBaseQueryError
> = async (args, api, extraOptions) => {
    // Capture the auth state before the request. An old request must not log out a newer session.
    const startedAuth = (api.getState() as { auth: AuthState }).auth;
    const logoutEndpoint = api.endpoint === "logout" || api.endpoint === "logoutAll";
    const credentialEndpoint = api.endpoint === "login" || api.endpoint === "register";
    // A protected subscription may briefly remain mounted during logout.
    // Never send it without a known expected account.
    if (!credentialEndpoint && api.endpoint !== "getMe" &&
        (!startedAuth.isAuthenticated || !startedAuth.user)) {
        return { error: { status: 401, data: { message: "Authentication required" } } };
    }
    const result = await baseQuery(args, api, extraOptions);
    const currentAuth = (api.getState() as { auth: AuthState }).auth;

    if (startedAuth !== currentAuth && !credentialEndpoint) {
        return { error: { status: "CUSTOM_ERROR", error: "Session changed while request was in progress" } };
    }
    if (startedAuth === currentAuth) {
        if ((logoutEndpoint && !result.error) ||
            (result.error?.status === 401 && !credentialEndpoint && currentAuth.isAuthenticated)) {
            api.dispatch(logout());
            api.dispatch(baseApi.util.resetApiState());
        }
    }

    return result;
};

export const baseApi = createApi({
    reducerPath: "api",

    baseQuery: baseQueryWithAuth,

    // Revalidate on remount when the cached result is at least 60 seconds old.
    // Explicit per-hook settings (including review screens) still take precedence.
    refetchOnMountOrArgChange: 60,

    tagTypes: [
        "Auth",
        "Transaction",
        "Category",
        "Budget",
        "Analytics",
        "Import",
        "Receipt",
        "Conversation",
    ],

    endpoints: () => ({}),
});
