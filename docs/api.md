# CivilTrust Service — API Reference (v1.3.0)

The CivilTrust Notary Service exposes public REST endpoints for agreement notarization, proof retrieval, document verification status, and self-healing recovery, alongside protected internal endpoints for multi-node cluster synchronization.

---

## Overview & Conventions

### Base URLs
- **Edge Primary (Cloudflare Workers):** `https://service.civiltrust.vn` (or `http://localhost:8787` in local dev)
- **Backup Node (Bun VPS):** `http://localhost:3000`

### Headers & Content Types
- `Content-Type: application/json` for all POST requests.
- `Authorization: Bearer <INTERNAL_CLUSTER_SECRET>` for `/internal/*` routes.
- Standard CORS headers (`Access-Control-Allow-Origin: *`, `Methods: GET, POST, OPTIONS`) are active across all public routes.

### Cryptographic Encoding
- **Hashes (`bytes32`):** `0x`-prefixed 64-character hexadecimal strings (`/^0x[a-fA-F0-9]{64}$/`).
- **Signatures (`bytes`):** `0x`-prefixed 130-character hexadecimal strings representing secp256k1 EIP-712 signatures (`65 bytes = r(32) + s(32) + v(1)`).
- **Date Keys:** 8-digit integers formatted as `YYYYMMDD` (UTC). Cutoff at `23:55:00 UTC` rolls into the next day's key.

---

## 1. Agreement Ingress & Notarization

### `POST /api/v1/agreements/submit`
Submit a 32-byte agreement hash (`keccak256(PDF)`) to obtain an immediate, non-repudiable EIP-712 **Signed Commitment Token (SCT)** receipt in $< 50\text{ms}$.

#### Request Body
```json
{
  "agreementHash": "0x4a7f9b8c2d1e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a"
}
```

| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `agreementHash` | `string (Hex)` | Yes | 32-byte keccak256 hash of the finalized agreement document (`0x...`). |

#### Responses

**`201 Created` — New Agreement Notarized**
```json
{
  "success": true,
  "data": {
    "sct": {
      "version": "1.3.0",
      "domain": {
        "name": "CivilTrustRegistry",
        "version": "1",
        "chainId": 42161,
        "verifyingContract": "0x1111111111111111111111111111111111111111"
      },
      "message": {
        "agreementHash": "0x4a7f9b8c2d1e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a",
        "dateKey": 20261010,
        "timestamp": 1789345000,
        "nonce": "0x89abcdef0123456789abcdef0123456789abcdef0123456789abcdef01234567"
      },
      "signer": "0x9876543210987654321098765432109876543210",
      "signature": "0x..."
    },
    "status": "committed_pending_anchor"
  }
}
```

**`200 OK` — Idempotent Re-submission (Already Registered)**
If the hash was previously submitted, the existing valid SCT is returned idempotently:
```json
{
  "success": true,
  "message": "Agreement already registered",
  "data": {
    "sct": { ... },
    "status": "pending"
  }
}
```

**`400 Bad Request` — Invalid Input**
```json
{
  "error": "Must be a 32-byte hex string (0x...)"
}
```

---

## 2. Merkle Proof Retrieval

### `GET /api/v1/agreements/:dateKey/:hash/proof`
Retrieve the OpenZeppelin v5 double-hash Merkle proof for an agreement that has been anchored on Arbitrum One in a nightly digest.

#### Path Parameters
| Parameter | Type | Description |
| :--- | :--- | :--- |
| `dateKey` | `number` | The date key under which the batch was anchored (format: `YYYYMMDD`). |
| `hash` | `string (Hex)` | The 32-byte agreement hash (`0x...`). |

#### Responses

**`200 OK` — Proof Retrieved**
```json
{
  "success": true,
  "data": {
    "dateKey": 20261010,
    "agreementHash": "0x4a7f9b8c2d1e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a",
    "merkleRoot": "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
    "merkleProof": [
      "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    ],
    "txHash": "0x9999999999999999999999999999999999999999999999999999999999999999",
    "anchoredAt": 1789345200
  }
}
```

