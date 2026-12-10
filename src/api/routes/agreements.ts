import { Hono } from "hono";
import { z } from "zod";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  attachPqcAttestation,
  generateSCTNonce,
  receiptSignerAddresses,
  signSCT,
  signSctPqcAttestation,
  verifySCT,
} from "../../core/crypto/sct.js";
import { createRegistryDomain } from "../../core/crypto/eip712.js";
import { MerkleTree } from "../../core/crypto/merkle.js";
import { getDateKeyWithCutoff } from "../../core/domain/date-key.js";
import type { SignedCommitmentToken } from "../../core/domain/types.js";
import type { StoragePort } from "../../core/ports/storage.port.js";
import type { AppConfig } from "../../infrastructure/config/env.js";
import { decodeSCTFromQR } from "../../client/pdf-sct.js";
import { formatZodError, jsonError, jsonSuccess } from "../helpers.js";

const SubmitSchema = z.object({
  agreementHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/, {
    error: "Must be a 32-byte hex string (0x...)",
  }),
});

const RecoverSchema = z.object({
  sct: z
    .object({
      version: z.enum(["1.3.0", "1.5.0"]),
      domain: z.object({
        name: z.string(),
        version: z.string(),
        chainId: z.number(),
        verifyingContract: z.string(),
      }),
      message: z.object({
        agreementHash: z.string(),
        dateKey: z.number(),
        timestamp: z.number(),
        nonce: z.string(),
      }),
      signer: z.string(),
      signature: z.string(),
      pqcAttestation: z
        .object({
          algorithm: z.enum(["ML-DSA-65", "ML-DSA-87", "SLH-DSA-SHA2-128f"]),
          publicKeyCommitment: z.string(),
          signature: z.string(),
        })
        .optional(),
    })
    .optional(),
  qrPayload: z.string().optional(),
});

