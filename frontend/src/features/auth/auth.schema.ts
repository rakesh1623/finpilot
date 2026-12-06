
import { z } from "zod";

const emailSchema = z
    .string()
    .trim()
    .max(254, "Email is too long")
    .email("Enter a valid email address")
    .toLowerCase();

const bcryptPassword = z.string().refine(
    (value) => value.length > 0 && !/[\uD800-\uDFFF]/u.test(value) &&
        new TextEncoder().encode(value).length <= 72,
    "Password must contain 1–72 UTF-8 bytes and valid Unicode"
);

const passwordSchema = bcryptPassword.refine(
    (value) => Array.from(value).length >= 15 && /\S/u.test(value),
    "Use at least 15 characters and not only whitespace"
);

export const loginSchema = z.object({
    email: emailSchema,
    password: bcryptPassword,
});

export const registerSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(2, "Name must contain at least 2 characters")
            .max(80, "Name is too long"),

        email: emailSchema,

        password: passwordSchema,

        confirmPassword: z
            .string()
            .min(1, "Please confirm your password"),
    })
    .refine(
        (data) =>
            data.password === data.confirmPassword,
        {
            message: "Passwords do not match",
            path: ["confirmPassword"],
        }
    );

export type LoginFormValues =
    z.infer<typeof loginSchema>;

export type RegisterFormValues =
    z.infer<typeof registerSchema>;
