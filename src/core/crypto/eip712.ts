import { recoverTypedDataAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type {
  BatchAttestationMessage,
  EIP712DomainData,
} from "../domain/types.js";

export const batchAttestationTypes = {
  BatchAttestation: [
    { name: "dateKey", type: "uint256" },
    { name: "merkleRoot", type: "bytes32" },
    { name: "totalAgreements", type: "uint32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/**
 * Creates canonical EIP-712 domain data for CivilTrustRegistry
 */
export function createRegistryDomain(
  chainId: number,
  verifyingContract: Hex,
): EIP712DomainData {
  return {
    name: "CivilTrustRegistry",
    version: "1",
    chainId,
    verifyingContract,
  };
}

export async function signBatchAttestation(
  message: BatchAttestationMessage,
  privateKey: Hex,
  domain: EIP712DomainData,
): Promise<Hex> {
  const account = privateKeyToAccount(privateKey);

  return account.signTypedData({
    domain,
    types: batchAttestationTypes,
    primaryType: "BatchAttestation",
    message: {
      dateKey: message.dateKey,
      merkleRoot: message.merkleRoot,
      totalAgreements: message.totalAgreements,
      deadline: message.deadline,
    },
  });
}

export async function verifyBatchAttestation(
  message: BatchAttestationMessage,
  signature: Hex,
  expectedSigner: Hex,
  domain: EIP712DomainData,
): Promise<boolean> {
  try {
    const recovered = await recoverTypedDataAddress({
      domain,
      types: batchAttestationTypes,
      primaryType: "BatchAttestation",
      message: {
        dateKey: message.dateKey,
        merkleRoot: message.merkleRoot,
        totalAgreements: message.totalAgreements,
        deadline: message.deadline,
      },
      signature,
    });

    return recovered.toLowerCase() === expectedSigner.toLowerCase();
  } catch {
    return false;
  }
}
