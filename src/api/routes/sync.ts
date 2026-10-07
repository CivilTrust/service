import { Hono } from "hono";
import { receiptSignerAddresses, verifySCT } from "../../core/crypto/sct.js";
import type { StoragePort } from "../../core/ports/storage.port.js";
import type { AppConfig } from "../../infrastructure/config/env.js";
import type { SignedCommitmentToken } from "../../core/domain/types.js";
import { jsonError } from "../helpers.js";

export function createSyncRouter(storage: StoragePort, config: AppConfig) {
  const router = new Hono();

  router.post("/sync", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || !body.sct) {
      return jsonError(c, "Missing sct payload", 400);
    }

    const sct = body.sct as SignedCommitmentToken;
    const expectedSigners = receiptSignerAddresses(
      config.SIGNER_PRIVATE_KEY,
      config.RECEIPT_SIGNER_PRIVATE_KEY,
    );

    const isValid = await verifySCT(sct, expectedSigners);
    if (!isValid) {
      return jsonError(c, "Invalid SCT signature", 401);
    }

    const existing = await storage.getAgreementByHash(
      sct.message.agreementHash,
    );
    if (!existing) {
      await storage.insertAgreement({
        dateKey: sct.message.dateKey,
        agreementHash: sct.message.agreementHash,
        receiptTimestamp: sct.message.timestamp,
        nonce: sct.message.nonce,
        sctSignature: sct.signature,
        status: "pending",
        createdAt: Date.now(),
      });
    }

    return c.json({ success: true, synced: true });
  });

  return router;
}
