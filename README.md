<!-- last-reviewed: 2026-12-03 -->
# t4.ag — TAG Coin Minter

Mint a TAG coin for any hashtag on ETS (Base Sepolia, deployment baseSepolia-v2).

t4.ag is an app built on ETS. It is not part of the ETS protocol. Protocol, contracts and the data endpoint live in the ETS repo (`ethereum-tag-service/ets`).

## Quick Start

```bash
fnm use 24
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Prerequisites

- Node.js 24 (`.nvmrc`; Vercel builds on 24.x), pnpm 10 via corepack (`packageManager` in `package.json`)
- Wallet with Base Sepolia ETH (for minting)
- Subgraph data comes from the public data endpoint (`https://sepolia.data.ets.xyz/graphql`) by default

## Scripts

| Script | Runs |
|--------|------|
| `pnpm dev` | Next dev server |
| `pnpm build` | Next production build |
| `pnpm lint` | `biome check .` |
| `pnpm test` | Vitest unit tests |
| `pnpm typecheck` | `tsc --noEmit` (`pnpm build` runs the same check) |

CI (`.github/workflows/ci.yml`) runs a frozen install, `lint`, `test` and `build` on pull requests and pushes to `main`.

## Environment Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `NEXT_PUBLIC_SUBGRAPH_URL` | `https://sepolia.data.ets.xyz/graphql` | Tag data queries (GraphQL GET) |
| `NEXT_PUBLIC_RPC_URL` | Chain default | JSON-RPC transport |
| `NEXT_PUBLIC_EXPLORER_URL` | sepolia.basescan.org | Block explorer links |
| `NEXT_PUBLIC_ETS_CHANNEL_NAME` | `t4.ag` | Channel for mints |

## Architecture

- **Next.js 16** with App Router
- **wagmi + viem** for wallet and contract interaction
- **Subgraph** for tag/coin data (no backend API)
- **shadcn/ui** component library

## Vendored ETS code

This repo was split out of the ETS monorepo (`apps/t4ag`) at ETS commit `286be695f2866fb59feb3b0e9156c0a1f0b5e1f4`. `lib/vendor/` holds copies of the ETS code t4.ag imports, re-vendored for ETS v2 from commit `5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b`. Each file names its source path, commit and changes in a header comment.

| Directory | ETS source |
|-----------|-----------|
| `lib/vendor/contracts/` | `packages/contracts/src/deployments.public.ts` (Base Sepolia v2 addresses, plus `getContractAddresses`) and `abis.ts` with the JSON ABIs in `abi-data/` (ETSAccessControls, ETSToken, ETSChannel, ETS, ClankerV5Launcher, IClankerV5Factory) |
| `lib/vendor/contracts/tagCoinMint.ts`, `tag-coin-mint/` | `packages/contracts/src/tagCoinMint.ts` and `tag-coin-mint/` (`prepareTagCoinMint`: reads the launcher and venue terms, mines the coin seed, encodes and simulates the mint) |
