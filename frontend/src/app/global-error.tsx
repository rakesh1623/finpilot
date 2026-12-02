"use client";

export default function GlobalError({
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return (
        <html lang="en">
            <body
                style={{
                    margin: 0,
                    background: "#111827",
                    color: "#ffffff",
                    fontFamily: "Arial, sans-serif",
                }}
            >
                <main
                    style={{
                        minHeight: "100vh",
                        display: "grid",
                        placeItems: "center",
                        padding: 24,
                        boxSizing: "border-box",
                    }}
                >
                    <div style={{ textAlign: "center" }}>

                        <h1>FinPilot AI</h1>

                        <h2>Application unavailable</h2>

                        <p>
                            An unexpected error occurred.
                            Please try again.
                        </p>

                        <button
                            onClick={reset}
                            style={{
                                background: "#0d9488",
                                color: "#ffffff",
                                border: 0,
                                borderRadius: 8,
                                padding: "12px 24px",
                                cursor: "pointer",
                            }}
                        >
                            Try again
                        </button>

                    </div>
                </main>
            </body>
        </html>
    );
}