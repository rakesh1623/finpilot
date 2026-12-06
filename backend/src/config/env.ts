import "dotenv/config";
import { z } from "zod";
import { isValidSigningSecret, parseSessionTtl } from "../modules/auth/auth-policy.js";

const envSchema = z.object({
    NODE_ENV: z
        .enum(["development", "production", "test"])
        .default("development"),

    PORT: z.coerce.number().default(5000),
    TRUST_PROXY_CIDRS: z.string().optional(),

    DATABASE_URL: z.string().min(1),

    FRONTEND_URL: z.string().url(),
    JWT_SECRET: z.string().refine(isValidSigningSecret, "JWT_SECRET must be at least 32 characters without surrounding whitespace"),
    JWT_EXPIRES_IN: z.string().default("1d"),

    OPENAI_API_KEY: z.string().min(1),
    OPENAI_MODEL: z.string().default("gpt-4.1-mini"),
    OPENAI_VISION_MODEL: z.string()
        .min(1)
        .default("gpt-4.1-mini"),
});

export const env = envSchema.parse(process.env);

// Fail at startup, before a malformed expiry can issue an unusable token.
export const jwtTtlSeconds = parseSessionTtl(env.JWT_EXPIRES_IN);
