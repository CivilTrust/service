import { describe, expect, it } from "bun:test";
import { keccak256, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  signBatchAttestation,
  verifyBatchAttestation,
} from "../../src/core/crypto/eip712.js";

describe("BatchAttestation EIP-712 Signing", () => {
  const privateKey: Hex =
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
  const signerAddress = privateKeyToAccount(privateKey).address;

  const domain = {
    name: "CivilTrustRegistry",
    version: "1",
    chainId: 42161,
    verifyingContract: "0x1234567890123456789012345678901234567890" as Hex,
  };

  it("should sign and verify BatchAttestation matching contract schema", async () => {
    const message = {
      dateKey: 20261010n,
      merkleRoot: keccak256(toHex("merkle-root-test")),
      totalAgreements: 42,
      deadline: 9999999999n,
    };

    const signature = await signBatchAttestation(message, privateKey, domain);
    expect(signature.startsWith("0x")).toBe(true);

    const isValid = await verifyBatchAttestation(
      message,
      signature,
      signerAddress,
      domain,
    );
    expect(isValid).toBe(true);

    // Wrong signer should fail
    const wrongSigner = "0x000000000000000000000000000000000000dEaD" as Hex;
    expect(
      await verifyBatchAttestation(message, signature, wrongSigner, domain),
    ).toBe(false);

    // Tampered count should fail
    const tamperedMessage = { ...message, totalAgreements: 43 };
    expect(
      await verifyBatchAttestation(
        tamperedMessage,
        signature,
        signerAddress,
        domain,
      ),
    ).toBe(false);
  });
});
