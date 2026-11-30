
"use client";

import { useEffect } from "react";

import {
    Controller,
    useForm,
} from "react-hook-form";

import { zodResolver } from "@hookform/resolvers/zod";

import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog";

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

import {
    useGetCategoriesQuery,
} from "@/features/categories/categoryApi";

import {
    useCreateBudgetMutation,
    useUpdateBudgetMutation,
} from "../budgetApi";

import {
    budgetSchema,
    type BudgetFormValues,
} from "../budget.schema";

import type {
    Budget,
    BudgetQuery,
} from "../budget.types";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

import { MONTHS } from "@/lib/constants";

interface BudgetDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    budget?: Budget | null;
    period: BudgetQuery;
    existingBudgets: Budget[];
}

export function BudgetDialog({
    open,
    onOpenChange,
    budget,
    period,
    existingBudgets,
}: BudgetDialogProps) {
    const isEditing = Boolean(budget);

    const [createBudget, createState] =
        useCreateBudgetMutation();

    const [updateBudget, updateState] =
        useUpdateBudgetMutation();

    const {
        register,
        control,
        handleSubmit,
        reset,
        setError,
        clearErrors,
        formState: {
            errors,
            isSubmitting,
        },
    } = useForm<BudgetFormValues>({
        resolver: zodResolver(budgetSchema),

        defaultValues: {
            categoryId: "",
            monthlyLimit: "",
            month: period.month,
            year: period.year,
        },
    });

    const categoryQuery =
        useGetCategoriesQuery(
            { type: "EXPENSE" },
            {
                skip: !open || isEditing,
            }
        );

    const categories =
        categoryQuery.currentData?.data.categories ?? [];

    const budgetedCategoryIds = new Set(
        existingBudgets
            .filter(
                (item) =>
                    item.month === period.month &&
                    item.year === period.year
            )
            .map((item) => item.categoryId)
    );

    const availableCategories =
        categories.filter(
            (category) =>
                !budgetedCategoryIds.has(category.id)
        );

    const busy =
        isSubmitting ||
        createState.isLoading ||
        updateState.isLoading;

    const categoriesLoading =
        !isEditing &&
        (
            categoryQuery.isLoading ||
            categoryQuery.isFetching ||
            categoryQuery.isUninitialized
        );

    const noAvailableCategories =
        !isEditing &&
        !categoriesLoading &&
        !categoryQuery.isError &&
        availableCategories.length === 0;

    useEffect(() => {
        if (!open) return;

        reset({
            categoryId: budget?.categoryId ?? "",
            monthlyLimit: budget?.monthlyLimit ?? "",
            month: budget?.month ?? period.month,
            year: budget?.year ?? period.year,
        });
    }, [
        open,
        budget,
        period.month,
        period.year,
        reset,
    ]);

    async function onSubmit(
        values: BudgetFormValues
    ) {
        clearErrors("root");

        try {
            if (budget) {
                await updateBudget({
                    id: budget.id,
                    body: {
                        monthlyLimit: values.monthlyLimit,
                    },
                }).unwrap();

                toast.success("Budget updated");
            } else {
                const categoryAvailable =
                    availableCategories.some(
                        (category) =>
                            category.id === values.categoryId
                    );

                if (!categoryAvailable) {
                    setError("categoryId", {
                        message:
                            "Select a category without an existing budget",
                    });

                    return;
                }

                await createBudget({
                    categoryId: values.categoryId,
                    monthlyLimit: values.monthlyLimit,
                    month: values.month,
                    year: values.year,
                }).unwrap();

                toast.success("Budget created");
            }

            onOpenChange(false);
        } catch (error) {
            setError("root", {
                message: getApiErrorMessage(error),
            });
        }
    }

    const displayMonth =
        budget?.month ?? period.month;

    const displayYear =
        budget?.year ?? period.year;

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!busy) {
                    onOpenChange(nextOpen);
                }
            }}
        >
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {isEditing
                            ? "Edit budget"
                            : "Create budget"}
                    </DialogTitle>

                    <DialogDescription>
                        Set a monthly spending limit
                        for an expense category.
                    </DialogDescription>
                </DialogHeader>

                <form
                    noValidate
                    onSubmit={handleSubmit(onSubmit)}
                    className="space-y-4"
                >
                    <div className="space-y-2">
                        <Label htmlFor="budget-category">
                            Expense category
                        </Label>

                        {isEditing ? (
                            <Input
                                id="budget-category"
                                value={budget?.category.name ?? ""}
                                readOnly
                            />
                        ) : (
                            <Controller
                                name="categoryId"
                                control={control}
                                render={({ field }) => (
                                    <Select
                                        value={field.value}
                                        onValueChange={field.onChange}
                                        disabled={
                                            busy ||
                                            categoriesLoading ||
                                            categoryQuery.isError ||
                                            noAvailableCategories
                                        }
                                    >
                                        <SelectTrigger
                                            id="budget-category"
                                            className="w-full"
                                            aria-invalid={
                                                Boolean(errors.categoryId)
                                            }
                                        >
                                            <SelectValue
                                                placeholder={
                                                    categoriesLoading
                                                        ? "Loading categories..."
                                                        : "Select category"
                                                }
                                            />
                                        </SelectTrigger>

                                        <SelectContent>
                                            {availableCategories.map(
                                                (category) => (
                                                    <SelectItem
                                                        key={category.id}
                                                        value={category.id}
                                                    >
                                                        {category.name}
                                                    </SelectItem>
                                                )
                                            )}
                                        </SelectContent>
                                    </Select>
                                )}
                            />
                        )}

                        {errors.categoryId && (
                            <p className="text-xs text-destructive">
                                {errors.categoryId.message}
                            </p>
                        )}

                        {!isEditing &&
                            categoryQuery.isError && (
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs text-destructive">
                                        Unable to load categories
                                    </p>

                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        onClick={() =>
                                            void categoryQuery.refetch()
                                        }
                                    >
                                        Retry
                                    </Button>
                                </div>
                            )}

                        {noAvailableCategories && (
                            <p className="text-xs text-muted-foreground">
                                No eligible expense categories
                                remain for this period. You can
                                create another expense category
                                from the Categories page.
                            </p>
                        )}

                        {isEditing && (
                            <p className="text-xs text-muted-foreground">
                                The category cannot be changed
                                after creation.
                            </p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="budget-limit">
                            Monthly limit (INR)
                        </Label>

                        <Input
                            id="budget-limit"
                            type="text"
                            inputMode="decimal"
                            placeholder="e.g. 10000"
                            disabled={busy}
                            aria-invalid={
                                Boolean(errors.monthlyLimit)
                            }
                            {...register("monthlyLimit")}
                        />

                        {errors.monthlyLimit && (
                            <p className="text-xs text-destructive">
                                {errors.monthlyLimit.message}
                            </p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="budget-period">
                            Budget period
                        </Label>

                        <Input
                            id="budget-period"
                            readOnly
                            value={
                                `${MONTHS[displayMonth - 1]} ${displayYear}`
                            }
                        />

                        <p className="text-xs text-muted-foreground">
                            {isEditing
                                ? "The budget period cannot be changed."
                                : "Uses the selected month and year from the Budgets page."}
                        </p>
                    </div>

                    {errors.root && (
                        <p
                            role="alert"
                            className="rounded-md bg-destructive/10 p-3 text-sm text-destructive"
                        >
                            {errors.root.message}
                        </p>
                    )}

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onOpenChange(false)}
                        >
                            Cancel
                        </Button>

                        <Button
                            type="submit"
                            disabled={
                                busy ||
                                categoriesLoading ||
                                noAvailableCategories ||
                                (
                                    !isEditing &&
                                    categoryQuery.isError
                                )
                            }
                        >
                            {busy && (
                                <Loader2 className="size-4 animate-spin" />
                            )}

                            {isEditing
                                ? "Save changes"
                                : "Create budget"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
