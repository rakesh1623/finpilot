
"use client";

import {
    Controller,
    useForm,
    useWatch,
} from "react-hook-form";

import {
    zodResolver,
} from "@hookform/resolvers/zod";

import {
    Save,
    Loader2,
    RotateCcw,
    AlertTriangle,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
} from "@/components/ui/card";

import {
    Alert,
    AlertTitle,
    AlertDescription,
} from "@/components/ui/alert";

import {
    Select,
    SelectTrigger,
    SelectContent,
    SelectValue,
    SelectItem,
} from "@/components/ui/select";

import {
    useGetCategoriesQuery,
} from "@/features/categories/categoryApi";

import {
    useUpdateReceiptMutation,
} from "../receiptApi";

import {
    receiptReviewSchema,
    type ReceiptReviewFormValues,
} from "../receipt.schema";

import {
    getReceiptFormDefaults,
    toReceiptReviewPayload,
} from "../receipt.utils";

import type {
    ReceiptScan,
} from "../receipt.types";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

interface ReceiptReviewFormProps {
    receipt: ReceiptScan;
    disabled?: boolean;
    onDirtyChange: (dirty: boolean) => void;
    onSaved: () => void;
}

export function ReceiptReviewForm({
    receipt,
    disabled = false,
    onDirtyChange,
    onSaved,
}: ReceiptReviewFormProps) {
    const completed =
        receipt.status === "COMPLETED";

    const [updateReceipt, updateState] =
        useUpdateReceiptMutation();

    const {
        register,
        control,
        handleSubmit,
        setValue,
        setError,
        clearErrors,
        reset,
        formState: {
            errors,
            isDirty,
            isSubmitting,
        },
    } = useForm<ReceiptReviewFormValues>({
        resolver: zodResolver(receiptReviewSchema),
        defaultValues: getReceiptFormDefaults(
            receipt.reviewedData
        ),
        mode: "onChange",
    });

    const type = useWatch({
        control,
        name: "type",
    });

    const categoriesQuery =
        useGetCategoriesQuery({ type });

    const categories =
        categoriesQuery.currentData?.data.categories ??
        [];

    const busy =
        disabled ||
        isSubmitting ||
        updateState.isLoading;

    const readOnly =
        completed || busy;

    const sourceCurrency =
        receipt.reviewedData.currency ??
        receipt.extractedData.currency;

    async function onSubmit(
        values: ReceiptReviewFormValues
    ) {
        if (completed || disabled) return;

        clearErrors("root");

        try {
            const response = await updateReceipt({
                id: receipt.id,
                data: toReceiptReviewPayload(values),
            }).unwrap();

            reset(
                getReceiptFormDefaults(
                    response.data.reviewedData
                )
            );

            onDirtyChange(false);
            onSaved();

            toast.success(
                "Receipt details saved"
            );
        } catch (error) {
            setError("root", {
                message: getApiErrorMessage(error),
            });
        }
    }

    function resetForm() {
        reset(
            getReceiptFormDefaults(
                receipt.reviewedData
            )
        );

        onDirtyChange(false);
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>
                    {completed
                        ? "Confirmed transaction details"
                        : "Review transaction details"}
                </CardTitle>

                <CardDescription>
                    {completed
                        ? "This receipt has already been confirmed."
                        : "Verify and correct the AI-extracted information."}
                </CardDescription>
            </CardHeader>

            <CardContent>
                <form
                    noValidate
                    onSubmit={handleSubmit(onSubmit)}
                    onChange={() =>
                        onDirtyChange(true)
                    }
                    className="space-y-5"
                >
                    {sourceCurrency &&
                        sourceCurrency !== "INR" && (
                            <Alert variant="destructive">
                                <AlertTriangle className="size-4" />

                                <AlertTitle>
                                    Unsupported source currency
                                </AlertTitle>

                                <AlertDescription>
                                    The receipt currency is{" "}
                                    {sourceCurrency}.
                                    FinPilot supports INR receipt
                                    transactions only. Enter the
                                    correct INR equivalent if you
                                    intend to record this purchase.
                                    No automatic conversion is performed.
                                </AlertDescription>
                            </Alert>
                        )}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="receipt-amount">
                                Amount (INR)
                            </Label>

                            <Input
                                id="receipt-amount"
                                inputMode="decimal"
                                placeholder="0.00"
                                disabled={readOnly}
                                aria-invalid={!!errors.amount}
                                {...register("amount")}
                            />

                            {errors.amount && (
                                <p className="text-xs text-destructive">
                                    {errors.amount.message}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="receipt-date">
                                Transaction date
                            </Label>

                            <Input
                                id="receipt-date"
                                type="date"
                                disabled={readOnly}
                                aria-invalid={!!errors.date}
                                {...register("date")}
                            />

                            {errors.date && (
                                <p className="text-xs text-destructive">
                                    {errors.date.message}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="receipt-merchant">
                            Merchant
                        </Label>

                        <Input
                            id="receipt-merchant"
                            placeholder="Merchant name"
                            disabled={readOnly}
                            {...register("merchant")}
                        />

                        {errors.merchant && (
                            <p className="text-xs text-destructive">
                                {errors.merchant.message}
                            </p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="receipt-description">
                            Description
                        </Label>

                        <Textarea
                            id="receipt-description"
                            placeholder="Describe the transaction"
                            disabled={readOnly}
                            aria-invalid={!!errors.description}
                            {...register("description")}
                        />

                        {errors.description && (
                            <p className="text-xs text-destructive">
                                {errors.description.message}
                            </p>
                        )}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="receipt-type">
                                Transaction type
                            </Label>

                            <Controller
                                name="type"
                                control={control}
                                render={({ field }) => (
                                    <Select
                                        value={field.value}
                                        disabled={readOnly}
                                        onValueChange={(value) => {
                                            field.onChange(value);

                                            setValue(
                                                "categoryId",
                                                "",
                                                {
                                                    shouldDirty: true,
                                                    shouldValidate: true,
                                                }
                                            );

                                            onDirtyChange(true);
                                        }}
                                    >
                                        <SelectTrigger id="receipt-type">
                                            <SelectValue />
                                        </SelectTrigger>

                                        <SelectContent>
                                            <SelectItem value="EXPENSE">
                                                Expense
                                            </SelectItem>

                                            <SelectItem value="INCOME">
                                                Income
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                )}
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="receipt-category">
                                Category
                            </Label>

                            <Controller
                                name="categoryId"
                                control={control}
                                render={({ field }) => (
                                    <Select
                                        value={field.value || "NONE"}
                                        disabled={
                                            readOnly ||
                                            categoriesQuery.isFetching ||
                                            categoriesQuery.isError
                                        }
                                        onValueChange={(value) => {
                                            field.onChange(
                                                value === "NONE"
                                                    ? ""
                                                    : value
                                            );

                                            onDirtyChange(true);
                                        }}
                                    >
                                        <SelectTrigger id="receipt-category">
                                            <SelectValue placeholder="Select category" />
                                        </SelectTrigger>

                                        <SelectContent>
                                            <SelectItem value="NONE">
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

                            {categoriesQuery.isError && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                        void categoriesQuery.refetch()
                                    }
                                >
                                    Retry loading categories
                                </Button>
                            )}

                            {errors.categoryId && (
                                <p className="text-xs text-destructive">
                                    {errors.categoryId.message}
                                </p>
                            )}
                        </div>
                    </div>

                    {errors.root && (
                        <p
                            role="alert"
                            className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
                        >
                            {errors.root.message}
                        </p>
                    )}

                    {!completed && (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <Button
                                type="button"
                                variant="outline"
                                disabled={!isDirty || busy}
                                onClick={resetForm}
                            >
                                <RotateCcw className="size-4" />
                                Reset changes
                            </Button>

                            <Button
                                type="submit"
                                disabled={busy}
                            >
                                {busy ? (
                                    <Loader2 className="size-4 animate-spin" />
                                ) : (
                                    <Save className="size-4" />
                                )}

                                Save reviewed details
                            </Button>
                        </div>
                    )}
                </form>
            </CardContent>
        </Card>
    );
}