export function createAgreementsRouter(
  storage: StoragePort,
  config: AppConfig,
) {
  const router = new Hono();

  // POST /submit: Issue immediate SCT receipt
  router.post("/submit", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = SubmitSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, formatZodError(parsed.error, "Invalid input"), 400);
    }

    const agreementHash = parsed.data.agreementHash as Hex;

    // Check if already registered
    const existing = await storage.getAgreementByHash(agreementHash);
    if (existing) {
      const receiptKey =
        config.RECEIPT_SIGNER_PRIVATE_KEY ?? config.SIGNER_PRIVATE_KEY;
      const baseSct: SignedCommitmentToken = {
        version: "1.3.0",
        domain: createRegistryDomain(
          config.CHAIN_ID,
          config.REGISTRY_CONTRACT_ADDRESS,
        ),
        message: {
          agreementHash: existing.agreementHash,
          dateKey: existing.dateKey,
          timestamp: existing.receiptTimestamp,
          nonce: existing.nonce,
        },
        signer: privateKeyToAccount(receiptKey).address,
        signature: existing.sctSignature,
      };
      const responseSct = config.RECEIPT_PQC_SEED
        ? attachPqcAttestation(
            baseSct,
            signSctPqcAttestation(baseSct, config.RECEIPT_PQC_SEED),
          )
        : baseSct;
      return jsonSuccess(
        c,
        {
          sct: responseSct,
          status: existing.status,
        },
        200,
        "Agreement already registered",
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const dateKey = getDateKeyWithCutoff();
    const nonce = generateSCTNonce(agreementHash, now);
    const domain = createRegistryDomain(
      config.CHAIN_ID,
      config.REGISTRY_CONTRACT_ADDRESS,
    );

    // Sign EIP-712 Receipt (SCT) with the receipt-tier key when configured (layered notary mode)
    const baseSct = await signSCT(
      agreementHash,
      dateKey,
      now,
      nonce,
      config.RECEIPT_SIGNER_PRIVATE_KEY ?? config.SIGNER_PRIVATE_KEY,
      domain,
    );
    const sct = config.RECEIPT_PQC_SEED
      ? attachPqcAttestation(
          baseSct,
          signSctPqcAttestation(baseSct, config.RECEIPT_PQC_SEED),
        )
      : baseSct;

    // Save to storage
    await storage.insertAgreement({
      dateKey,
      agreementHash,
      receiptTimestamp: now,
      nonce,
      sctSignature: sct.signature,
      status: "pending",
      createdAt: Date.now(),
    });

    // Non-blocking gossip to backup node if configured
    if (config.NODE_ROLE === "primary" && config.BACKUP_NODE_URL) {
      c.executionCtx?.waitUntil?.(
        fetch(`${config.BACKUP_NODE_URL}/internal/v1/sync`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.INTERNAL_CLUSTER_SECRET}`,
          },
          body: JSON.stringify({ sct }),
        }).catch(() => {}),
      );
    }

    return jsonSuccess(
      c,
      {
        sct,
        status: "committed_pending_anchor",
      },
      201,
    );
  });

  // GET /:dateKey/:hash/proof: Retrieve Merkle proof for anchored agreement
  router.get("/:dateKey/:hash/proof", async (c) => {
    const dateKeyStr = c.req.param("dateKey");
    const hash = c.req.param("hash").toLowerCase() as Hex;

    const dateKey = parseInt(dateKeyStr, 10);
    if (isNaN(dateKey)) {
      return jsonError(c, "Invalid dateKey", 400);
    }

    const batch = await storage.getAnchoredBatch(dateKey);
    if (!batch) {
      return jsonError(
        c,
        `No anchored batch found for dateKey ${dateKey}`,
        404,
      );
    }

    if (!batch.leavesJson) {
      return jsonError(c, "Leaves data not available for this batch", 500);
    }

    const leaves: Hex[] = JSON.parse(batch.leavesJson);
    const leafIndex = leaves.findIndex((l) => l.toLowerCase() === hash);
    if (leafIndex === -1) {
      return jsonError(
        c,
        `Agreement hash ${hash} not found in batch for dateKey ${dateKey}`,
        404,
      );
    }

    const tree = new MerkleTree(leaves);
    const merkleProof = tree.getProof(leafIndex);

    return jsonSuccess(c, {
      dateKey: batch.dateKey,
      agreementHash: hash,
      merkleRoot: batch.merkleRoot,
      merkleProof,
      txHash: batch.txHash,
      anchoredAt: batch.anchoredAt,
    });
  });

  // GET /status/:hash: Query agreement registration and anchor status
  router.get("/status/:hash", async (c) => {
    const hash = c.req.param("hash").toLowerCase() as Hex;
    const agreement = await storage.getAgreementByHash(hash);

    if (!agreement) {
      return jsonError(c, `Agreement hash ${hash} not found in system`, 404);
    }

    let batchInfo = undefined;
    if (agreement.status === "batched") {
      const batch = await storage.getAnchoredBatch(agreement.dateKey);
      if (batch) {
        batchInfo = {
          txHash: batch.txHash,
          merkleRoot: batch.merkleRoot,
          anchoredAt: batch.anchoredAt,
          blockNumber: batch.blockNumber,
        };
      }
    }

    return jsonSuccess(c, {
      agreementHash: hash,
      status: agreement.status,
      dateKey: agreement.dateKey,
      receiptTimestamp: agreement.receiptTimestamp,
      batch: batchInfo,
    });
  });

  // POST /recover: Self-healing ingestion from offline SCT or PDF QR payload
  router.post("/recover", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = RecoverSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, formatZodError(parsed.error, "Invalid payload"), 400);
    }

    let sct: SignedCommitmentToken;

    if (parsed.data.qrPayload) {
      try {
        sct = decodeSCTFromQR(parsed.data.qrPayload);
      } catch (err: any) {
        return jsonError(
          c,
          `Failed to decode SCT QR string: ${err.message}`,
          400,
        );
      }
    } else if (parsed.data.sct) {
      sct = parsed.data.sct as unknown as SignedCommitmentToken;
    } else {
      return jsonError(c, "Either sct or qrPayload must be provided", 400);
    }

    // 1. Verify that the SCT was legitimately signed by our batchSigner or the receipt-tier signer
    const expectedSigners = receiptSignerAddresses(
      config.SIGNER_PRIVATE_KEY,
      config.RECEIPT_SIGNER_PRIVATE_KEY,
    );
    const isValid = await verifySCT(sct, expectedSigners);
    if (!isValid) {
      return jsonError(
        c,
        "Cryptographic verification failed: forged or tampered SCT",
        401,
      );
    }

    const agreementHash = sct.message.agreementHash;
    const originalDateKey = sct.message.dateKey;

    // 2. Check if it already exists in our database
    const existing = await storage.getAgreementByHash(agreementHash);
    if (existing && existing.status !== "pending") {
      return c.json({
        success: true,
        message: "Agreement is already recorded and anchored",
        status: existing.status,
      });
    }

    // 3. Re-inject into the active batch for upcoming daily anchor
    const targetDateKey = getDateKeyWithCutoff();

    if (!existing) {
      await storage.insertAgreement({
        dateKey: targetDateKey,
        agreementHash,
        receiptTimestamp: sct.message.timestamp,
        nonce: sct.message.nonce,
        sctSignature: sct.signature,
        status: "pending",
        createdAt: Date.now(),
      });
    }

    // 4. Record self-healing event
    await storage.logSelfHealing({
      agreementHash,
      originalDateKey,
      targetDateKey,
      recoveredAt: Date.now(),
      recoverySource: parsed.data.qrPayload
        ? "pdf_qr_upload"
        : "sct_json_upload",
    });

    return jsonSuccess(
      c,
      {
        agreementHash,
        originalDateKey,
        targetDateKey,
        status: "pending",
      },
      200,
      "Agreement successfully self-healed and queued for next anchor",
    );
  });

  return router;
}
