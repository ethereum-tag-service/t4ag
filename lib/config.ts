import { baseSepolia } from "wagmi/chains";

/**
 * Runtime configuration for the t4ag Minter app.
 *
 * Base Sepolia is the only supported network for the launch build.
 * Environment variables are optional — sensible defaults are provided,
 * but the app logs actionable warnings when they are missing.
 */

export const CHAIN = baseSepolia;
export const CHAIN_ID = baseSepolia.id; // 84532
export const DEPLOYMENT_ENV = "baseSepolia" as const;

/** True on a test network: the chain's own `testnet` flag (Base Sepolia sets it; Base mainnet does not). */
export const IS_TESTNET = CHAIN.testnet === true;

/** The testnet notice, verbatim on every ETS surface (owner, 2026-12-02): its lead, then the rest. */
export const TESTNET_NOTICE = ["Testnet.", "Data may be reset at any time and has no financial value."] as const;

/** Channel name used for all mints. Resolved onchain via AccessControls. */
export const CHANNEL_NAME = process.env.NEXT_PUBLIC_ETS_CHANNEL_NAME ?? "t4.ag";

/** Block explorer base URL (no trailing slash). */
export const EXPLORER_URL = process.env.NEXT_PUBLIC_EXPLORER_URL ?? "https://sepolia.basescan.org";

/** Tagscan base URL (no trailing slash). Defaults to the Base Sepolia deployment. */
export const ETSCAN_URL = process.env.NEXT_PUBLIC_ETSCAN_URL ?? "https://sepolia.scan.ets.xyz";

/** JSON-RPC transport URL. When unset, wagmi uses the chain's public default. */
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? undefined;

/**
 * GraphQL endpoint for ETS subgraph data, queried from the browser with GET.
 * Defaults to the public data endpoint for Base Sepolia (ETS data endpoint),
 * which is keyless and rate limited per client; see SPEC.md "Subgraph Queries".
 */
export const SUBGRAPH_URL = process.env.NEXT_PUBLIC_SUBGRAPH_URL ?? "https://sepolia.data.ets.xyz/graphql";

/**
 * Log a boot-time config summary so misconfiguration is immediately visible
 * in the browser console and server logs.
 */
export function logConfigSummary(): void {
  const entries: [string, string | undefined][] = [
    ["Chain", `${CHAIN.name} (${CHAIN_ID})`],
    ["Deployment env", DEPLOYMENT_ENV],
    ["Channel", CHANNEL_NAME],
    ["Explorer", EXPLORER_URL],
    ["Tagscan", ETSCAN_URL],
    ["RPC", RPC_URL ?? "(chain default)"],
    ["Subgraph", SUBGRAPH_URL],
  ];

  console.info(`[t4ag] Config:\n${entries.map(([k, v]) => `  ${k}: ${v}`).join("\n")}`);
}
