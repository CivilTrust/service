import { parseConfig } from "./infrastructure/config/env.js";
import { SqliteStorageAdapter } from "./infrastructure/storage/sqlite-storage.js";
import { ArbitrumClient } from "./infrastructure/chain/arbitrum-client.js";
import { createServiceApp } from "./app.js";
import { runDailyAnchorTask } from "./cron/anchor-task.js";
import { runFailoverMonitorTask } from "./cron/failover-task.js";

const rawEnv = typeof Bun !== "undefined" && Bun.env ? Bun.env : process.env;
const config = parseConfig(rawEnv as Record<string, unknown>);
const storage = new SqliteStorageAdapter(config.DATABASE_PATH);
const chain = new ArbitrumClient(
  config.ARBITRUM_RPC_URL,
  config.REGISTRY_CONTRACT_ADDRESS,
  config.CHAIN_ID,
  config.RELAYER_PRIVATE_KEY,
);

const app = createServiceApp(storage, config, chain);

console.log(
  `[CivilTrust Service] Starting in ${config.NODE_ROLE} mode on port ${config.PORT}`,
);
console.log(
  `[CivilTrust Service] Registry: ${config.REGISTRY_CONTRACT_ADDRESS} (Chain ${config.CHAIN_ID})`,
);

// Standalone Bun HTTP Server
const server = Bun.serve({
  port: config.PORT,
  fetch: app.fetch,
});

// Setup Nightly Cron using Bun 1.4 native cron scheduler (UTC timezone)
let cronJob: { stop: () => void } | null = null;

if (config.NODE_ROLE === "primary") {
  console.log(
    "[CRON] Registering native Bun.cron for primary nightly anchor at 23:59 UTC",
  );
  cronJob = Bun.cron(
    "59 23 * * *",
    async () => {
      console.log("[CRON] Triggering nightly anchor task...");
      await runDailyAnchorTask(storage, chain, config).catch(console.error);
    },
    { tz: "UTC" },
  );
} else if (config.NODE_ROLE === "backup") {
  console.log(
    "[CRON] Registering native Bun.cron for backup failover monitor at 00:05 UTC",
  );
  cronJob = Bun.cron(
    "5 0 * * *",
    async () => {
      console.log("[CRON] Triggering backup failover monitor...");
      await runFailoverMonitorTask(storage, chain, config).catch(console.error);
    },
    { tz: "UTC" },
  );
}

// Graceful shutdown handling
const shutdown = () => {
  console.log("\n[CivilTrust Service] Shutting down gracefully...");
  if (cronJob) {
    cronJob.stop();
  }
  server.stop(true);
  storage.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
