
"use client";

import {
    useRef,
    useState,
    useCallback,
    type DragEvent,
} from "react";

import { useRouter } from "next/navigation";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import {
    CloudUpload,
    FileSpreadsheet,
    Download,
    Loader2,
    Landmark,
    X,
    FileText,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
} from "@/components/ui/card";

import {
    importFileSchema,
    importUploadSchema,
    type ImportUploadFormValues,
} from "../import.schema";

import {
    useUploadImportMutation,
} from "../importApi";

import {
    downloadImportTemplate,
    formatFileSize,
} from "../import.utils";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

import { cn } from "@/lib/utils";

export function ImportUpload() {
    const router = useRouter();

    const dragDepth = useRef(0);

    const [selectedFile, setSelectedFile] =
        useState<File | null>(null);

    const [isDragging, setIsDragging] =
        useState(false);

    const [uploadImport, uploadState] =
        useUploadImportMutation();

    const {
        handleSubmit,
        setValue,
        setError,
        clearErrors,
        reset,
        formState: {
            errors,
            isSubmitting,
        },
    } = useForm<ImportUploadFormValues>({
        resolver: zodResolver(importUploadSchema),
    });

    const busy =
        isSubmitting || uploadState.isLoading;

    const clearFile = useCallback(() => {
        setSelectedFile(null);
        reset();
    }, [reset]);

    function selectFile(file?: File) {
        if (busy || !file) return;

        clearErrors();

        const result =
            importFileSchema.safeParse(file);

        if (!result.success) {
            clearFile();

            setError("file", {
                message:
                    result.error.issues[0]?.message ??
                    "Invalid file",
            });

            return;
        }

        setSelectedFile(file);

        setValue("file", file, {
            shouldValidate: true,
            shouldDirty: true,
        });
    }

    function handleDragEnter(
        event: DragEvent<HTMLDivElement>
    ) {
        event.preventDefault();

        if (busy) return;

        dragDepth.current++;
        setIsDragging(true);
    }

    function handleDragLeave(
        event: DragEvent<HTMLDivElement>
    ) {
        event.preventDefault();

        dragDepth.current = Math.max(
            0,
            dragDepth.current - 1
        );

        if (dragDepth.current === 0) {
            setIsDragging(false);
        }
    }

    function handleDrop(
        event: DragEvent<HTMLDivElement>
    ) {
        event.preventDefault();

        dragDepth.current = 0;
        setIsDragging(false);

        if (busy) return;

        const files = event.dataTransfer.files;

        if (files.length !== 1) {
            clearFile();

            setError("file", {
                message:
                    "Upload one file at a time",
            });

            return;
        }

        selectFile(files[0]);
    }

    const onSubmit = useCallback(async (
        values: ImportUploadFormValues
    ) => {
        clearErrors("root");

        try {
            const response =
                await uploadImport(
                    values.file
                ).unwrap();

            const batchId =
                response.data.batch.id;

            toast.success(
                "File processed. Review your transactions."
            );

            clearFile();

            router.push(`/imports/${batchId}`);
        } catch (error) {
            setError("root", {
                message: getApiErrorMessage(error),
            });
        }
    }, [clearErrors, clearFile, router, setError, uploadImport]);

    return (
        <Card>
            <CardHeader>
                <CardTitle>
                    Smart transaction import
                </CardTitle>

                <CardDescription>
                    Upload bank statements or transaction
                    spreadsheets. FinPilot automatically detects
                    supported columns and transaction formats.
                </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
                <form
                    noValidate
                    onSubmit={handleSubmit(onSubmit)}
                    className="space-y-4"
                >
                    <input
                        id="transaction-file"
                        type="file"
                        accept=".csv,.xls,.xlsx,.pdf"
                        className="hidden"
                        disabled={busy}
                        aria-label="Select transaction file"
                        onChange={(event) => {
                            selectFile(
                                event.target.files?.[0]
                            );

                            event.target.value = "";
                        }}
                    />

                    <div
                        onDragEnter={handleDragEnter}
                        onDragLeave={handleDragLeave}
                        onDragOver={(event) => {
                            event.preventDefault();

                            event.dataTransfer.dropEffect =
                                busy ? "none" : "copy";
                        }}
                        onDrop={handleDrop}
                        className={cn(
                            "flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
                            isDragging
                                ? "border-teal-500 bg-teal-500/10"
                                : "border-border bg-muted/30",
                            busy && "opacity-70"
                        )}
                    >
                        <CloudUpload className="size-12 text-muted-foreground" />

                        <div className="space-y-1">
                            <p className="font-medium">
                                {isDragging
                                    ? "Drop your file here"
                                    : "Drag and drop your file here"}
                            </p>

                            <p className="text-sm text-muted-foreground">
                                CSV, XLS, XLSX or PDF · Maximum 5 MB
                            </p>

                            <p className="text-xs text-muted-foreground">
                                Up to 1,000 transactions or 50 PDF pages
                            </p>
                        </div>

                        <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                                document
                                    .getElementById("transaction-file")
                                    ?.click();
                            }}
                        >
                            Browse files
                        </Button>
                    </div>

                    {selectedFile && (
                        <div className="flex items-center gap-3 rounded-lg border p-3">
                            {selectedFile.name.toLowerCase().endsWith(".pdf") ? (
                                <FileText className="size-8 shrink-0 text-red-500" />
                            ) : (
                                <FileSpreadsheet className="size-8 shrink-0 text-emerald-500" />
                            )}

                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">
                                    {selectedFile.name}
                                </p>

                                <p className="text-xs text-muted-foreground">
                                    {formatFileSize(
                                        selectedFile.size
                                    )}
                                </p>
                            </div>

                            <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                disabled={busy}
                                aria-label="Remove selected file"
                                onClick={clearFile}
                            >
                                <X className="size-4" />
                            </Button>
                        </div>
                    )}

                    {errors.file && (
                        <p
                            role="alert"
                            className="text-sm text-destructive"
                        >
                            {errors.file.message}
                        </p>
                    )}

                    {errors.root && (
                        <p
                            role="alert"
                            className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
                        >
                            {errors.root.message}
                        </p>
                    )}

                    {busy && (
                        <div
                            role="status"
                            className="flex items-center gap-2 text-sm text-muted-foreground"
                        >
                            <Loader2 className="size-4 animate-spin" />

                            Uploading and validating your
                            transactions...
                        </div>
                    )}

                    <p className="rounded-lg bg-muted/30 p-3 text-xs text-muted-foreground">
                        Statements are parsed by FinPilot, not sent to OpenAI during import.
                        The original file is not saved, but transaction rows, narration,
                        references and review data are stored. New uploads use a generic
                        filename. Only upload statements you are authorized to use.
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={downloadImportTemplate}
                        >
                            <Download className="size-4" />
                            Download CSV template
                        </Button>

                        <Button
                            type="submit"
                            disabled={!selectedFile || busy}
                        >
                            {busy ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <CloudUpload className="size-4" />
                            )}

                            {busy
                                ? "Processing..."
                                : "Upload and review"}
                        </Button>
                    </div>
                </form>
                <div className="space-y-3">
                    <h3 className="text-sm font-semibold">
                        Supported document formats
                    </h3>

                    <div className="grid gap-3 sm:grid-cols-2">

                        {/* Bank statements */}
                        <div className="space-y-2 rounded-xl border p-4">
                            <Landmark className="size-6 text-teal-600 dark:text-teal-400" />

                            <p className="text-sm font-medium">
                                Bank statements
                            </p>

                            <p className="text-xs text-muted-foreground">
                                Supported HDFC PDF and Excel statements,
                                along with compatible debit/credit
                                spreadsheets.
                            </p>

                            <p className="text-xs text-muted-foreground">
                                PDF statements must contain selectable
                                text and must not be password-protected.
                            </p>

                            <p className="text-xs text-amber-600 dark:text-amber-400">
                                Preview only — financial classification
                                review required.
                            </p>
                        </div>

                        {/* Transaction spreadsheets */}
                        <div className="space-y-2 rounded-xl border p-4">
                            <FileSpreadsheet className="size-6 text-emerald-600 dark:text-emerald-400" />

                            <p className="text-sm font-medium">
                                Transaction spreadsheets
                            </p>

                            <p className="text-xs text-muted-foreground">
                                CSV, XLS and XLSX files with flexible
                                column names and automatic header detection.
                            </p>

                            <p className="text-xs text-muted-foreground">
                                Supports ISO and Indian day-first dates
                                in flexible spreadsheet formats.
                                Only INR is supported.
                            </p>

                            <p className="text-xs text-emerald-600 dark:text-emerald-400">
                                Review and import supported transaction templates.
                            </p>
                        </div>

                    </div>
                </div>
                <div className="space-y-3 rounded-xl bg-muted/30 p-4">
                    <h3 className="text-sm font-semibold">
                        FinPilot transaction template
                    </h3>

                    <p className="text-xs text-muted-foreground">
                        Use the following format when preparing
                        your own transaction spreadsheet.
                    </p>

                    <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full min-w-175 text-xs">
                            <thead className="bg-muted">
                                <tr>
                                    {[
                                        "date",
                                        "description",
                                        "amount",
                                        "type",
                                        "merchant",
                                        "category",
                                        "currency",
                                    ].map((column) => (
                                        <th
                                            key={column}
                                            className="px-3 py-2 text-left font-medium"
                                        >
                                            {column}
                                        </th>
                                    ))}
                                </tr>
                            </thead>

                            <tbody>
                                {[
                                    [
                                        "2026-11-25",
                                        "Food delivery",
                                        "450.00",
                                        "EXPENSE",
                                        "Swiggy",
                                        "Food",
                                        "INR",
                                    ],
                                    [
                                        "2026-11-26",
                                        "Monthly salary",
                                        "65000.00",
                                        "INCOME",
                                        "Employer",
                                        "Salary",
                                        "INR",
                                    ],
                                    [
                                        "2026-11-27",
                                        "Cab ride",
                                        "350.00",
                                        "EXPENSE",
                                        "Uber",
                                        "Transport",
                                        "INR",
                                    ],
                                ].map((row, index) => (
                                    <tr
                                        key={index}
                                        className="border-t"
                                    >
                                        {row.map((value, column) => (
                                            <td
                                                key={column}
                                                className="whitespace-nowrap px-3 py-2"
                                            >
                                                {value}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <p className="text-xs text-muted-foreground">
                        <strong>Required:</strong> date,
                        description, amount, type.
                    </p>

                    <p className="text-xs text-muted-foreground">
                        <strong>Optional:</strong> merchant,
                        category, currency.
                    </p>

                    <p className="text-xs text-muted-foreground">
                        Dates must use YYYY-MM-DD. Amounts
                        must be positive. Only INR is supported.
                    </p>

                    <p className="text-xs text-muted-foreground">
                        Transactions are not created until you
                        review and confirm the import.
                    </p>
                </div>
            </CardContent>
        </Card>
    );
}
