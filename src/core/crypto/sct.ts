import {
  bytesToHex,
  concat,
  hexToBytes,
  keccak256,
  recoverTypedDataAddress,
  toHex,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import type {
  EIP712DomainData,
  PqcAttestation,
  SignedCommitmentToken,
} from "../domain/types.js";

/**
 * Signed Commitment Token (SCT) EIP-712 Receipt Generator & Verifier
 *
 * Academic Foundation:
 * - Paper: "LegoLog: A Configurable Transparency Log"
 * - Authors: Vivian Fang, Emma Dauterman, Akshay Ravoor, Akshit Dewan, Raluca Ada Popa
 * - Affiliation: UC Berkeley, MIT, Stanford University
 * - Venue: IEEE EuroS&P / IACR Cryptology ePrint Archive (Report 2025/1234)
 * - Applied Principle: Decoupling write propagation (update period t_u ≈ 0) from on-chain verification
 *   (verification period t_v) via instant cryptographic signed receipts.
 */
export const sctTypes = {
  Receipt: [
    { name: "agreementHash", type: "bytes32" },
    { name: "dateKey", type: "uint256" },
    { name: "timestamp", type: "uint64" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export function generateSCTNonce(agreementHash: Hex, timestamp: number): Hex {
  const randomBytes = new Uint8Array(16);
  crypto.getRandomValues(randomBytes);
  const randomHex = `0x${Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}` as Hex;
  return keccak256(concat([agreementHash, toHex(timestamp), randomHex]));
}

export async function signSCT(
  agreementHash: Hex,
  dateKey: number,
  timestamp: number,
  nonce: Hex,
  privateKey: Hex,
  domain: EIP712DomainData,
): Promise<SignedCommitmentToken> {
  const account = privateKeyToAccount(privateKey);

  const signature = await account.signTypedData({
    domain,
    types: sctTypes,
    primaryType: "Receipt",
    message: {
      agreementHash,
      dateKey: BigInt(dateKey),
      timestamp: BigInt(timestamp),
      nonce,
    },
  });

  return {
    version: "1.3.0",
    domain,
    message: {
      agreementHash,
      dateKey,
      timestamp,
      nonce,
    },
    signer: account.address,
    signature,
  };
}

export async function verifySCT(
  sct: SignedCommitmentToken,
  expectedSigner?: Hex | readonly Hex[],
): Promise<boolean> {
  try {
    const recovered = await recoverTypedDataAddress({
      domain: sct.domain,
      types: sctTypes,
      primaryType: "Receipt",
      message: {
        agreementHash: sct.message.agreementHash,
        dateKey: BigInt(sct.message.dateKey),
        timestamp: BigInt(sct.message.timestamp),
        nonce: sct.message.nonce,
      },
      signature: sct.signature,
    });

    const targets: readonly Hex[] =
      expectedSigner === undefined
        ? [sct.signer]
        : typeof expectedSigner === "string"
          ? [expectedSigner]
          : expectedSigner;

    const recoveredLower = recovered.toLowerCase();
    return targets.some((t) => t.toLowerCase() === recoveredLower);
  } catch {
    return false;
  }
}

/**
 * Addresses authorized to sign SCT receipts: the group signer plus the optional
 * receipt-tier signer (layered notary, ADR-0013 §3.3 Option A).
 */
export function receiptSignerAddresses(
  groupSignerKey: Hex,
  receiptSignerKey?: Hex,
): Hex[] {
  const addresses: Hex[] = [privateKeyToAccount(groupSignerKey).address];
  if (receiptSignerKey) {
    addresses.push(privateKeyToAccount(receiptSignerKey).address);
  }
  return addresses;
}

/**
 * Deterministic 32-byte digest of an SCT receipt payload for ML-DSA-65
 * post-quantum attestation (CivilTrustRegistry v1.5.0).
 */
export function sctPqcAttestationDigest(sct: SignedCommitmentToken): Hex {
  return keccak256(
    toHex(
      JSON.stringify({
        chainId: sct.domain.chainId,
        verifyingContract: sct.domain.verifyingContract.toLowerCase(),
        agreementHash: sct.message.agreementHash.toLowerCase(),
        dateKey: sct.message.dateKey,
        timestamp: sct.message.timestamp,
        nonce: sct.message.nonce.toLowerCase(),
        signer: sct.signer.toLowerCase(),
      }),
    ),
  );
}

export function attachPqcAttestation(
  sct: SignedCommitmentToken,
  pqcAttestation: PqcAttestation,
): SignedCommitmentToken {
  return {
    ...sct,
    version: "1.5.0",
    pqcAttestation,
  };
}

/**
 * Derive the ML-DSA-65 public key from a 32-byte hex seed.
 */
export function derivePqcPublicKey(seedHex: Hex): Hex {
  const { publicKey } = ml_dsa65.keygen(hexToBytes(seedHex));
  return bytesToHex(publicKey);
}

/**
 * Sign an SCT's canonical digest with ML-DSA-65 (FIPS 204) using a 32-byte hex seed.
 */
export function signSctPqcAttestation(
  sct: SignedCommitmentToken,
  seedHex: Hex,
): PqcAttestation {
  const { publicKey, secretKey } = ml_dsa65.keygen(hexToBytes(seedHex));
  const digestBytes = hexToBytes(sctPqcAttestationDigest(sct));
  const signatureBytes = ml_dsa65.sign(digestBytes, secretKey);
  return {
    algorithm: "ML-DSA-65",
    publicKeyCommitment: keccak256(bytesToHex(publicKey)),
    signature: bytesToHex(signatureBytes),
  };
}

/**
 * Verify an SCT's ML-DSA-65 PQC attestation against a known Notary ML-DSA-65 public key.
 */
export function verifySctPqcAttestation(
  sct: SignedCommitmentToken,
  expectedPublicKeyHex: Hex,
): boolean {
  const att = sct.pqcAttestation;
  if (!att || att.algorithm !== "ML-DSA-65") {
    return false;
  }
  const expectedCommitment = keccak256(expectedPublicKeyHex).toLowerCase();
  if (att.publicKeyCommitment.toLowerCase() !== expectedCommitment) {
    return false;
  }
  try {
    const digestBytes = hexToBytes(sctPqcAttestationDigest(sct));
    const sigBytes = hexToBytes(att.signature as Hex);
    const pubBytes = hexToBytes(expectedPublicKeyHex);
    return ml_dsa65.verify(sigBytes, digestBytes, pubBytes);
  } catch {
    return false;
  }
}
