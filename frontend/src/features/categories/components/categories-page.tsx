
"use client";

import { useState } from "react";

import {
    Plus,
    Tags,
    Lock,
    Pencil,
    Trash2,
    MoreHorizontal,
    Search,
    ArrowDownLeft,
    ArrowUpRight,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

import {
    Card,
    CardContent,
} from "@/components/ui/card";

import {
    Tabs,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs";

import {
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

import {
    PageHeader,
} from "@/components/shared/page-header";

import {
    EmptyState,
} from "@/components/shared/empty-state";

import {
    SectionError,
} from "@/components/shared/section-error";

import {
    ConfirmationDialog,
} from "@/components/shared/confirmation-dialog";

import {
    useGetCategoriesQuery,
    useDeleteCategoryMutation,
} from "../categoryApi";

import {
    CategoryDialog,
} from "./category-dialog";

import type {
    Category,
} from "../category.types";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

type CategoryFilter =
    "ALL" | "INCOME" | "EXPENSE";

export function CategoriesPage() {
    const [filter, setFilter] =
        useState<CategoryFilter>("ALL");

    const [search, setSearch] =
        useState("");

    const [dialogOpen, setDialogOpen] =
        useState(false);

    const [editingCategory, setEditingCategory] =
        useState<Category | null>(null);

    const [deletingCategory, setDeletingCategory] =
        useState<Category | null>(null);

    const categoriesQuery =
        useGetCategoriesQuery({}, {
            refetchOnFocus: true,
            refetchOnReconnect: true,
        });

    const [deleteCategory, deleteState] =
        useDeleteCategoryMutation();

    const categories =
        categoriesQuery.currentData?.data.categories ?? [];

    const systemCount =
        categories.filter(
            (category) => category.userId === null
        ).length;

    const customCount =
        categories.length - systemCount;

    const visibleCategories =
        categories.filter((category) => {
            const matchesType =
                filter === "ALL" ||
                category.type === filter;

            const matchesSearch =
                category.name
                    .toLowerCase()
                    .includes(
                        search.trim().toLowerCase()
                    );

            return matchesType && matchesSearch;
        });

    function handleAdd() {
        setEditingCategory(null);
        setDialogOpen(true);
    }

    function handleEdit(category: Category) {
        if (category.userId === null) return;

        setEditingCategory(category);
        setDialogOpen(true);
    }

    async function handleDelete() {
        if (
            !deletingCategory ||
            deletingCategory.userId === null
        ) {
            return;
        }

        try {
            await deleteCategory(
                deletingCategory.id
            ).unwrap();

            toast.success("Category deleted");

            setDeletingCategory(null);
        } catch (error) {
            toast.error(getApiErrorMessage(error));
        }
    }

    return (
        <div className="space-y-6">
            <PageHeader
                title="Categories"
                description="Organize your income and expenses."
                actions={
                    <Button onClick={handleAdd}>
                        <Plus className="size-4" />
                        Add category
                    </Button>
                }
            />

            <div className="grid gap-4 sm:grid-cols-3">
                {[
                    {
                        label: "Total categories",
                        value: categories.length,
                    },
                    {
                        label: "System categories",
                        value: systemCount,
                    },
                    {
                        label: "Custom categories",
                        value: customCount,
                    },
                ].map((item) => (
                    <Card key={item.label}>
                        <CardContent className="space-y-2">
                            <p className="text-sm text-muted-foreground">
                                {item.label}
                            </p>

                            {categoriesQuery.isLoading ? (
                                <Skeleton className="h-8 w-16" />
                            ) : (
                                <p className="text-3xl font-bold tabular-nums">
                                    {categoriesQuery.isError
                                        ? "—"
                                        : item.value}
                                </p>
                            )}
                        </CardContent>
                    </Card>
                ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
                <Tabs
                    value={filter}
                    onValueChange={(value) =>
                        setFilter(value as CategoryFilter)
                    }
                >
                    <TabsList>
                        <TabsTrigger value="ALL">
                            All
                        </TabsTrigger>

                        <TabsTrigger value="EXPENSE">
                            Expense
                        </TabsTrigger>

                        <TabsTrigger value="INCOME">
                            Income
                        </TabsTrigger>
                    </TabsList>
                </Tabs>

                <div className="relative w-full sm:w-64">
                    <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />

                    <Input
                        aria-label="Search categories"
                        placeholder="Search categories..."
                        className="pl-9"
                        value={search}
                        onChange={(event) =>
                            setSearch(event.target.value)
                        }
                    />
                </div>
            </div>

            {categoriesQuery.isError ? (
                <SectionError
                    title="Unable to load categories"
                    message={getApiErrorMessage(
                        categoriesQuery.error
                    )}
                    onRetry={() =>
                        void categoriesQuery.refetch()
                    }
                />
            ) : categoriesQuery.isLoading ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: 6 }).map(
                        (_, index) => (
                            <Skeleton
                                key={index}
                                className="h-36 rounded-xl"
                            />
                        )
                    )}
                </div>
            ) : visibleCategories.length === 0 ? (
                <EmptyState
                    icon={Tags}
                    title="No categories found"
                    description="Create a category or change your filters."
                />
            ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {visibleCategories.map((category) => {
                        const isSystem =
                            category.userId === null;

                        const isIncome =
                            category.type === "INCOME";

                        const Icon = isIncome
                            ? ArrowDownLeft
                            : ArrowUpRight;

                        return (
                            <Card
                                key={category.id}
                                className="min-w-0"
                            >
                                <CardContent className="space-y-4">
                                    <div className="flex items-center justify-between">
                                        <div
                                            className={
                                                isIncome
                                                    ? "flex size-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500"
                                                    : "flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground"
                                            }
                                        >
                                            <Icon className="size-5" />
                                        </div>

                                        {isSystem ? (
                                            <span
                                                title="System category"
                                                aria-label="Read-only system category"
                                            >
                                                <Lock className="size-4 text-muted-foreground" />
                                            </span>
                                        ) : (
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        aria-label={`Actions for ${category.name}`}
                                                    >
                                                        <MoreHorizontal className="size-4" />
                                                    </Button>
                                                </DropdownMenuTrigger>

                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem
                                                        onSelect={() =>
                                                            handleEdit(category)
                                                        }
                                                    >
                                                        <Pencil className="size-4" />
                                                        Rename
                                                    </DropdownMenuItem>

                                                    <DropdownMenuItem
                                                        className="text-destructive focus:text-destructive"
                                                        onSelect={() =>
                                                            setDeletingCategory(category)
                                                        }
                                                    >
                                                        <Trash2 className="size-4" />
                                                        Delete
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        )}
                                    </div>

                                    <h3 className="wrap-break-word font-semibold">
                                        {category.name}
                                    </h3>

                                    <div className="flex flex-wrap gap-2">
                                        <Badge variant="outline">
                                            {isIncome
                                                ? "Income"
                                                : "Expense"}
                                        </Badge>

                                        <Badge variant="secondary">
                                            {isSystem
                                                ? "System"
                                                : "Custom"}
                                        </Badge>
                                    </div>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            )}

            <CategoryDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                category={editingCategory}
            />

            <ConfirmationDialog
                open={Boolean(deletingCategory)}
                onOpenChange={(open) => {
                    if (!open) {
                        setDeletingCategory(null);
                    }
                }}
                title="Delete category?"
                description={`Deleting "${deletingCategory?.name ?? ""}" will leave its existing transactions uncategorized and permanently delete associated budgets. The transactions themselves will not be deleted.`}
                confirmLabel="Delete category"
                isLoading={deleteState.isLoading}
                onConfirm={handleDelete}
            />
        </div>
    );
}
