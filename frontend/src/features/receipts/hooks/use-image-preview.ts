
"use client";

import {
    useEffect,
    useMemo,
} from "react";

export function useImagePreview(
    file: File | null
) {
    const previewUrl = useMemo(
        () => file
            ? URL.createObjectURL(file)
            : null,
        [file]
    );

    useEffect(() => {
        if (!previewUrl) return;

        return () => {
            URL.revokeObjectURL(previewUrl);
        };
    }, [previewUrl]);

    return previewUrl;
}