**`404 Not Found` — Batch or Agreement Not Found**
```json
{
  "error": "No anchored batch found for dateKey 20261010"
}
```
*or*
```json
{
  "error": "Agreement hash 0x4a7f... not found in batch for dateKey 20261010"
}
```

---

## 3. Agreement Lifecycle Status

### `GET /api/v1/agreements/status/:hash`
Query the real-time registration and anchoring status of an agreement hash across both off-chain buffer storage and on-chain contract state.

#### Path Parameters
| Parameter | Type | Description |
| :--- | :--- | :--- |
| `hash` | `string (Hex)` | 32-byte agreement hash (`0x...`). |

#### Responses

**`200 OK`**
```json
{
  "success": true,
  "data": {
    "agreementHash": "0x4a7f9b8c2d1e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a",
    "status": "pending",
    "dateKey": 20261010,
    "receiptTimestamp": 1789345000,
    "batch": null
  }
}
```

*Lifecycle status values:*
- `pending`: Registered and issued SCT receipt; queued for upcoming nightly anchor.
- `batched`: Aggregated into a completed daily Merkle root anchored on Arbitrum.

**`404 Not Found`**
```json
{
  "error": "Agreement hash 0x... not found in system"
}
```

---

## 4. Self-Healing Document Recovery

### `POST /api/v1/agreements/recover`
Re-inject a lost or corrupted agreement record into the active batch using an existing Signed Commitment Token (SCT) or the Base64 QR code payload embedded inside the user's PDF.

#### Request Body
Provide either `qrPayload` or `sct`:

*Option A: QR Code String (Recommended for PDF integrations)*
```json
{
  "qrPayload": "ct:sct:v1:eyJ2IjoiMS4zLjAiLCJjIjo0MjE2MSwiYSI6IjB4Li4uIiwiaCI6IjB4Li4uIn0="
}
```

*Option B: Raw SCT Object*
```json
{
  "sct": {
    "version": "1.3.0",
    "domain": { ... },
    "message": { ... },
    "signer": "0x...",
    "signature": "0x..."
  }
}
```

#### Responses

**`200 OK` — Successfully Self-Healed**
```json
{
  "success": true,
  "message": "Agreement successfully self-healed and queued for next anchor",
  "data": {
    "agreementHash": "0x4a7f9b8c2d1e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a",
    "originalDateKey": 20261008,
    "targetDateKey": 20261010,
    "status": "pending"
  }
}
```

**`401 Unauthorized` — Tampered or Forged Token**
```json
{
  "error": "Cryptographic verification failed: forged or tampered SCT"
}
```

**`400 Bad Request` — Missing or Invalid Payload**
```json
{
  "error": "Either sct or qrPayload must be provided"
}
```

---

## 5. Cluster Gossip Synchronization (Internal)

### `POST /internal/v1/sync`
Non-blocking replication hook called by the Primary Edge Node to replicate newly issued SCT receipts to the Backup Node.

#### Headers
```http
Authorization: Bearer <INTERNAL_CLUSTER_SECRET>
Content-Type: application/json
```

#### Request Body
```json
{
  "sct": {
    "version": "1.3.0",
    "domain": { ... },
    "message": { ... },
    "signer": "0x...",
    "signature": "0x..."
  }
}
```

#### Responses
**`200 OK`**
```json
{
  "success": true,
  "synced": true
}
```

**`401 Unauthorized` / `403 Forbidden`**
```json
{
  "error": "Missing cluster authorization token"
}
```

---

## 6. Service Health & Diagnostics

### `GET /health`
Liveness and readiness probe reporting node operational parameters.

#### Responses

**`200 OK`**
```json
{
  "status": "healthy",
  "version": "1.3.0",
  "timestamp": 1789345000,
  "nodeRole": "primary",
  "chainId": 42161,
  "registryContract": "0x1111111111111111111111111111111111111111"
}
```
