
"use client";

import {
    useEffect,
    useCallback,
    useRef,
    type ReactNode,
} from "react";

import {
    useLazyGetMeQuery,
} from "@/features/auth/authApi";

import {
    setCredentials,
    setChecking,
    setSessionError,
    logout,
} from "@/features/auth/authSlice";

import {
    useAppDispatch,
    useAppSelector,
    useAppStore,
} from "@/store/hooks";

import {
    FullPageLoader,
} from "@/components/shared/full-page-loader";

import { Button } from "@/components/ui/button";

import {
    baseApi,
} from "@/store/api/baseApi";

interface AuthProviderProps {
    children: ReactNode;
}

export default function AuthProvider({
    children,
}: AuthProviderProps) {
    const dispatch = useAppDispatch();
    const store = useAppStore();
    const restoreId = useRef(0);

    const status = useAppSelector(
        (state) => state.auth.status
    );

    const [getMe] = useLazyGetMeQuery();

    const restoreSession = useCallback(
        async () => {
            const attempt = ++restoreId.current;
            dispatch(setChecking());
            const startedAuth = store.getState().auth;
            const isCurrent = () => attempt === restoreId.current && store.getState().auth === startedAuth;

            try {
                const response = await getMe(
                    undefined,
                    false
                ).unwrap();

                if (!isCurrent()) return;
                dispatch(baseApi.util.resetApiState());
                dispatch(
                    setCredentials(response.data.user)
                );
            } catch (error) {
                if (!isCurrent()) return;
                if (
                    typeof error === "object" &&
                    error !== null &&
                    "status" in error &&
                    error.status === 401
                ) {
                    dispatch(logout());

                    dispatch(
                        baseApi.util.resetApiState()
                    );
                } else {
                    dispatch(setSessionError());
                    dispatch(baseApi.util.resetApiState());
                }
            }
        },
        [dispatch, getMe, store]
    );

    useEffect(() => {
        void restoreSession();
    }, [restoreSession]);

    if (status === "checking") {
        return (
            <FullPageLoader
                message="Checking your session..."
            />
        );
    }

    if (status === "error") {
        return (
            <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
                <h1 className="text-xl font-semibold">
                    Unable to verify your session
                </h1>

                <p className="text-sm text-muted-foreground">
                    Please check your connection and try again.
                </p>

                <Button
                    onClick={() => void restoreSession()}
                >
                    Retry
                </Button>
            </main>
        );
    }

    return <>{children}</>;
}
