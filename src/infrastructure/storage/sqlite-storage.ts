import { Database } from "bun:sqlite";
import type { Hex } from "viem";
import type { StoragePort } from "../../core/ports/storage.port.js";
import type {
  AgreementRecord,
  AnchoredBatchRecord,
  SelfHealingLogRecord,
} from "../../core/domain/types.js";
import {
  SQL_INIT_SCHEMA,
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

export class SqliteStorageAdapter implements StoragePort {
  private readonly db: Database;

  constructor(dbPath: string = ":memory:") {
    this.db = new Database(dbPath);
    if (dbPath !== ":memory:") {
      this.db.run("PRAGMA journal_mode = WAL;");
    }
    this.db.run("PRAGMA synchronous = NORMAL;");
    this.db.run("PRAGMA busy_timeout = 5000;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.run(SQL_INIT_SCHEMA);
  }

  async insertAgreement(agreement: Omit<AgreementRecord, "id">): Promise<void> {
    this.db
      .prepare(SQL_INSERT_AGREEMENT)
      .run(
        agreement.dateKey,
        agreement.agreementHash,
        agreement.receiptTimestamp,
        agreement.nonce,
        agreement.sctSignature,
        agreement.status,
        agreement.createdAt,
      );
  }

  async getAgreementByHash(hash: Hex): Promise<AgreementRecord | null> {
    const row = this.db.prepare(SQL_GET_AGREEMENT_BY_HASH).get(hash);
    return row ? mapAgreementRow(row) : null;
  }

  async getPendingAgreements(dateKey: number): Promise<AgreementRecord[]> {
    const rows = this.db.prepare(SQL_GET_PENDING_AGREEMENTS).all(dateKey);
    return rows.map(mapAgreementRow);
  }

  async markAgreementsBatched(hashes: Hex[]): Promise<void> {
    if (hashes.length === 0) return;
    this.db.prepare(getBatchUpdateQuery(hashes.length)).run(...hashes);
  }

  async saveAnchoredBatch(batch: AnchoredBatchRecord): Promise<void> {
    this.db
      .prepare(SQL_SAVE_ANCHORED_BATCH)
      .run(
        batch.dateKey,
        batch.merkleRoot,
        batch.totalAgreements,
        batch.txHash,
        batch.anchoredAt,
        batch.blockNumber,
        batch.leavesJson || null,
      );
  }

  async getAnchoredBatch(dateKey: number): Promise<AnchoredBatchRecord | null> {
    const row = this.db.prepare(SQL_GET_ANCHORED_BATCH).get(dateKey);
    return row ? mapAnchoredBatchRow(row) : null;
  }

  async logSelfHealing(log: Omit<SelfHealingLogRecord, "id">): Promise<void> {
    this.db
      .prepare(SQL_INSERT_SELF_HEALING_LOG)
      .run(
        log.agreementHash,
        log.originalDateKey,
        log.targetDateKey,
        log.recoveredAt,
        log.recoverySource,
      );
  }

  public close(): void {
    this.db.close();
  }
}
