import { bindings, defineConfig, triggers } from "cf/config";

/**
 * Secret-like files were detected but not read or migrated: .env, .env.example. Only `secrets.required` entries are migrated.
 * @see https://developers.cloudflare.com/workers/configuration/secrets/
 */

export default defineConfig({
	worker: {
		name: "civiltrust-service",
		compatibilityDate: "2026-09-01",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "src/entry.cloudflare.ts",
		triggers: [
			triggers.scheduled({
				schedule: "59 23 * * *",
			}),
		],
		env: {
			NODE_ROLE: bindings.text("primary"),
			CHAIN_ID: bindings.text("421614"),
			ARBITRUM_RPC_URL: bindings.text("https://sepolia-rollup.arbitrum.io/rpc"),
			REGISTRY_CONTRACT_ADDRESS: bindings.text("0x0000000000000000000000000000000000000000"),
			SIGNER_PRIVATE_KEY: bindings.secret(),
			INTERNAL_CLUSTER_SECRET: bindings.secret(),
			DB: bindings.d1({
				name: "civiltrust-d1",
				id: "372b0a85-fc54-4f37-8087-a7a4f2743c83",
			}),
		},
	},
});
