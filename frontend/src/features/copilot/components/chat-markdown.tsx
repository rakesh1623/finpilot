"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { memo } from "react";

interface ChatMarkdownProps {
    content: string;
}

export const ChatMarkdown = memo(
    function ChatMarkdown({
        content,
    }: ChatMarkdownProps) {
        return (
            <div className="min-w-0 wrap-break-word text-sm leading-7">

                <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    skipHtml
                    components={{
                        h1: ({ children }) => (
                            <h1 className="mb-3 mt-5 text-xl font-bold">
                                {children}
                            </h1>
                        ),

                        h2: ({ children }) => (
                            <h2 className="mb-3 mt-5 text-lg font-semibold">
                                {children}
                            </h2>
                        ),

                        h3: ({ children }) => (
                            <h3 className="mb-2 mt-4 font-semibold">
                                {children}
                            </h3>
                        ),

                        p: ({ children }) => (
                            <p className="mb-3 last:mb-0">
                                {children}
                            </p>
                        ),

                        ul: ({ children }) => (
                            <ul className="mb-3 list-disc space-y-1 pl-6">
                                {children}
                            </ul>
                        ),

                        ol: ({ children }) => (
                            <ol className="mb-3 list-decimal space-y-1 pl-6">
                                {children}
                            </ol>
                        ),

                        strong: ({ children }) => (
                            <strong className="font-semibold text-foreground">
                                {children}
                            </strong>
                        ),

                        table: ({ children }) => (
                            <div className="my-4 overflow-x-auto rounded-lg border">
                                <table className="w-full border-collapse text-sm">
                                    {children}
                                </table>
                            </div>
                        ),

                        th: ({ children }) => (
                            <th className="whitespace-nowrap border-b bg-muted px-4 py-2 text-left font-semibold">
                                {children}
                            </th>
                        ),

                        td: ({ children }) => (
                            <td className="border-b px-4 py-2">
                                {children}
                            </td>
                        ),

                        blockquote: ({ children }) => (
                            <blockquote className="my-3 border-l-2 border-teal-500 pl-4 text-muted-foreground">
                                {children}
                            </blockquote>
                        ),

                        code: ({ children }) => (
                            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
                                {children}
                            </code>
                        ),

                        pre: ({ children }) => (
                            <pre className="my-3 overflow-x-auto rounded-lg bg-muted p-4">
                                {children}
                            </pre>
                        ),

                        a: ({ children }) => (
                            <span className="underline decoration-dotted">
                                {children}
                            </span>
                        ),

                        img: () => null,

                        hr: () => (
                            <hr className="my-4 border-border" />
                        ),
                    }}
                >
                    {content}
                </ReactMarkdown>

            </div>
        );
    }
);