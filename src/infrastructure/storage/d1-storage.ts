import type { D1Database } from "@cloudflare/workers-types";
import type { Hex } from "viem";
import type { StoragePort } from "../../core/ports/storage.port.js";
import type {
  AgreementRecord,
  AnchoredBatchRecord,
  SelfHealingLogRecord,
} from "../../core/domain/types.js";
import {
  SQL_INSERT_AGREEMENT,
  SQL_GET_AGREEMENT_BY_HASH,
  SQL_GET_PENDING_AGREEMENTS,
  getBatchUpdateQuery,
  SQL_SAVE_ANCHORED_BATCH,
  SQL_GET_ANCHORED_BATCH,
  SQL_INSERT_SELF_HEALING_LOG,
  mapAgreementRow,
  mapAnchoredBatchRow,
} from "./sqlite-common.js";

export class D1StorageAdapter implements StoragePort {
  constructor(private readonly db: D1Database) {}

  async insertAgreement(agreement: Omit<AgreementRecord, "id">): Promise<void> {
    await this.db
      .prepare(SQL_INSERT_AGREEMENT)
      .bind(
        agreement.dateKey,
        agreement.agreementHash,
        agreement.receiptTimestamp,
        agreement.nonce,
        agreement.sctSignature,
        agreement.status,
        agreement.createdAt,
      )
      .run();
  }

  async getAgreementByHash(hash: Hex): Promise<AgreementRecord | null> {
    const row = await this.db
      .prepare(SQL_GET_AGREEMENT_BY_HASH)
      .bind(hash)
      .first<any>();
    return row ? mapAgreementRow(row) : null;
  }

  async getPendingAgreements(dateKey: number): Promise<AgreementRecord[]> {
    const { results } = await this.db
      .prepare(SQL_GET_PENDING_AGREEMENTS)
      .bind(dateKey)
      .all<any>();
    return results.map(mapAgreementRow);
  }

  async markAgreementsBatched(hashes: Hex[]): Promise<void> {
    if (hashes.length === 0) return;
    await this.db
      .prepare(getBatchUpdateQuery(hashes.length))
      .bind(...hashes)
      .run();
  }

  async saveAnchoredBatch(batch: AnchoredBatchRecord): Promise<void> {
    await this.db
      .prepare(SQL_SAVE_ANCHORED_BATCH)
      .bind(
        batch.dateKey,
        batch.merkleRoot,
        batch.totalAgreements,
        batch.txHash,
        batch.anchoredAt,
        batch.blockNumber,
        batch.leavesJson || null,
      )
      .run();
  }

  async getAnchoredBatch(dateKey: number): Promise<AnchoredBatchRecord | null> {
    const row = await this.db
      .prepare(SQL_GET_ANCHORED_BATCH)
      .bind(dateKey)
      .first<any>();
    return row ? mapAnchoredBatchRow(row) : null;
  }

  async logSelfHealing(log: Omit<SelfHealingLogRecord, "id">): Promise<void> {
    await this.db
      .prepare(SQL_INSERT_SELF_HEALING_LOG)
      .bind(
        log.agreementHash,
        log.originalDateKey,
        log.targetDateKey,
        log.recoveredAt,
        log.recoverySource,
      )
      .run();
  }
}
