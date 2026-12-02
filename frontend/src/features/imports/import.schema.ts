
import { z } from "zod";

export const MAX_IMPORT_FILE_SIZE =
    5 * 1024 * 1024;

export const ALLOWED_IMPORT_EXTENSIONS = [
    "csv",
    "xls",
    "xlsx",
    "pdf",
];

export const importFileSchema = z
    .custom<File>(
        (value) =>
            typeof File !== "undefined" &&
            value instanceof File,
        "Please select a file"
    )
    .refine(
        (file) => file.size > 0,
        "The selected file is empty"
    )
    .refine(
        (file) =>
            file.size <= MAX_IMPORT_FILE_SIZE,
        "File size must not exceed 5 MB"
    )
    .refine(
        (file) => {
            const extension = file.name
                .split(".")
                .pop()
                ?.toLowerCase();

            return ALLOWED_IMPORT_EXTENSIONS.includes(
                extension ?? ""
            );
        },
        "Only CSV, XLS, XLSX and PDF files are supported"
    );

export const importUploadSchema = z.object({
    file: importFileSchema,
});

export type ImportUploadFormValues =
    z.infer<typeof importUploadSchema>;
