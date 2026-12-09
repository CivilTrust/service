import type { Hex } from "viem";

export interface EIP712DomainData {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: Hex;
}

export interface SCTReceiptMessage {
  agreementHash: Hex;
  dateKey: bigint;
  timestamp: bigint;
  nonce: Hex;
}

export interface PqcAttestation {
  algorithm: "ML-DSA-65" | "ML-DSA-87" | "SLH-DSA-SHA2-128f";
  publicKeyCommitment: Hex;
  signature: string;
}

export interface SignedCommitmentToken {
  version: "1.3.0" | "1.5.0";
  domain: EIP712DomainData;
  message: {
    agreementHash: Hex;
    dateKey: number;
    timestamp: number;
    nonce: Hex;
  };
  signer: Hex;
  signature: Hex;
  pqcAttestation?: PqcAttestation;
}

export interface AgreementRecord {
  id?: number;
  dateKey: number;
  agreementHash: Hex;
  receiptTimestamp: number;
  nonce: Hex;
  sctSignature: Hex;
  status: "pending" | "batched";
  createdAt: number;
}

export interface AnchoredBatchRecord {
  dateKey: number;
  merkleRoot: Hex;
  totalAgreements: number;
  txHash: Hex;
  anchoredAt: number;
  blockNumber: number;
  leavesJson?: string;
}

export interface MerkleProofResult {
  leaf: Hex;
  proof: Hex[];
  root: Hex;
  index: number;
}

export interface ProofResponse {
  dateKey: number;
  agreementHash: Hex;
  merkleRoot: Hex;
  merkleProof: Hex[];
  txHash: Hex;
  anchoredAt: number;
}

export interface BatchAttestationMessage {
  dateKey: bigint;
  merkleRoot: Hex;
  totalAgreements: number;
  deadline: bigint;
}

export interface SelfHealingLogRecord {
  id?: number;
  agreementHash: Hex;
  originalDateKey: number;
  targetDateKey: number;
  recoveredAt: number;
  recoverySource: string;
}
