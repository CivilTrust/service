-- CivilTrust Service Database Schema (SQLite / Cloudflare D1)
-- Migration: 0001_init.sql

CREATE TABLE IF NOT EXISTS pending_agreements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date_key INTEGER NOT NULL,                -- YYYYMMDD partition
    agreement_hash TEXT NOT NULL UNIQUE,      -- 0x... 32-byte hex keccak256(PDF)
    receipt_timestamp INTEGER NOT NULL,       -- Unix timestamp in SCT (seconds)
    nonce TEXT NOT NULL UNIQUE,               -- 32-byte hex nonce
    sct_signature TEXT NOT NULL,              -- EIP-712 ECDSA signature
    status TEXT NOT NULL DEFAULT 'pending',   -- 'pending' | 'batched'
    created_at INTEGER NOT NULL               -- Server recorded timestamp (ms)
);

CREATE INDEX IF NOT EXISTS idx_pending_date_status ON pending_agreements(date_key, status);
CREATE INDEX IF NOT EXISTS idx_pending_agreement_hash ON pending_agreements(agreement_hash);

CREATE TABLE IF NOT EXISTS anchored_batches (
    date_key INTEGER PRIMARY KEY,
    merkle_root TEXT NOT NULL,
    total_agreements INTEGER NOT NULL,
    tx_hash TEXT NOT NULL,
    anchored_at INTEGER NOT NULL,             -- L2 block timestamp
    block_number INTEGER NOT NULL,
    leaves_json TEXT                          -- Canonical ordered leaves array (for fast proof generation)
);

CREATE TABLE IF NOT EXISTS self_healing_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agreement_hash TEXT NOT NULL,
    original_date_key INTEGER NOT NULL,
    target_date_key INTEGER NOT NULL,
    recovered_at INTEGER NOT NULL,
    recovery_source TEXT NOT NULL             -- 'pdf_upload' | 'gossip_resync'
);
