import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { corsMiddleware } from "./api/middlewares/cors.js";
import { clusterAuthMiddleware } from "./api/middlewares/auth.js";
import { createAgreementsRouter } from "./api/routes/agreements.js";
import { createSyncRouter } from "./api/routes/sync.js";
import { createHealthRouter } from "./api/routes/health.js";
import { jsonError } from "./api/helpers.js";
import { DomainError } from "./core/domain/errors.js";
import type { StoragePort } from "./core/ports/storage.port.js";
import type { ChainPort } from "./core/ports/chain.port.js";
import type { AppConfig } from "./infrastructure/config/env.js";

export function createServiceApp(
  storage: StoragePort,
  config: AppConfig,
  _chain?: ChainPort,
) {
  const app = new Hono();

  // Global error handler
  app.onError((err, c) => {
    if (err instanceof DomainError) {
      return jsonError(
        c,
        err.message,
        (err.statusCode as ContentfulStatusCode) || 400,
      );
    }
    console.error("Unhandled server error:", err);
    return jsonError(c, "Internal server error", 500);
  });

  // Global middlewares
  app.use("*", corsMiddleware);

  // Health and root
  app.route("/", createHealthRouter(config));

  // Public V1 API
  app.route("/api/v1/agreements", createAgreementsRouter(storage, config));

  // Internal Cluster Gossip Sync (Protected)
  const internal = new Hono();
  internal.use("*", clusterAuthMiddleware(config.INTERNAL_CLUSTER_SECRET));
  internal.route("/", createSyncRouter(storage, config));

  app.route("/internal/v1", internal);

  return app;
}
