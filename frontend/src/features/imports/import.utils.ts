
export function formatFileSize(
    bytes: number
): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(
        bytes / (1024 * 1024)
    ).toFixed(2)} MB`;
}

export function getRawValue(
    rawData: Record<string, unknown> | null,
    key: string
): string {
    const value = rawData?.[key];

    if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
    ) {
        return String(value);
    }

    return "—";
}

export function downloadImportTemplate() {
    const content = [
        "date,description,amount,type,merchant,category,currency",
        "2026-11-28,Dinner,450,EXPENSE,Swiggy,Food,INR",
        "2026-11-28,Cab ride,350,EXPENSE,Uber,Transport,INR",
        "2026-11-28,Freelance payment,15000,INCOME,Client,Freelance,INR",
    ].join("\r\n");

    const blob = new Blob(
        [content],
        {
            type: "text/csv;charset=utf-8;",
        }
    );

    const url = URL.createObjectURL(blob);

    const anchor =
        document.createElement("a");

    anchor.href = url;
    anchor.download =
        "finpilot-import-template.csv";

    document.body.appendChild(anchor);

    anchor.click();
    anchor.remove();

    window.setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);
}
