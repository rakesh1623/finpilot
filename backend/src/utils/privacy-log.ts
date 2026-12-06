// Request logs are operational metadata, not financial audit records.
// Export the actual options so the HTTP test exercises the same configuration.
export const privacyHttpOptions = {
    wrapSerializers: false,
    serializers: {
        req: (req: { method?: string }) => ({ method: req.method }),
        res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
        err: () => ({ type: "RequestError" }),
    },
    customSuccessMessage: () => "Request completed",
    customErrorMessage: () => "Request failed",
};
