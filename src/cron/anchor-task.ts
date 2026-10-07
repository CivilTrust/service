import type { Hex } from "viem";
import { MerkleTree } from "../core/crypto/merkle.js";
import {
  createRegistryDomain,
  signBatchAttestation,
} from "../core/crypto/eip712.js";
import { formatDateKey } from "../core/domain/date-key.js";
import type { StoragePort } from "../core/ports/storage.port.js";
import type { ChainPort } from "../core/ports/chain.port.js";
import type { AppConfig } from "../infrastructure/config/env.js";

export interface AnchorTaskResult {
  anchored: boolean;
  dateKey: number;
  totalAgreements: number;
  merkleRoot?: Hex;
  txHash?: Hex;
  reason?: string;
}

/**
 * Convenience alias for backward compatibility.
 */
export const getCurrentUTCDateKey = formatDateKey;

/**
 * Executes the daily batch aggregation and on-chain anchoring routine.
 */
export async function runDailyAnchorTask(
  storage: StoragePort,
  chain: ChainPort,
  config: AppConfig,
  targetDateKey?: number,
): Promise<AnchorTaskResult> {
  const dateKey = targetDateKey ?? formatDateKey();

  // 1. Check if already anchored on-chain
  const alreadyOnChain = await chain.isDateAnchored(dateKey);
  if (alreadyOnChain) {
    return {
      anchored: false,
      dateKey,
      totalAgreements: 0,
      reason: "Date already anchored on-chain",
    };
  }

  // 2. Query pending agreements from storage
  const pending = await storage.getPendingAgreements(dateKey);
  if (pending.length === 0) {
    return {
      anchored: false,
      dateKey,
      totalAgreements: 0,
      reason: "No pending agreements for this dateKey",
    };
  }

  const hashes = pending.map((p) => p.agreementHash);

  // 3. Build Merkle tree (OZ double-hash)
  const tree = new MerkleTree(hashes);
  const merkleRoot = tree.getRoot();

  // 4. Self-verify sample proofs (Bricked-day protection)
  const sampleIndices = [0, Math.floor(hashes.length / 2), hashes.length - 1];
  for (const idx of sampleIndices) {
    const proof = tree.getProof(idx);
    const leaf = tree["leaves"][idx];
    const ok = MerkleTree.verify(leaf, proof, merkleRoot);
    if (!ok) {
      throw new Error(`Self-verification failed for leaf at index ${idx}`);
    }
  }

  // 5. Sign EIP-712 BatchAttestation
  const now = Math.floor(Date.now() / 1000);
  const deadline = BigInt(now + 4 * 3600); // 4-hour validity window

  const domain = createRegistryDomain(
    config.CHAIN_ID,
    config.REGISTRY_CONTRACT_ADDRESS,
  );

  const signature = await signBatchAttestation(
    {
      dateKey: BigInt(dateKey),
      merkleRoot,
      totalAgreements: hashes.length,
      deadline,
    },
    config.SIGNER_PRIVATE_KEY,
    domain,
  );

  // 6. Broadcast transaction to Arbitrum One
  const txHash = await chain.anchorDailyRoot(
    dateKey,
    merkleRoot,
    hashes.length,
    deadline,
    signature,
  );

  // 7. Update storage
  await storage.saveAnchoredBatch({
    dateKey,
    merkleRoot,
    totalAgreements: hashes.length,
    txHash,
    anchoredAt: now,
    blockNumber: 0, // Recorded by listener/receipt
    leavesJson: JSON.stringify(hashes),
  });

  await storage.markAgreementsBatched(hashes);

  return {
    anchored: true,
    dateKey,
    totalAgreements: hashes.length,
    merkleRoot,
    txHash,
  };
}
