import { concat, encodeAbiParameters, keccak256, type Hex } from "viem";

/**
 * OpenZeppelin v5 Standard Double-Hash Leaf Construction
 * leaf = keccak256(bytes.concat(keccak256(abi.encode(agreementHash))))
 *
 * Academic Foundation:
 * - Paper: "Merkle²: A Low-Latency Transparency Log System"
 * - Authors: Yuncong Hu, Kian Hooshmand, Harika Kalidhindi, Seung Jin Yang, Raluca Ada Popa
 * - Affiliation: UC Berkeley (RISELab)
 * - Venue: IEEE Symposium on Security and Privacy (IEEE S&P 2021)
 * - Applied Principle: Chronological state aggregation and logarithmic membership monitoring.
 */
export function hashAgreementLeaf(agreementHash: Hex): Hex {
  const inner = keccak256(
    encodeAbiParameters([{ type: "bytes32" }], [agreementHash]),
  );
  return keccak256(inner);
}

/**
 * OpenZeppelin v5 Standard Sorted Pair Parent Hash
 * parent = a < b ? keccak256(concat([a, b])) : keccak256(concat([b, a]))
 */
export function hashPair(a: Hex, b: Hex): Hex {
  return BigInt(a) < BigInt(b)
    ? keccak256(concat([a, b]))
    : keccak256(concat([b, a]));
}

export class MerkleTree {
  private readonly leaves: Hex[];
  private readonly layers: Hex[][];

  constructor(agreementHashes: Hex[]) {
    if (agreementHashes.length === 0) {
      throw new Error("Cannot build Merkle tree from empty list");
    }
    this.leaves = agreementHashes.map(hashAgreementLeaf);
    this.layers = [this.leaves];
    this.buildTree();
  }

  private buildTree(): void {
    let current = this.layers[0];
    while (current.length > 1) {
      const nextLayer: Hex[] = [];
      for (let i = 0; i < current.length; i += 2) {
        if (i + 1 < current.length) {
          nextLayer.push(hashPair(current[i], current[i + 1]));
        } else {
          // Odd node promoted to next layer
          nextLayer.push(current[i]);
        }
      }
      this.layers.push(nextLayer);
      current = nextLayer;
    }
  }

  public getRoot(): Hex {
    const topLayer = this.layers[this.layers.length - 1];
    return topLayer[0];
  }

  public getProof(index: number): Hex[] {
    if (index < 0 || index >= this.leaves.length) {
      throw new Error(`Leaf index ${index} out of bounds`);
    }

    const proof: Hex[] = [];
    let currentIndex = index;

    for (
      let layerIndex = 0;
      layerIndex < this.layers.length - 1;
      layerIndex++
    ) {
      const layer = this.layers[layerIndex];
      const isRightNode = currentIndex % 2 === 1;
      const siblingIndex = isRightNode ? currentIndex - 1 : currentIndex + 1;

      if (siblingIndex < layer.length) {
        proof.push(layer[siblingIndex]);
      }

      currentIndex = Math.floor(currentIndex / 2);
    }

    return proof;
  }

  public static verify(leaf: Hex, proof: Hex[], root: Hex): boolean {
    let current = leaf;
    for (const sibling of proof) {
      current = hashPair(current, sibling);
    }
    return current.toLowerCase() === root.toLowerCase();
  }
}
