import type {
  AgreementRecord,
  AnchoredBatchRecord,
} from "../../core/domain/types.js";

export const SQL_INIT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS pending_agreements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date_key INTEGER NOT NULL,
    agreement_hash TEXT NOT NULL UNIQUE,
    receipt_timestamp INTEGER NOT NULL,
    nonce TEXT NOT NULL UNIQUE,
    sct_signature TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_pending_date_status ON pending_agreements(date_key, status);
  CREATE INDEX IF NOT EXISTS idx_pending_agreement_hash ON pending_agreements(agreement_hash);

  CREATE TABLE IF NOT EXISTS anchored_batches (
    date_key INTEGER PRIMARY KEY,
    merkle_root TEXT NOT NULL,
    total_agreements INTEGER NOT NULL,
    tx_hash TEXT NOT NULL,
    anchored_at INTEGER NOT NULL,
    block_number INTEGER NOT NULL,
    leaves_json TEXT
  );

  CREATE TABLE IF NOT EXISTS self_healing_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agreement_hash TEXT NOT NULL,
    original_date_key INTEGER NOT NULL,
    target_date_key INTEGER NOT NULL,
    recovered_at INTEGER NOT NULL,
    recovery_source TEXT NOT NULL
  );
`;

export const SQL_INSERT_AGREEMENT = `
  INSERT INTO pending_agreements 
  (date_key, agreement_hash, receipt_timestamp, nonce, sct_signature, status, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`;

export const SQL_GET_AGREEMENT_BY_HASH = `
  SELECT * FROM pending_agreements WHERE agreement_hash = ?
`;

export const SQL_GET_PENDING_AGREEMENTS = `
  SELECT * FROM pending_agreements 
  WHERE date_key = ? AND status = 'pending' 
  ORDER BY id ASC
`;

export function getBatchUpdateQuery(hashesCount: number): string {
  const placeholders = Array(hashesCount).fill("?").join(",");
  return `UPDATE pending_agreements SET status = 'batched' WHERE agreement_hash IN (${placeholders})`;
}

export const SQL_SAVE_ANCHORED_BATCH = `
  INSERT OR REPLACE INTO anchored_batches 
  (date_key, merkle_root, total_agreements, tx_hash, anchored_at, block_number, leaves_json)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`;

export const SQL_GET_ANCHORED_BATCH = `
  SELECT * FROM anchored_batches WHERE date_key = ?
`;

export const SQL_INSERT_SELF_HEALING_LOG = `
  INSERT INTO self_healing_logs 
  (agreement_hash, original_date_key, target_date_key, recovered_at, recovery_source)
  VALUES (?, ?, ?, ?, ?)
`;

export function mapAgreementRow(row: any): AgreementRecord {
  return {
    id: row.id,
    dateKey: row.date_key,
    agreementHash: row.agreement_hash,
    receiptTimestamp: row.receipt_timestamp,
    nonce: row.nonce,
    sctSignature: row.sct_signature,
    status: row.status,
    createdAt: row.created_at,
  };
}

export function mapAnchoredBatchRow(row: any): AnchoredBatchRecord {
  return {
    dateKey: row.date_key,
    merkleRoot: row.merkle_root,
    totalAgreements: row.total_agreements,
    txHash: row.tx_hash,
    anchoredAt: row.anchored_at,
    blockNumber: row.block_number,
    leavesJson: row.leaves_json,
  };
}
