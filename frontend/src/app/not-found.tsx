import Link from "next/link";

import { FileQuestion } from "lucide-react";

export default function NotFound() {
    return (
        <main className="flex min-h-dvh flex-col items-center justify-center p-6 text-center">

            <div className="mb-6 flex size-20 items-center justify-center rounded-2xl bg-teal-500/10">
                <FileQuestion className="size-10 text-teal-500" />
            </div>

            <p className="text-6xl font-bold tracking-tight">
                404
            </p>

            <h1 className="mt-4 text-2xl font-semibold">
                Page not found
            </h1>

            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
                The page you are looking for doesn&apos;t exist
                or may have been moved.
            </p>

            <Link
                href="/"
                className="mt-6 rounded-lg bg-teal-700 px-5 py-3 text-sm font-medium text-white hover:bg-teal-800"
            >
                Return to FinPilot
            </Link>

        </main>
    );
}