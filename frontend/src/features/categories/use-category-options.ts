"use client";

import { useMemo } from "react";
import { useGetCategoriesQuery } from "./categoryApi";
import type { Category, TransactionType } from "@/types/api.types";

const EMPTY_CATEGORIES: Category[] = [];

// The unfiltered endpoint already returns all visible (own and global) categories.
// Keep one RTK Query cache entry and filter by direction only for presentation.
export function useCategoryOptions(type: TransactionType, skip = false) {
    const query = useGetCategoriesQuery({}, { skip });
    const all = query.currentData?.data.categories;
    const categories = useMemo(
        () => skip ? EMPTY_CATEGORIES : (all ?? EMPTY_CATEGORIES).filter(category => category.type === type),
        [all, type, skip]
    );
    return { query, categories };
}
