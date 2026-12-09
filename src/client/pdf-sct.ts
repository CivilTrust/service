import type { Hex } from "viem";
import type { SignedCommitmentToken } from "../core/domain/types.js";
import { createRegistryDomain } from "../core/crypto/eip712.js";

export const SCT_QR_PREFIX = "ct:sct:v1:";

/**
 * Compact SCT payload for QR codes & PDF metadata.
 *
 * Academic Foundation:
 * - Paper: "LegoLog: A Configurable Transparency Log"
 * - Authors: Vivian Fang, Emma Dauterman, Akshay Ravoor, Akshit Dewan, Raluca Ada Popa
 * - Affiliation: UC Berkeley, MIT, Stanford University
 * - Applied Principle: Client-Side Data Availability (DA) self-healing patterns.
 *   Compact receipts embedded in user artifacts allow decentralized state reconstruction.
 */
export interface CompactSCTPayload {
  v: "1.3.0" | "1.5.0";
  c: number; // chainId
  a: Hex; // contract address
  h: Hex; // agreementHash
  d: number; // dateKey
  t: number; // timestamp (epoch seconds)
  n: Hex; // nonce
  s: Hex; // signer
  sig: Hex; // signature
}

/**
 * Encodes a SignedCommitmentToken into a compact base64 string for QR codes
 */
export function encodeSCTForQR(sct: SignedCommitmentToken): string {
  const compact: CompactSCTPayload = {
    v: sct.version,
    c: sct.domain.chainId,
    a: sct.domain.verifyingContract,
    h: sct.message.agreementHash,
    d: sct.message.dateKey,
    t: sct.message.timestamp,
    n: sct.message.nonce,
    s: sct.signer,
    sig: sct.signature,
  };

  const jsonString = JSON.stringify(compact);
  const base64 = btoa(jsonString);
  return `${SCT_QR_PREFIX}${base64}`;
}

/**
 * Decodes a compact QR string back into a SignedCommitmentToken
 */
export function decodeSCTFromQR(qrString: string): SignedCommitmentToken {
  if (!qrString.startsWith(SCT_QR_PREFIX)) {
    throw new Error(`Invalid SCT QR format: missing ${SCT_QR_PREFIX} prefix`);
  }

  const base64 = qrString.slice(SCT_QR_PREFIX.length);
  const jsonString = atob(base64);
  const compact: CompactSCTPayload = JSON.parse(jsonString);

  return {
    version: compact.v,
    domain: createRegistryDomain(compact.c, compact.a),
    message: {
      agreementHash: compact.h,
      dateKey: compact.d,
      timestamp: compact.t,
      nonce: compact.n,
    },
    signer: compact.s,
    signature: compact.sig,
  };
}
