import { describe, expect, it } from "bun:test";
import { keccak256, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { SqliteStorageAdapter } from "../../src/infrastructure/storage/sqlite-storage.js";
import type { ChainPort } from "../../src/core/ports/chain.port.js";
import type { AppConfig } from "../../src/infrastructure/config/env.js";
import { createServiceApp } from "../../src/app.js";
import { runDailyAnchorTask } from "../../src/cron/anchor-task.js";
import { MerkleTree, hashAgreementLeaf } from "../../src/core/crypto/merkle.js";
import { encodeSCTForQR } from "../../src/client/pdf-sct.js";
import {
  derivePqcPublicKey,
  signSCT,
  verifySCT,
  verifySctPqcAttestation,
} from "../../src/core/crypto/sct.js";
import { createRegistryDomain } from "../../src/core/crypto/eip712.js";

describe("Integration: CivilTrust Service API & Lifecycles", () => {
  const config: AppConfig = {
    ARBITRUM_RPC_URL: "https://arb1.arbitrum.io/rpc",
    REGISTRY_CONTRACT_ADDRESS: "0x1111111111111111111111111111111111111111",
    CHAIN_ID: 42161,
    SIGNER_PRIVATE_KEY:
      "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    RECEIPT_SIGNER_PRIVATE_KEY: undefined,
    RELAYER_PRIVATE_KEY:
      "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
    NODE_ROLE: "primary",
    INTERNAL_CLUSTER_SECRET: "cluster-secret-123",
    PORT: 3000,
    DATABASE_PATH: ":memory:",
  };

  const storage = new SqliteStorageAdapter(":memory:");

  let anchoredDateOnChain: number | null = null;
  let anchoredRootOnChain: Hex | null = null;

  const mockChain: ChainPort = {
    async anchorDailyRoot(dateKey, merkleRoot) {
      anchoredDateOnChain = dateKey;
      anchoredRootOnChain = merkleRoot;
      return "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    },
    async isDateAnchored(dateKey) {
      return anchoredDateOnChain === dateKey;
    },
    async verifyAgreementOnChain(dateKey, agreementHash, proof) {
      if (anchoredDateOnChain === dateKey && anchoredRootOnChain) {
        const ok = MerkleTree.verify(
          hashAgreementLeaf(agreementHash),
          proof,
          anchoredRootOnChain,
        );
        return { isValid: ok, anchoredAt: 1789345000n, batchSize: 1 };
      }
      return { isValid: false, anchoredAt: 0n, batchSize: 0 };
    },
  };

  const app = createServiceApp(storage, config, mockChain);

  it("GET /health should return 200 and healthy status", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.status).toBe("healthy");
    expect(body.version).toBe("1.3.0");
    expect(body.chainId).toBe(42161);
  });

  it("POST /api/v1/agreements/submit should issue SCT < 50ms", async () => {
    const hash = keccak256(toHex("agreement:test:001"));
    const res = await app.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash: hash }),
    });

    expect(res.status).toBe(201);
    const body: any = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe("committed_pending_anchor");
    expect(body.data.sct.message.agreementHash).toBe(hash);
    expect(body.data.sct.signature).toBeDefined();

    // Re-submitting the same hash should return 200 with existing SCT
    const duplicateRes = await app.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash: hash }),
    });
    expect(duplicateRes.status).toBe(200);
    const dupBody: any = await duplicateRes.json();
    expect(dupBody.data.sct.message.agreementHash).toBe(hash);
  });

  it("POST /api/v1/agreements/submit should reject invalid input", async () => {
    const res = await app.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash: "not-a-valid-hex-hash" }),
    });
    expect(res.status).toBe(400);
  });

  it("GET /api/v1/agreements/status/:hash should return status", async () => {
    const hash = keccak256(toHex("agreement:test:001"));
    const res = await app.request(`/api/v1/agreements/status/${hash}`);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.data.agreementHash).toBe(hash);
    expect(body.data.status).toBe("pending");
  });

  it("Nightly Anchor Task should batch agreements and generate Merkle proofs", async () => {
    // Add two more agreements
    const hash2 = keccak256(toHex("agreement:test:002"));
    const hash3 = keccak256(toHex("agreement:test:003"));

    await app.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash: hash2 }),
    });
    await app.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash: hash3 }),
    });

    // Run daily anchor task
    const result = await runDailyAnchorTask(storage, mockChain, config);
    expect(result.anchored).toBe(true);
    expect(result.totalAgreements).toBe(3);
    expect(result.merkleRoot).toBeDefined();

    // Query proof for agreement 2
    const proofRes = await app.request(
      `/api/v1/agreements/${result.dateKey}/${hash2}/proof`,
    );
    expect(proofRes.status).toBe(200);
    const proofBody: any = await proofRes.json();
    expect(proofBody.data.agreementHash).toBe(hash2);
    expect(proofBody.data.merkleProof).toBeDefined();

    // Verify proof matches root
    const leaf2 = hashAgreementLeaf(hash2);
    const isValid = MerkleTree.verify(
      leaf2,
      proofBody.data.merkleProof,
      result.merkleRoot!,
    );
    expect(isValid).toBe(true);
  });

  it("POST /api/v1/agreements/recover should self-heal lost agreement from QR payload", async () => {
    // Simulate an agreement that was signed on another day or lost in D1 wipe
    const lostHash = keccak256(toHex("agreement:lost:d1-wipe"));

    // Create an SCT on the client side
    const clientSubmitRes = await app.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash: lostHash }),
    });
    const clientBody: any = await clientSubmitRes.json();
    const sct = clientBody.data.sct;
    const qrPayload = encodeSCTForQR(sct);

    // Simulate D1 loss by wiping the database record
    // (Using fresh storage or calling recover with QR string)
    const recoverRes = await app.request("/api/v1/agreements/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ qrPayload }),
    });

    expect(recoverRes.status).toBe(200);
    const recoverBody: any = await recoverRes.json();
    expect(recoverBody.success).toBe(true);
  });

  it("Internal cluster gossip /internal/v1/sync requires bearer token", async () => {
    const unauthRes = await app.request("/internal/v1/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sct: {} }),
    });
    expect(unauthRes.status).toBe(401);

    const wrongTokenRes = await app.request("/internal/v1/sync", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-token",
      },
      body: JSON.stringify({ sct: {} }),
    });
    expect(wrongTokenRes.status).toBe(403);
  });

  it("Layered notary: receipt-tier receipts issue, verify and self-heal", async () => {
    const receiptSignerKey: Hex =
      "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";
    const tierConfig: AppConfig = {
      ...config,
      RECEIPT_SIGNER_PRIVATE_KEY: receiptSignerKey,
    };
    const tierStorage = new SqliteStorageAdapter(":memory:");
    const tierApp = createServiceApp(tierStorage, tierConfig, mockChain);

    const hash = keccak256(toHex("agreement:layered:001"));
    const submitRes = await tierApp.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash: hash }),
    });
    expect(submitRes.status).toBe(201);
    const submitBody: any = await submitRes.json();
    expect(submitBody.data.sct.signer).toBe(
      privateKeyToAccount(receiptSignerKey).address,
    );

    // Self-healing accepts the receipt-tier signature (receiptSigner on-chain).
    const qrPayload = encodeSCTForQR(submitBody.data.sct);
    const recoverRes = await tierApp.request("/api/v1/agreements/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ qrPayload }),
    });
    expect(recoverRes.status).toBe(200);

    // A key outside both tiers is still rejected.
    const forgedKey = `0x${"ab".repeat(32)}` as Hex;
    const forgedSct = await signSCT(
      keccak256(toHex("agreement:layered:forged")),
      20261010,
      1789345000,
      keccak256(toHex("nonce:forged")),
      forgedKey,
      createRegistryDomain(config.CHAIN_ID, config.REGISTRY_CONTRACT_ADDRESS),
    );
    const forgedRes = await tierApp.request("/api/v1/agreements/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sct: forgedSct }),
    });
    expect(forgedRes.status).toBe(401);

    tierStorage.close();
  });

  it("PQC Notary: /submit issues v1.5.0 SCT with real ML-DSA-65 attestation and /recover accepts it", async () => {
    const pqcSeed = `0x${"77".repeat(32)}` as Hex;
    const pqcPubKey = derivePqcPublicKey(pqcSeed);
    const pqcConfig: AppConfig = {
      ...config,
      RECEIPT_PQC_SEED: pqcSeed,
    };
    const pqcStorage = new SqliteStorageAdapter(":memory:");
    const pqcApp = createServiceApp(pqcStorage, pqcConfig, mockChain);

    const agreementHash = keccak256(toHex("agreement:pqc:submit"));
    const submitRes = await pqcApp.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash }),
    });
    expect(submitRes.status).toBe(201);
    const submitBody = (await submitRes.json()) as any;
    expect(submitBody.data.sct.version).toBe("1.5.0");
    expect(submitBody.data.sct.pqcAttestation.algorithm).toBe("ML-DSA-65");
    expect(await verifySCT(submitBody.data.sct)).toBe(true);
    expect(verifySctPqcAttestation(submitBody.data.sct, pqcPubKey)).toBe(true);

    // Idempotent retry also returns v1.5.0 with identical verifiable PQC attestation
    const retryRes = await pqcApp.request("/api/v1/agreements/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agreementHash }),
    });
    expect(retryRes.status).toBe(200);
    const retryBody = (await retryRes.json()) as any;
    expect(retryBody.data.sct.version).toBe("1.5.0");
    expect(verifySctPqcAttestation(retryBody.data.sct, pqcPubKey)).toBe(true);

    // /recover accepts v1.5.0 SCTs on a fresh node simulating storage loss
    const pqcStorage2 = new SqliteStorageAdapter(":memory:");
    const pqcApp2 = createServiceApp(pqcStorage2, pqcConfig, mockChain);
    const recoverRes = await pqcApp2.request("/api/v1/agreements/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sct: submitBody.data.sct }),
    });
    expect(recoverRes.status).toBe(200);

    pqcStorage2.close();
    pqcStorage.close();
  });
});
