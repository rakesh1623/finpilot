
"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";

import { toast } from "sonner";

import {
    useLogoutMutation,
} from "./authApi";

import {
    useAppStore,
} from "@/store/hooks";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

export function useLogout() {
    const router = useRouter();

    const store = useAppStore();
    const inFlight = useRef(false);

    const [logoutUser, { isLoading }] =
        useLogoutMutation();

    async function signOut() {
        if (inFlight.current) return;
        inFlight.current = true;

        try {
            await logoutUser().unwrap();

            // baseApi owns logout and cache reset. Do not clear a newer session.
            if (store.getState().auth.status !== "unauthenticated") return;

            toast.success(
                "Logged out successfully"
            );

            router.replace("/login");
        } catch (error) {
            if (store.getState().auth.status === "unauthenticated") {
                router.replace("/login");
                return;
            }
            toast.error(
                getApiErrorMessage(
                    error,
                    "Logout failed. Please try again."
                )
            );
        } finally {
            inFlight.current = false;
        }
    }

    return {
        signOut,
        isLoggingOut: isLoading,
    };
}
