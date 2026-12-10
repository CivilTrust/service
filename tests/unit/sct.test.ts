import { describe, expect, it } from "bun:test";
import { keccak256, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  attachPqcAttestation,
  derivePqcPublicKey,
  generateSCTNonce,
  receiptSignerAddresses,
  sctPqcAttestationDigest,
  signSCT,
  signSctPqcAttestation,
  verifySCT,
  verifySctPqcAttestation,
} from "../../src/core/crypto/sct.js";
import { encodeSCTForQR, decodeSCTFromQR } from "../../src/client/pdf-sct.js";

describe("SCT Receipt Cryptography & QR Encoding", () => {
  const privateKey: Hex =
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
  const domain = {
    name: "CivilTrustRegistry",
    version: "1",
    chainId: 42161,
    verifyingContract: "0x1234567890123456789012345678901234567890" as Hex,
  };

  it("should sign and verify valid SCT correctly", async () => {
    const agreementHash = keccak256(toHex("pdf-agreement-contract-alpha"));
    const dateKey = 20261010;
    const timestamp = 1789345000;
    const nonce = generateSCTNonce(agreementHash, timestamp);

    const sct = await signSCT(
      agreementHash,
      dateKey,
      timestamp,
      nonce,
      privateKey,
      domain,
    );

    expect(sct.version).toBe("1.3.0");
    expect(sct.message.agreementHash).toBe(agreementHash);
    expect(sct.signature.startsWith("0x")).toBe(true);

    const isValid = await verifySCT(sct);
    expect(isValid).toBe(true);
  });

  it("should reject tampered SCT payload", async () => {
    const agreementHash = keccak256(toHex("doc:valid"));
    const sct = await signSCT(
      agreementHash,
      20261010,
      1789345000,
      generateSCTNonce(agreementHash, 1789345000),
      privateKey,
      domain,
    );

    // Tamper hash
    const tamperedHashSCT = {
      ...sct,
      message: {
        ...sct.message,
        agreementHash: keccak256(toHex("doc:tampered")),
      },
    };
    expect(await verifySCT(tamperedHashSCT)).toBe(false);

    // Tamper dateKey
    const tamperedDateSCT = {
      ...sct,
      message: { ...sct.message, dateKey: 20261011 },
    };
    expect(await verifySCT(tamperedDateSCT)).toBe(false);
  });

  it("should encode to and decode from QR code format seamlessly", async () => {
    const agreementHash = keccak256(toHex("pdf-qr-test"));
    const sct = await signSCT(
      agreementHash,
      20260913,
      1789340000,
      generateSCTNonce(agreementHash, 1789340000),
      privateKey,
      domain,
    );

    const qrString = encodeSCTForQR(sct);
    expect(qrString.startsWith("ct:sct:v1:")).toBe(true);

    const decoded = decodeSCTFromQR(qrString);
    expect(decoded.version).toBe("1.3.0");
    expect(decoded.message.agreementHash).toBe(agreementHash);
    expect(decoded.signature).toBe(sct.signature);

    const isValid = await verifySCT(decoded);
    expect(isValid).toBe(true);
  });

  it("should verify SCTs signed by either authorized tier", async () => {
    const receiptSignerKey: Hex =
      "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";
    const groupAddress = privateKeyToAccount(privateKey).address;
    const receiptAddress = privateKeyToAccount(receiptSignerKey).address;

    const agreementHash = keccak256(toHex("doc:layered-tier"));
    const nonce = generateSCTNonce(agreementHash, 1789345000);
    const sct = await signSCT(
      agreementHash,
      20261010,
      1789345000,
      nonce,
      receiptSignerKey,
      domain,
    );

    expect(sct.signer).toBe(receiptAddress);
    expect(await verifySCT(sct, receiptAddress)).toBe(true);
    expect(await verifySCT(sct, groupAddress)).toBe(false);
    expect(
      await verifySCT(sct, receiptSignerAddresses(privateKey, receiptSignerKey)),
    ).toBe(true);
    expect(await verifySCT(sct, receiptSignerAddresses(privateKey))).toBe(false);
  });

  it("should attach PQC ML-DSA-65 attestation while preserving EIP-712 verification", async () => {
    const agreementHash = keccak256(toHex("doc:pqc-sct"));
    const sct = await signSCT(
      agreementHash,
      20261209,
      1789345000,
      generateSCTNonce(agreementHash, 1789345000),
      privateKey,
      domain,
    );
    const digest = sctPqcAttestationDigest(sct);
    expect(digest.startsWith("0x")).toBe(true);

    const pqcSeed = `0x${"42".repeat(32)}` as Hex;
    const pqcPubKey = derivePqcPublicKey(pqcSeed);
    const pqcAttestation = signSctPqcAttestation(sct, pqcSeed);
    const pqcSct = attachPqcAttestation(sct, pqcAttestation);

    expect(pqcSct.version).toBe("1.5.0");
    expect(pqcSct.pqcAttestation?.algorithm).toBe("ML-DSA-65");
    expect(await verifySCT(pqcSct)).toBe(true);
    expect(verifySctPqcAttestation(pqcSct, pqcPubKey)).toBe(true);

    // Tampered agreement hash invalidates PQC attestation
    const tampered = {
      ...pqcSct,
      message: { ...pqcSct.message, agreementHash: keccak256(toHex("tampered")) },
    };
    expect(verifySctPqcAttestation(tampered, pqcPubKey)).toBe(false);
  });
});
