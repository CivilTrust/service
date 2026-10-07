import type { StoragePort } from "../core/ports/storage.port.js";
import type { ChainPort } from "../core/ports/chain.port.js";
import type { AppConfig } from "../infrastructure/config/env.js";
import { getYesterdayDateKey } from "../core/domain/date-key.js";
import { runDailyAnchorTask, type AnchorTaskResult } from "./anchor-task.js";

export async function runFailoverMonitorTask(
  storage: StoragePort,
  chain: ChainPort,
  config: AppConfig,
): Promise<AnchorTaskResult & { failoverActivated: boolean }> {
  // Check yesterday's dateKey
  const targetDateKey = getYesterdayDateKey();

  // Verify on-chain status
  const isAnchored = await chain.isDateAnchored(targetDateKey);
  if (isAnchored) {
    return {
      failoverActivated: false,
      anchored: false,
      dateKey: targetDateKey,
      totalAgreements: 0,
      reason: "Primary node completed anchor successfully",
    };
  }

  // If not anchored by morning, primary node failed -> activate failover!
  console.warn(
    `[FAILOVER ACTIVATED] Primary node missed anchor for dateKey ${targetDateKey}. Rescuing...`,
  );

  const result = await runDailyAnchorTask(
    storage,
    chain,
    config,
    targetDateKey,
  );
  return {
    ...result,
    failoverActivated: true,
  };
}
