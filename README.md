# CivilTrust Notary Service

The official off-chain notary engine and daily batch aggregation service for **CivilTrust**, operating in tandem with the `CivilTrustRegistry` smart contract on Arbitrum One.

---

## What is this Service?

The CivilTrust Notary Service (`@civiltrust/service`) is the off-chain notary engine that operates in tandem with the `CivilTrustRegistry` smart contract. It decouples real-time document signing from on-chain blockchain settlement:

1. **Sub-50ms Realtime Commitments ($t_u \approx 0$):**  
   Issues EIP-712 **Signed Commitment Token (SCT)** receipts immediately upon agreement completion, verifiable on-chain via `verifyReceipt(...)` at zero gas cost.
2. **Automated Daily State Digests ($t_v = 24\text{h}$):**  
   Aggregates 24 hours of agreement hashes into an OpenZeppelin v5 double-hash Merkle tree and broadcasts **exactly 1 L2 transaction per day** (`anchorDailyRoot`) to Arbitrum One (~$0.03 / 800 VND/day).
3. **Cryptographic Proof Serving:**  
   Calculates and delivers $O(\log N)$ Merkle proof paths so judges, lawyers, and verifiers can confirm document authenticity directly against `CivilTrustRegistry.verifyAgreement(...)` for free (0 gas).
4. **Client-Side Data Availability & Self-Healing:**  
   Encodes SCT receipts into compact Base64 strings for PDF QR codes (`ct:sct:v1:...`). If databases are ever lost or corrupted, agreements are restored via `POST /api/v1/agreements/recover` without re-signing.

---

## How the Service Works

The service operates across four core workflows:

### 1. Realtime Ingress & Instant Receipt Issuance (`POST /submit`)
* The client sends the 32-byte agreement hash (`keccak256(PDF)`).
* The service generates a unique 32-byte nonce, constructs the EIP-712 `Receipt` payload, and signs it with the receipt-tier key when configured (`RECEIPT_SIGNER_PRIVATE_KEY`, accepted on-chain via `receiptSigner`), otherwise with the authorized notary key (`batchSigner`) — then records it as `pending`.
* Replicates the receipt to the backup node via internal cluster gossip.
* Returns the SCT receipt in $< 50\text{ms}$. The receipt is immediately verifiable on-chain via `CivilTrustRegistry.verifyReceipt(...)` at 0 gas via `eth_call`.

### 2. Quiet Window Cutoff & Daily Batch Anchoring (`23:55` & `23:59 UTC`)
* **23:55:00 UTC (Quiet Window):** Incoming submissions automatically roll over to tomorrow's dateKey ($D+1$) to allow cross-node sync and prevent boundary race conditions.
* **23:59:00 UTC (Primary Anchor):** The service queries pending agreements for day $D$, builds an OpenZeppelin v5 double-hash Merkle tree, signs the EIP-712 `BatchAttestation`, and broadcasts `anchorDailyRoot` to `CivilTrustRegistry` on Arbitrum One.
* **00:05:00 UTC (Backup Audit):** The secondary backup node audits the blockchain. If the primary missed anchoring, the backup automatically triggers failover rescue.

### 3. Merkle Proof Retrieval (`GET /:dateKey/:hash/proof`)
* When an agreement needs to be proven in court or audited, the service retrieves the anchored batch and constructs the sibling Merkle proof path.
* The verifier passes this proof directly to `CivilTrustRegistry.verifyAgreement(dateKey, hash, proof)` for on-chain mathematical verification (0 gas).

### 4. Client-Side Self-Healing (`POST /recover`)
* If server databases are ever wiped or lost, the user's PDF contains the complete compact SCT payload in its metadata and QR code.
* The user uploads the QR string or raw SCT to `/recover`.
* The service cryptographically verifies the signature against `batchSigner` and re-injects the agreement into the active batch without requiring parties to re-sign.

---

## Service Guarantees & Invariants

