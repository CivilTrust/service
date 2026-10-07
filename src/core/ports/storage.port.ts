import type { Hex } from "viem";
import type {
  AgreementRecord,
  AnchoredBatchRecord,
  SelfHealingLogRecord,
} from "../domain/types.js";

export interface StoragePort {
  /**
   * Insert a new pending agreement record with SCT
   */
  insertAgreement(agreement: Omit<AgreementRecord, "id">): Promise<void>;

  /**
   * Get an agreement by its keccak256 hash
   */
  getAgreementByHash(hash: Hex): Promise<AgreementRecord | null>;

  /**
   * Get all pending agreements for a given calendar dateKey
   */
  getPendingAgreements(dateKey: number): Promise<AgreementRecord[]>;

  /**
   * Mark a list of agreement hashes as batched
   */
  markAgreementsBatched(hashes: Hex[]): Promise<void>;

  /**
   * Save an anchored batch record
   */
  saveAnchoredBatch(batch: AnchoredBatchRecord): Promise<void>;

  /**
   * Get anchored batch by dateKey
   */
  getAnchoredBatch(dateKey: number): Promise<AnchoredBatchRecord | null>;

  /**
   * Record a self-healing recovery event in the audit log
   */
  logSelfHealing(log: Omit<SelfHealingLogRecord, "id">): Promise<void>;
}
