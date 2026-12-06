import { z } from "zod";
import { isBcryptPassword, isNewPassword, MIN_NEW_PASSWORD_LENGTH } from "./auth-policy.js";

const email = z.string().trim().max(254).email("Enter a valid email").transform(value => value.toLowerCase());
const bcryptPassword = z.string().refine(isBcryptPassword, "Password must contain 1–72 UTF-8 bytes and valid Unicode");

export const registerSchema = z.object({
    name: z.string().trim().min(2, "Name must have at least 2 characters").max(80),
    email,
    password: bcryptPassword.refine(isNewPassword, `Password must contain at least ${MIN_NEW_PASSWORD_LENGTH} characters and cannot be only whitespace`),
}).strict();

// Existing shorter passwords remain valid for login. Never trim or normalize passwords.
export const loginSchema = z.object({ email, password: bcryptPassword }).strict();