| Invariant | Implementation | Benefit |
| :--- | :--- | :--- |
| **Zero-PII Invariant** | Ingests and stores strictly 32-byte hashes (`keccak256(PDF)`). | Absolute privacy: no citizen names, identification numbers (CCCD), or document text exist on servers. |
| **Sub-50ms Receipts ($t_u \approx 0$)** | EIP-712 Signed Commitment Tokens (SCT) signed by the notary key. | Instant legal non-repudiation without waiting for blockchain block confirmations. |
| **Fixed Gas Economics** | OpenZeppelin v5 Merkle trees batch 24 hours of agreements into **exactly 1 tx/day**. | Fixed operational overhead (~100,000 gas ≈ $0.03 / 800 VND/day on Arbitrum One) regardless of volume. |
| **Client-Side Data Availability** | Compact Base64 SCT payload embedded in document QR codes (`ct:sct:v1:...`). | Autonomous self-healing: if server databases are lost, agreements are restored via `POST /recover` without re-signing. |
| **Dual-Node High Availability** | Edge primary (**Cloudflare Workers + D1**) backed by an independent **Bun 1.4 VPS + SQLite (WAL)** auditor. | Resilient against cloud provider outages, edge database loss, and network partitions. |

---

## Codebase Architecture (Hexagonal / Ports & Adapters)

```text
src/
├── core/                        # Pure Domain Logic & WebCrypto (Zero external deps)
│   ├── crypto/                  # Merkle tree (OZ v5), EIP-712 attestation, SCT generator
│   ├── domain/                  # Pure types, date-key calculation utilities, error definitions
│   └── ports/                   # Abstract contracts (StoragePort, ChainPort)
├── infrastructure/              # Pluggable platform adapters
│   ├── storage/                 # D1StorageAdapter, SqliteStorageAdapter, shared DDL & mappers (sqlite-common)
│   ├── chain/                   # ArbitrumClient (Viem L2 RPC & contract interactions)
│   └── config/                  # Zod 4 environment variable validation
├── api/                         # Transport layer (Hono HTTP routes)
│   ├── routes/                  # Consolidated agreements router (submit, proof, status, recover), sync, health
│   ├── middlewares/             # CORS, Cluster Bearer Token authentication
│   └── helpers.ts               # Standardized JSON envelopes & Zod error formatters
├── cron/                        # Scheduled lifecycle routines (Daily anchor, Failover monitor)
├── client/                      # PDF & QR compact encoding/decoding utilities (ct:sct:v1:...)
├── app.ts                       # Universal Hono application factory with centralized onError
├── entry.bun.ts                 # Standalone Bun 1.4 entrypoint (Native Bun.cron, Bun.env, SQLite WAL)
└── entry.cloudflare.ts          # Cloudflare Workers entrypoint (Wrangler, scheduled cron triggers)
```

---

## Development & Testing (Bun)

### Prerequisites
* **[Bun](https://bun.sh/)** v1.4.0 or higher.

### Install
```bash
bun install
```

### Run Locally
```bash
# Mode A: Standalone Bun server (Local SQLite with WAL mode & native Bun.cron)
bun run dev:bun

# Mode B: Cloudflare Workers simulator (Wrangler 4 + Miniflare)
bun run dev
```

### Run Tests
```bash
# Run all unit and integration suites in parallel
bun test --parallel
```

### Build & Format
```bash
# Type check using TypeScript
bun run build

# Format source and test files using Prettier
bun run format
```

---

## Deployment Runbook

### Option A: Cloudflare Workers (Edge Primary Node)
```bash
# 1. Provision D1 database
wrangler d1 create civiltrust-d1

# 2. Apply database schema
wrangler d1 execute civiltrust-d1 --file=./migrations/0001_init.sql

# 3. Set production secrets
wrangler secret put SIGNER_PRIVATE_KEY
wrangler secret put RELAYER_PRIVATE_KEY
wrangler secret put INTERNAL_CLUSTER_SECRET
# Optional: layered notary receipt-tier key (ADR-0013 §3.3 Option A)
wrangler secret put RECEIPT_SIGNER_PRIVATE_KEY

# 4. Deploy worker
wrangler deploy
```

### Option B: Docker Container (Bun 1.4 Backup Auditor Node)
```bash
docker build -f docker/Dockerfile.backup -t civiltrust-auditor .
docker run -d \
  -p 3000:3000 \
  -v $(pwd)/data:/app/data \
  --env-file .env \
  --restart unless-stopped \
  civiltrust-auditor
```

---

## Documentation

* [**System Architecture (`docs/architecture.md`)**](docs/architecture.md): Deep-dive into technical architecture, multi-node topologies, anti-split-brain schedule, and academic citations (*Merkle²*, *LegoLog*).
* [**REST API Reference (`docs/api.md`)**](docs/api.md): Complete endpoint schemas, request/response payload models, and curl examples.

---

## License

GNU Affero General Public License v3.0 (`AGPL-3.0`) — see [LICENSE](./LICENSE).
