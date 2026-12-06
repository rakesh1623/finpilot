import { AppError } from "../../utils/AppError.js";
import { receiptExtractionSchema } from "./receipt.validation.js";

/** Model output is not client input: invalid extraction is an upstream failure. */
export function validateReceiptModelOutput(status: unknown, output: unknown) {
    if (status !== "completed") throw new AppError(502, "AI could not extract receipt information");
    const result = receiptExtractionSchema.safeParse(output);
    if (!result.success) throw new AppError(502, "AI could not extract receipt information");
    if (!result.data.isTransactionReceipt) {
        throw new AppError(422, "Image does not contain a supported transaction receipt");
    }
    return result.data;
}
