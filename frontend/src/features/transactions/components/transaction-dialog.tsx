
"use client";

import { useEffect } from "react";

import {
    Controller,
    useForm,
    useWatch,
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
    useCreateTransactionMutation,
    useUpdateTransactionMutation,
} from "../transactionApi";

import {
    transactionSchema,
    getDefaultTransactionValues,
    type TransactionFormValues,
} from "../transaction.schema";

import type {
    Transaction,
    CreateTransactionRequest,
} from "../transaction.types";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

interface TransactionDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    transaction?: Transaction | null;
}

export function TransactionDialog({
    open,
    onOpenChange,
    transaction,
}: TransactionDialogProps) {
    const isEditing = Boolean(transaction);

    const [createTransaction, createState] =
        useCreateTransactionMutation();

    const [updateTransaction, updateState] =
        useUpdateTransactionMutation();

    const {
        register,
        control,
        handleSubmit,
        reset,
        setValue,
        setError,
        clearErrors,
        formState: {
            errors,
            isSubmitting,
        },
    } = useForm<TransactionFormValues>({
        resolver: zodResolver(transactionSchema),
        defaultValues: getDefaultTransactionValues(),
    });

    const selectedType = useWatch({
        control,
        name: "type",
    });

    const categoryQuery = useGetCategoriesQuery(
        { type: selectedType },
        { skip: !open }
    );

    const categories =
        categoryQuery.currentData?.data.categories ?? [];

    const busy =
        isSubmitting ||
        createState.isLoading ||
        updateState.isLoading;

    useEffect(() => {
        if (!open) return;

        if (transaction) {
            reset({
                description: transaction.description,
                amount: transaction.amount,
                type: transaction.type,
                categoryId: transaction.categoryId ?? "",
                merchant: transaction.merchant ?? "",
                currency: transaction.currency,
                transactionDate:
                    transaction.transactionDate.slice(0, 10),
            });
        } else {
            reset(getDefaultTransactionValues());
        }
    }, [open, transaction, reset]);

    async function onSubmit(
        values: TransactionFormValues
    ) {
        clearErrors("root");

        const body: CreateTransactionRequest = {
            description: values.description,
            amount: values.amount,
            type: values.type,
            categoryId: values.categoryId || null,
            merchant: values.merchant || null,
            currency: values.currency,

            // Preserve the original timestamp if
            // the user has not changed the date.
            transactionDate:
                transaction &&
                    transaction.transactionDate.slice(0, 10) ===
                    values.transactionDate
                    ? transaction.transactionDate
                    : `${values.transactionDate}T00:00:00.000Z`,
        };

        try {
            if (transaction) {
                await updateTransaction({
                    id: transaction.id,
                    body,
                }).unwrap();

                toast.success("Transaction updated");
            } else {
                await createTransaction(body).unwrap();

                toast.success("Transaction added");
            }

            onOpenChange(false);
        } catch (error) {
            setError("root", {
                message: getApiErrorMessage(error),
            });
        }
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!busy) {
                    onOpenChange(nextOpen);
                }
            }}
        >
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>
                        {isEditing
                            ? "Edit transaction"
                            : "Add transaction"}
                    </DialogTitle>

                    <DialogDescription>
                        Record your income or expenses.
                    </DialogDescription>
                </DialogHeader>

                <form
                    noValidate
                    onSubmit={handleSubmit(onSubmit)}
                    className="space-y-4"
                >
                    <fieldset
                        disabled={busy}
                        className="space-y-4"
                    >
                        <div className="space-y-2">
                            <Label>Transaction type</Label>

                            <Controller
                                name="type"
                                control={control}
                                render={({ field }) => (
                                    <div className="grid grid-cols-2 gap-2">
                                        {(["EXPENSE", "INCOME"] as const)
                                            .map((type) => (
                                                <Button
                                                    key={type}
                                                    type="button"
                                                    variant={
                                                        field.value === type
                                                            ? "default"
                                                            : "outline"
                                                    }
                                                    aria-pressed={
                                                        field.value === type
                                                    }
                                                    onClick={() => {
                                                        if (field.value !== type) {
                                                            field.onChange(type);

                                                            setValue(
                                                                "categoryId",
                                                                "",
                                                                {
                                                                    shouldDirty: true,
                                                                    shouldValidate: true,
                                                                }
                                                            );
                                                        }
                                                    }}
                                                >
                                                    {type === "EXPENSE"
                                                        ? "Expense"
                                                        : "Income"}
                                                </Button>
                                            ))}
                                    </div>
                                )}
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="tx-description">
                                Description
                            </Label>

                            <Input
                                id="tx-description"
                                placeholder="e.g. Grocery shopping"
                                aria-invalid={Boolean(errors.description)}
                                {...register("description")}
                            />

                            {errors.description && (
                                <p className="text-xs text-destructive">
                                    {errors.description.message}
                                </p>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-2">
                                <Label htmlFor="tx-amount">
                                    Amount
                                </Label>

                                <Input
                                    id="tx-amount"
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    aria-invalid={Boolean(errors.amount)}
                                    {...register("amount")}
                                />

                                {errors.amount && (
                                    <p className="text-xs text-destructive">
                                        {errors.amount.message}
                                    </p>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="tx-currency">
                                    Currency
                                </Label>

                                <Input
                                    id="tx-currency"
                                    readOnly
                                    {...register("currency")}
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="tx-category">
                                Category
                            </Label>

                            <Controller
                                name="categoryId"
                                control={control}
                                render={({ field }) => (
                                    <Select
                                        value={field.value || "none"}
                                        disabled={
                                            busy ||
                                            categoryQuery.isFetching ||
                                            categoryQuery.isError
                                        }
                                        onValueChange={(value) =>
                                            field.onChange(
                                                value === "none" ? "" : value
                                            )
                                        }
                                    >
                                        <SelectTrigger
                                            id="tx-category"
                                            className="w-full"
                                            aria-invalid={
                                                Boolean(errors.categoryId)
                                            }
                                        >
                                            <SelectValue placeholder="Select category" />
                                        </SelectTrigger>

                                        <SelectContent>
                                            <SelectItem value="none">
                                                Uncategorized
                                            </SelectItem>

                                            {categories.map((category) => (
                                                <SelectItem
                                                    key={category.id}
                                                    value={category.id}
                                                >
                                                    {category.name}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            />

                            {categoryQuery.isError && (
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs text-destructive">
                                        Unable to load categories
                                    </p>

                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() =>
                                            void categoryQuery.refetch()
                                        }
                                    >
                                        Retry
                                    </Button>
                                </div>
                            )}

                            {errors.categoryId && (
                                <p className="text-xs text-destructive">
                                    {errors.categoryId.message}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="tx-merchant">
                                Merchant (optional)
                            </Label>

                            <Input
                                id="tx-merchant"
                                placeholder="e.g. Amazon"
                                {...register("merchant")}
                            />

                            {errors.merchant && (
                                <p className="text-xs text-destructive">
                                    {errors.merchant.message}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="tx-date">
                                Transaction date
                            </Label>

                            <Input
                                id="tx-date"
                                type="date"
                                {...register("transactionDate")}
                            />

                            {errors.transactionDate && (
                                <p className="text-xs text-destructive">
                                    {errors.transactionDate.message}
                                </p>
                            )}
                        </div>
                    </fieldset>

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
                                categoryQuery.isFetching ||
                                categoryQuery.isError
                            }
                        >
                            {busy && (
                                <Loader2 className="size-4 animate-spin" />
                            )}

                            {isEditing
                                ? "Save changes"
                                : "Add transaction"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
