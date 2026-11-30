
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
    categorySchema,
    type CategoryFormValues,
} from "../category.schema";

import {
    useCreateCategoryMutation,
    useUpdateCategoryMutation,
} from "../categoryApi";

import type {
    Category,
} from "../category.types";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

interface CategoryDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    category?: Category | null;
}

export function CategoryDialog({
    open,
    onOpenChange,
    category,
}: CategoryDialogProps) {
    const isEditing = Boolean(category);

    const [createCategory, createState] =
        useCreateCategoryMutation();

    const [updateCategory, updateState] =
        useUpdateCategoryMutation();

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
    } = useForm<CategoryFormValues>({
        resolver: zodResolver(categorySchema),
        defaultValues: {
            name: "",
            type: "EXPENSE",
        },
    });

    const busy =
        isSubmitting ||
        createState.isLoading ||
        updateState.isLoading;

    useEffect(() => {
        if (!open) return;

        reset({
            name: category?.name ?? "",
            type: category?.type ?? "EXPENSE",
        });
    }, [open, category, reset]);

    async function onSubmit(
        values: CategoryFormValues
    ) {
        clearErrors("root");

        try {
            if (category) {
                await updateCategory({
                    id: category.id,
                    body: {
                        name: values.name,
                    },
                }).unwrap();

                toast.success("Category updated");
            } else {
                await createCategory(values).unwrap();

                toast.success("Category created");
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
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {isEditing
                            ? "Edit category"
                            : "Add category"}
                    </DialogTitle>

                    <DialogDescription>
                        Organize your financial activity
                        using custom categories.
                    </DialogDescription>
                </DialogHeader>

                <form
                    noValidate
                    onSubmit={handleSubmit(onSubmit)}
                    className="space-y-4"
                >
                    <div className="space-y-2">
                        <Label htmlFor="category-name">
                            Category name
                        </Label>

                        <Input
                            id="category-name"
                            placeholder="e.g. Travel"
                            disabled={busy}
                            aria-invalid={Boolean(errors.name)}
                            {...register("name")}
                        />

                        {errors.name && (
                            <p className="text-xs text-destructive">
                                {errors.name.message}
                            </p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="category-type">
                            Category type
                        </Label>

                        <Controller
                            name="type"
                            control={control}
                            render={({ field }) => (
                                <Select
                                    value={field.value}
                                    onValueChange={field.onChange}
                                    disabled={busy || isEditing}
                                >
                                    <SelectTrigger
                                        id="category-type"
                                        className="w-full"
                                    >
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

                        {isEditing && (
                            <p className="text-xs text-muted-foreground">
                                Category type cannot be changed
                                after creation.
                            </p>
                        )}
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
                            disabled={busy}
                        >
                            {busy && (
                                <Loader2 className="size-4 animate-spin" />
                            )}

                            {isEditing
                                ? "Save changes"
                                : "Create category"}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
