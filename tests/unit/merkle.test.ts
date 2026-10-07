import { describe, expect, it } from "bun:test";
import { keccak256, toHex, type Hex } from "viem";
import {
  MerkleTree,
  hashAgreementLeaf,
  hashPair,
} from "../../src/core/crypto/merkle.js";

describe("MerkleTree (OZ v5 Double-Hash Parity)", () => {
  it("should calculate single-leaf root correctly", () => {
    const raw = keccak256(toHex("agreement:001"));
    const expectedLeaf = hashAgreementLeaf(raw);

    const tree = new MerkleTree([raw]);
    expect(tree.getRoot()).toBe(expectedLeaf);

    const proof = tree.getProof(0);
    expect(proof).toEqual([]);
    expect(MerkleTree.verify(expectedLeaf, proof, tree.getRoot())).toBe(true);
  });

  it("should match Solidity 3-leaf tree test vector from CivilTrustRegistry.t.sol", () => {
    const r0 = keccak256(toHex("a0"));
    const r1 = keccak256(toHex("a1"));
    const r2 = keccak256(toHex("a2"));

    const l0 = hashAgreementLeaf(r0);
    const l1 = hashAgreementLeaf(r1);
    const l2 = hashAgreementLeaf(r2);

    const h01 = hashPair(l0, l1);
    const expectedRoot = hashPair(h01, l2);

    const tree = new MerkleTree([r0, r1, r2]);
    expect(tree.getRoot()).toBe(expectedRoot);

    // Proof for r1 (index 1) must be [l0, l2]
    const proof1 = tree.getProof(1);
    expect(proof1).toEqual([l0, l2]);
    expect(MerkleTree.verify(l1, proof1, expectedRoot)).toBe(true);

    // Proof for r0 (index 0)
    const proof0 = tree.getProof(0);
    expect(proof0).toEqual([l1, l2]);
    expect(MerkleTree.verify(l0, proof0, expectedRoot)).toBe(true);

    // Proof for r2 (index 2)
    const proof2 = tree.getProof(2);
    expect(proof2).toEqual([h01]);
    expect(MerkleTree.verify(l2, proof2, expectedRoot)).toBe(true);
  });

  it("should verify all leaves in a larger batch (30 leaves)", () => {
    const hashes: Hex[] = Array.from({ length: 30 }, (_, i) =>
      keccak256(toHex(`doc:${i}`)),
    );

    const tree = new MerkleTree(hashes);
    const root = tree.getRoot();

    for (let i = 0; i < hashes.length; i++) {
      const leaf = hashAgreementLeaf(hashes[i]);
      const proof = tree.getProof(i);
      expect(MerkleTree.verify(leaf, proof, root)).toBe(true);
    }

    // Tampered leaf should fail
    const foreignLeaf = hashAgreementLeaf(keccak256(toHex("foreign")));
    const proof0 = tree.getProof(0);
    expect(MerkleTree.verify(foreignLeaf, proof0, root)).toBe(false);
  });
});
