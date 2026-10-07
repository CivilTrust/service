import type { Hex } from "viem";

export interface ChainPort {
  /**
   * Broadcast anchorDailyRoot transaction to Arbitrum
   */
  anchorDailyRoot(
    dateKey: number,
    merkleRoot: Hex,
    totalAgreements: number,
    deadline: bigint,
    signature: Hex,
  ): Promise<Hex>;

  /**
   * Check if a daily batch has already been anchored on-chain
   */
  isDateAnchored(dateKey: number): Promise<boolean>;

  /**
   * Verify an agreement on-chain via eth_call
   */
  verifyAgreementOnChain(
    dateKey: number,
    agreementHash: Hex,
    merkleProof: Hex[],
  ): Promise<{ isValid: boolean; anchoredAt: bigint; batchSize: number }>;
}
