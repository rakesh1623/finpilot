
"use client";

import {
    useRef,
    useState,
    type DragEvent,
} from "react";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import {
    ImagePlus,
    Sparkles,
    Loader2,
    ShieldCheck,
    X,
} from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
} from "@/components/ui/card";

import {
    receiptFileSchema,
    receiptUploadSchema,
    type ReceiptUploadFormValues,
} from "../receipt.schema";

import {
    useScanReceiptMutation,
} from "../receiptApi";

import {
    useImagePreview,
} from "../hooks/use-image-preview";

import {
    formatFileSize,
} from "@/features/imports/import.utils";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

import { cn } from "@/lib/utils";

export function ReceiptUpload() {
    const router = useRouter();

    const inputRef =
        useRef<HTMLInputElement>(null);

    const dragDepth = useRef(0);

    const [file, setFile] =
        useState<File | null>(null);

    const [dragging, setDragging] =
        useState(false);

    const previewUrl = useImagePreview(file);

    const [scanReceipt, scanState] =
        useScanReceiptMutation();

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
    } = useForm<ReceiptUploadFormValues>({
        resolver: zodResolver(receiptUploadSchema),
    });

    const busy =
        isSubmitting || scanState.isLoading;

    function clearFile() {
        setFile(null);
        reset();

        if (inputRef.current) {
            inputRef.current.value = "";
        }
    }

    function selectFile(selected?: File) {
        if (!selected || busy) return;

        clearErrors();

        const result =
            receiptFileSchema.safeParse(selected);

        if (!result.success) {
            clearFile();

            setError("file", {
                message:
                    result.error.issues[0]?.message ??
                    "Invalid image",
            });

            return;
        }

        setFile(selected);

        setValue("file", selected, {
            shouldDirty: true,
            shouldValidate: true,
        });
    }

    function handleDrop(
        event: DragEvent<HTMLDivElement>
    ) {
        event.preventDefault();

        dragDepth.current = 0;
        setDragging(false);

        if (busy) return;

        if (event.dataTransfer.files.length !== 1) {
            clearFile();

            setError("file", {
                message:
                    "Select one receipt image at a time",
            });

            return;
        }

        selectFile(event.dataTransfer.files[0]);
    }

    async function onSubmit(
        values: ReceiptUploadFormValues
    ) {
        clearErrors("root");

        try {
            const response = await scanReceipt(
                values.file
            ).unwrap();

            const {
                receipt,
                alreadyScanned,
            } = response.data;

            if (alreadyScanned) {
                toast.info(
                    "This image has already been scanned"
                );
            } else {
                toast.success(
                    "Receipt extracted successfully"
                );
            }

            router.push(`/receipts/${receipt.id}`);
        } catch (error) {
            setError("root", {
                message: getApiErrorMessage(error),
            });
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>
                    Scan a receipt
                </CardTitle>

                <CardDescription>
                    Extract transaction information
                    from receipts and payment screenshots.
                </CardDescription>
            </CardHeader>

            <CardContent>
                <form
                    noValidate
                    onSubmit={handleSubmit(onSubmit)}
                    className="space-y-4"
                >
                    <input
                        ref={inputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={busy}
                        aria-label="Select receipt image"
                        onChange={(event) => {
                            selectFile(
                                event.target.files?.[0]
                            );

                            event.target.value = "";
                        }}
                    />

                    {!file ? (
                        <div
                            onDragEnter={(event) => {
                                event.preventDefault();

                                if (busy) return;

                                dragDepth.current++;
                                setDragging(true);
                            }}
                            onDragLeave={(event) => {
                                event.preventDefault();

                                dragDepth.current = Math.max(
                                    0,
                                    dragDepth.current - 1
                                );

                                if (dragDepth.current === 0) {
                                    setDragging(false);
                                }
                            }}
                            onDragOver={(event) => {
                                event.preventDefault();

                                event.dataTransfer.dropEffect =
                                    busy ? "none" : "copy";
                            }}
                            onDrop={handleDrop}
                            className={cn(
                                "flex min-h-64 flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed p-6 text-center",
                                dragging
                                    ? "border-teal-500 bg-teal-500/10"
                                    : "border-border bg-muted/30"
                            )}
                        >
                            <ImagePlus className="size-12 text-muted-foreground" />

                            <div className="space-y-1">
                                <p className="font-medium">
                                    {dragging
                                        ? "Drop your receipt here"
                                        : "Drag and drop a receipt image"}
                                </p>

                                <p className="text-sm text-muted-foreground">
                                    JPEG, PNG or WebP · Maximum 5 MB
                                </p>
                            </div>

                            <Button
                                type="button"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                    inputRef.current?.click()
                                }
                            >
                                Browse images
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="relative flex min-h-64 items-center justify-center overflow-hidden rounded-xl border bg-muted/30 p-4">
                                {previewUrl && (
                                    // Local blob URL; no remote image optimization.
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={previewUrl}
                                        alt="Selected receipt preview"
                                        className="max-h-96 max-w-full rounded-lg object-contain"
                                    />
                                )}

                                <Button
                                    type="button"
                                    size="icon"
                                    variant="secondary"
                                    className="absolute right-3 top-3"
                                    disabled={busy}
                                    aria-label="Remove receipt image"
                                    onClick={clearFile}
                                >
                                    <X className="size-4" />
                                </Button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="break-all text-sm font-medium">
                                        {file.name}
                                    </p>

                                    <p className="text-xs text-muted-foreground">
                                        {formatFileSize(file.size)}
                                    </p>
                                </div>

                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={busy}
                                    onClick={() =>
                                        inputRef.current?.click()
                                    }
                                >
                                    Change image
                                </Button>
                            </div>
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
                            className="flex items-center gap-3 rounded-lg border bg-muted/30 p-4"
                        >
                            <Loader2 className="size-6 shrink-0 animate-spin text-teal-500" />

                            <div>
                                <p className="text-sm font-medium">
                                    AI is analyzing your receipt
                                </p>

                                <p className="text-xs text-muted-foreground">
                                    Extracting transaction details
                                    and checking for duplicates...
                                </p>
                            </div>
                        </div>
                    )}

                    <div className="flex items-start gap-2 rounded-lg bg-muted/30 p-3">
                        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-teal-500" />
                        <p className="text-xs text-muted-foreground">
                            Selecting Scan with AI sends a resized copy of your image
                            to OpenAI for extraction. Crop or cover sensitive information
                            before uploading, including account and card numbers, OTPs and PINs.
                            FinPilot does not save the original image, but extracted fields
                            and review data are saved under a generic filename. Review the result before confirming.
                        </p>
                    </div>

                    <Button
                        type="submit"
                        className="w-full"
                        disabled={!file || busy}
                    >
                        {busy ? (
                            <Loader2 className="size-4 animate-spin" />
                        ) : (
                            <Sparkles className="size-4" />
                        )}

                        {busy
                            ? "Analyzing receipt..."
                            : "Scan with AI"}
                    </Button>


                </form>
            </CardContent>
        </Card>
    );
}
