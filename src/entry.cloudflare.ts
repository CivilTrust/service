import type {
  D1Database,
  ExecutionContext,
  ScheduledEvent,
} from "@cloudflare/workers-types";
import { parseConfig } from "./infrastructure/config/env.js";
import { D1StorageAdapter } from "./infrastructure/storage/d1-storage.js";
import { ArbitrumClient } from "./infrastructure/chain/arbitrum-client.js";
import { createServiceApp } from "./app.js";
import { runDailyAnchorTask } from "./cron/anchor-task.js";

export interface CloudflareEnv {
  DB: D1Database;
  [key: string]: unknown;
}

function initWorkerServices(env: CloudflareEnv) {
  const config = parseConfig(env as Record<string, unknown>);
  const storage = new D1StorageAdapter(env.DB);
  const chain = new ArbitrumClient(
    config.ARBITRUM_RPC_URL,
    config.REGISTRY_CONTRACT_ADDRESS,
    config.CHAIN_ID,
    config.RELAYER_PRIVATE_KEY,
  );
  return { config, storage, chain };
}

export default {
  async fetch(
    request: Request,
    env: CloudflareEnv,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const { config, storage, chain } = initWorkerServices(env);
    const app = createServiceApp(storage, config, chain);
    return app.fetch(request, env, ctx);
  },

  async scheduled(
    _event: ScheduledEvent,
    env: CloudflareEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    const { config, storage, chain } = initWorkerServices(env);
    ctx.waitUntil(runDailyAnchorTask(storage, chain, config));
  },
};
