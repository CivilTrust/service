import { z } from "zod";
import type { Hex } from "viem";

export const EnvSchema = z.object({
  ARBITRUM_RPC_URL: z.url().default("https://arb1.arbitrum.io/rpc"),
  REGISTRY_CONTRACT_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/, { error: "Invalid contract address" })
    .transform((val) => val as Hex),
  CHAIN_ID: z
    .string()
    .default("42161")
    .transform((val) => parseInt(val, 10)),
  SIGNER_PRIVATE_KEY: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/, { error: "Invalid private key" })
    .transform((val) => val as Hex),
  RECEIPT_SIGNER_PRIVATE_KEY: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/, { error: "Invalid receipt signer key" })
    .optional()
    .transform((val) => val as Hex | undefined),
  RECEIPT_PQC_SEED: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/, { error: "Invalid PQC seed (expected 32-byte hex)" })
    .transform((val) => val as Hex)
    .optional(),
  RELAYER_PRIVATE_KEY: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/, { error: "Invalid relayer key" })
    .optional()
    .transform((val) => val as Hex | undefined),
  NODE_ROLE: z.enum(["primary", "backup"]).default("primary"),
  INTERNAL_CLUSTER_SECRET: z
    .string()
    .default("default_cluster_secret_change_me"),
  BACKUP_NODE_URL: z.url().optional(),
  PRIMARY_NODE_URL: z.url().optional(),
  PORT: z
    .string()
    .default("3000")
    .transform((val) => parseInt(val, 10)),
  DATABASE_PATH: z.string().default("./data/civiltrust.sqlite"),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function parseConfig(rawEnv: Record<string, unknown>): AppConfig {
  return EnvSchema.parse(rawEnv);
}
