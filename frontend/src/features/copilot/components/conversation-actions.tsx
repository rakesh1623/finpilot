"use client";

import { useState } from "react";

import {
    MoreHorizontal,
    Pencil,
    Trash2,
    Loader2,
} from "lucide-react";

import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
    useRenameConversationMutation,
    useDeleteConversationMutation,
} from "../copilotApi";

import {
    getConversationTitle,
} from "../copilot.utils";

import {
    getApiErrorMessage,
} from "@/lib/api-error";

import type {
    Conversation,
} from "../copilot.types";

const titleSchema = z
    .string()
    .trim()
    .min(1, "Enter a conversation title")
    .max(100, "Maximum 100 characters");

interface ConversationActionsProps {
    conversation: Conversation;
    disabled?: boolean;
    onDeleted: (id: string) => void;
}

export function ConversationActions({
    conversation,
    disabled,
    onDeleted,
}: ConversationActionsProps) {
    const [dialog, setDialog] = useState<
        "rename" | "delete" | null
    >(null);

    const [title, setTitle] = useState("");

    const [error, setError] =
        useState<string | null>(null);

    const [renameConversation, renameState] =
        useRenameConversationMutation();

    const [deleteConversation, deleteState] =
        useDeleteConversationMutation();

    const busy =
        renameState.isLoading ||
        deleteState.isLoading;

    async function handleRename() {
        if (busy) return;

        const result = titleSchema.safeParse(title);

        if (!result.success) {
            setError(result.error.issues[0].message);
            return;
        }

        try {
            setError(null);

            await renameConversation({
                id: conversation.id,
                title: result.data,
            }).unwrap();

            toast.success("Conversation renamed");

            setDialog(null);
        } catch (error) {
            setError(getApiErrorMessage(error));
        }
    }

    async function handleDelete() {
        if (busy) return;

        try {
            setError(null);

            await deleteConversation(
                conversation.id
            ).unwrap();

            setDialog(null);

            onDeleted(conversation.id);

            toast.success("Conversation deleted");
        } catch (error) {
            setError(getApiErrorMessage(error));
        }
    }

    return (
        <>

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="icon"
                        disabled={disabled}
                        aria-label="Conversation actions"
                        className="size-7 shrink-0"
                    >
                        <MoreHorizontal className="size-4" />
                    </Button>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end">

                    <DropdownMenuItem
                        onSelect={() => {
                            setTitle(
                                getConversationTitle(conversation.title)
                            );

                            setError(null);
                            setDialog("rename");
                        }}
                    >
                        <Pencil className="mr-2 size-4" />
                        Rename
                    </DropdownMenuItem>

                    <DropdownMenuItem
                        className="text-red-500 focus:text-red-500"
                        onSelect={() => {
                            setError(null);
                            setDialog("delete");
                        }}
                    >
                        <Trash2 className="mr-2 size-4" />
                        Delete
                    </DropdownMenuItem>

                </DropdownMenuContent>
            </DropdownMenu>

            <Dialog
                open={dialog !== null}
                onOpenChange={(open) => {
                    if (!open && !busy) {
                        setDialog(null);
                    }
                }}
            >
                <DialogContent>

                    <DialogHeader>
                        <DialogTitle>
                            {dialog === "rename"
                                ? "Rename conversation"
                                : "Delete conversation"}
                        </DialogTitle>

                        <DialogDescription>
                            {dialog === "rename"
                                ? "Choose a descriptive title for this conversation."
                                : "This conversation and all its messages will be permanently deleted."}
                        </DialogDescription>
                    </DialogHeader>

                    <form
                        onSubmit={(event) => {
                            event.preventDefault();

                            if (dialog === "rename") {
                                void handleRename();
                            } else {
                                void handleDelete();
                            }
                        }}
                        className="space-y-4"
                    >

                        {dialog === "rename" && (
                            <Input
                                value={title}
                                onChange={(event) =>
                                    setTitle(event.target.value)
                                }
                                maxLength={100}
                                disabled={busy}
                                aria-label="Conversation title"
                                aria-invalid={Boolean(error)}
                            />
                        )}

                        {error && (
                            <p role="alert" className="text-sm text-red-500">
                                {error}
                            </p>
                        )}

                        <DialogFooter>

                            <Button
                                type="button"
                                variant="outline"
                                disabled={busy}
                                onClick={() => setDialog(null)}
                            >
                                Cancel
                            </Button>

                            <Button
                                type="submit"
                                disabled={busy}
                                variant={
                                    dialog === "delete"
                                        ? "destructive"
                                        : "default"
                                }
                            >
                                {busy && (
                                    <Loader2 className="mr-2 size-4 animate-spin" />
                                )}

                                {dialog === "rename"
                                    ? "Save changes"
                                    : "Delete conversation"}
                            </Button>

                        </DialogFooter>

                    </form>

                </DialogContent>
            </Dialog>

        </>
    );
}