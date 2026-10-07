import { Hono } from "hono";
import type { AppConfig } from "../../infrastructure/config/env.js";

export function createHealthRouter(config: AppConfig) {
  const router = new Hono();

  router.get("/health", (c) => {
    return c.json({
      status: "healthy",
      version: "1.3.0",
      timestamp: Math.floor(Date.now() / 1000),
      nodeRole: config.NODE_ROLE,
      chainId: config.CHAIN_ID,
      registryContract: config.REGISTRY_CONTRACT_ADDRESS,
    });
  });

  return router;
}
