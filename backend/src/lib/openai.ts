
import OpenAI from "openai";
import { env } from "../config/env.js";

export const openai = new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    timeout: 30_000,
    // Avoid hidden replay of potentially billable requests.
    maxRetries: 0,
});
