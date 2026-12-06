"use client";

import {
    useEffect,
    useRef,
    useState,
} from "react";

import {
    ArrowUp,
    Square,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import {
    MAX_CHAT_MESSAGE_LENGTH,
} from "../copilot.constants";

interface ChatComposerProps {
    onSend: (message: string) => void;
    onStop: () => void;
    isStreaming: boolean;
    disabled?: boolean;
}

export function ChatComposer({
    onSend,
    onStop,
    isStreaming,
    disabled = false,
}: ChatComposerProps) {
    const [message, setMessage] = useState("");

    const textareaRef =
        useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        const textarea = textareaRef.current;

        if (!textarea) {
            return;
        }

        textarea.style.height = "auto";

        textarea.style.height = `${Math.min(
            textarea.scrollHeight,
            160
        )}px`;
    }, [message]);

    function submitMessage() {
        const trimmed = message.trim();

        if (
            !trimmed ||
            isStreaming ||
            disabled ||
            trimmed.length > MAX_CHAT_MESSAGE_LENGTH
        ) {
            return;
        }

        onSend(trimmed);

        setMessage("");
    }

    return (
        <div className="border-t bg-background p-3 sm:p-4">

            <form
                onSubmit={(event) => {
                    event.preventDefault();

                    submitMessage();
                }}
                className="mx-auto max-w-3xl"
            >

                <div className="rounded-2xl border bg-card p-3 shadow-sm">

                    <Textarea
                        ref={textareaRef}
                        value={message}
                        onChange={(event) =>
                            setMessage(event.target.value)
                        }
                        maxLength={MAX_CHAT_MESSAGE_LENGTH}
                        placeholder="Ask anything about your finances..."
                        aria-label="Message FinPilot AI"
                        rows={1}
                        disabled={disabled}
                        className="min-h-10 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
                        onKeyDown={(event) => {
                            if (
                                event.key === "Enter" &&
                                !event.shiftKey &&
                                !event.nativeEvent.isComposing
                            ) {
                                event.preventDefault();

                                submitMessage();
                            }
                        }}
                    />

                    <div className="mt-2 flex items-center justify-between">

                        <span className="text-xs text-muted-foreground">
                            {message.length}/{MAX_CHAT_MESSAGE_LENGTH}
                        </span>

                        {isStreaming ? (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onStop}
                                className="gap-2"
                            >
                                <Square className="size-3.5 fill-current" />
                                Stop
                            </Button>
                        ) : (
                            <Button
                                type="submit"
                                size="icon"
                                aria-label="Send message"
                                disabled={!message.trim() || disabled}
                                className="rounded-xl bg-teal-600 text-white hover:bg-teal-700"
                            >
                                <ArrowUp className="size-5" />
                            </Button>
                        )}

                    </div>

                </div>

                <p className="mt-2 text-center text-[11px] text-muted-foreground">
                    Your messages, recent conversation context and relevant financial tool results may be sent to OpenAI. Do not enter passwords, OTPs, PINs or full account/card numbers. AI can make mistakes; verify important financial information.
                </p>

            </form>
        </div>
    );
}