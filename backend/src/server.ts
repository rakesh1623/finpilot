import { createServer } from "node:http";

import { startMetricsReporting } from "./lib/operational-metrics.js";

import app from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";

async function startServer() {
    try {
        await prisma.$connect();

        console.log("PostgreSQL connected successfully");

        const server = createServer({ headersTimeout: 15_000, requestTimeout: 60_000, connectionsCheckingInterval: 5_000 }, app);
        server.listen(env.PORT, () => {
            const stopMetrics = startMetricsReporting();
            server.once("close", stopMetrics);
            console.log(
                `FinPilot API running on http://localhost:${env.PORT}`
            );
        });
    } catch {
        console.error("Server startup failed. Check configuration and database connectivity.");
        await prisma.$disconnect();
        process.exit(1);
    }
}

startServer();
