import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum, arbitrumSepolia } from "viem/chains";
import type { ChainPort } from "../../core/ports/chain.port.js";
import { BlockchainRelayError } from "../../core/domain/errors.js";

export const REGISTRY_ABI = parseAbi([
  "function anchorDailyRoot(uint256 dateKey, bytes32 merkleRoot, uint32 totalAgreements, uint256 deadline, bytes calldata signature) external",
  "function batches(uint256 dateKey) external view returns (bytes32 merkleRoot, uint64 anchoredAt, uint32 totalAgreements)",
  "function verifyAgreement(uint256 dateKey, bytes32 agreementHash, bytes32[] calldata merkleProof) external view returns (bool isValid, uint64 anchoredAt, uint32 batchSize)",
]);

export class ArbitrumClient implements ChainPort {
  private readonly publicClient: PublicClient;
  private readonly walletClient?: WalletClient;
  private readonly chain: Chain;

  constructor(
    rpcUrl: string,
    private readonly contractAddress: Hex,
    chainId: number = 42161,
    relayerPrivateKey?: Hex,
  ) {
    this.chain = chainId === 421614 ? arbitrumSepolia : arbitrum;

    this.publicClient = createPublicClient({
      chain: this.chain,
      transport: http(rpcUrl),
    });

    if (relayerPrivateKey) {
      const account = privateKeyToAccount(relayerPrivateKey);
      this.walletClient = createWalletClient({
        account,
        chain: this.chain,
        transport: http(rpcUrl),
      });
    }
  }

  async anchorDailyRoot(
    dateKey: number,
    merkleRoot: Hex,
    totalAgreements: number,
    deadline: bigint,
    signature: Hex,
  ): Promise<Hex> {
    if (!this.walletClient || !this.walletClient.account) {
      throw new BlockchainRelayError(
        "Relayer wallet is not configured for broadcasting transactions",
      );
    }

    try {
      const hash = await this.walletClient.writeContract({
        address: this.contractAddress,
        abi: REGISTRY_ABI,
        functionName: "anchorDailyRoot",
        args: [
          BigInt(dateKey),
          merkleRoot,
          totalAgreements,
          deadline,
          signature,
        ],
        account: this.walletClient.account,
        chain: this.chain,
      });

      // Wait for confirmation on Arbitrum L2 (usually ~1 block)
      await this.publicClient.waitForTransactionReceipt({
        hash,
        confirmations: 1,
      });
      return hash;
    } catch (err: any) {
      throw new BlockchainRelayError(err?.message || "Transaction reverted");
    }
  }

  async isDateAnchored(dateKey: number): Promise<boolean> {
    try {
      const result = await this.publicClient.readContract({
        address: this.contractAddress,
        abi: REGISTRY_ABI,
        functionName: "batches",
        args: [BigInt(dateKey)],
      });
      const [merkleRoot] = result as [Hex, bigint, number];
      return (
        merkleRoot !==
        "0x0000000000000000000000000000000000000000000000000000000000000000"
      );
    } catch {
      return false;
    }
  }

  async verifyAgreementOnChain(
    dateKey: number,
    agreementHash: Hex,
    merkleProof: Hex[],
  ): Promise<{ isValid: boolean; anchoredAt: bigint; batchSize: number }> {
    try {
      const result = await this.publicClient.readContract({
        address: this.contractAddress,
        abi: REGISTRY_ABI,
        functionName: "verifyAgreement",
        args: [BigInt(dateKey), agreementHash, merkleProof],
      });
      const [isValid, anchoredAt, batchSize] = result as [
        boolean,
        bigint,
        number,
      ];
      return { isValid, anchoredAt, batchSize };
    } catch {
      return { isValid: false, anchoredAt: 0n, batchSize: 0 };
    }
  }
}
