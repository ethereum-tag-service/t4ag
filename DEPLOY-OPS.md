# t4ag Deploy & Ops Runbook

Deployment, environment, verification, and incident procedures for the t4ag Tag Coin Minter app.

## Environment Variables

All `NEXT_PUBLIC_*` — client-side visible, set in Vercel project settings.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NEXT_PUBLIC_SUBGRAPH_URL` | No | `https://sepolia.data.ets.xyz/graphql` | GraphQL endpoint for ETS subgraph data. Leave unset to use the public data endpoint. It must accept GraphQL GET requests (`?query=&variables=`) |
| `NEXT_PUBLIC_ETS_CHANNEL_NAME` | No | `t4.ag` | Channel name resolved onchain for mints |
| `NEXT_PUBLIC_EXPLORER_URL` | No | `https://sepolia.basescan.org` | Block explorer base URL |
| `NEXT_PUBLIC_ETSCAN_URL` | No | `https://sepolia.scan.ets.xyz` | Tagscan base URL for "View on Tagscan" links |
| `NEXT_PUBLIC_SITE_URL` | No | `https://sepolia.t4.ag` (a Vercel preview: its deployment URL) | Origin for absolute link-preview URLs (`og:image`, `og:url`, canonical) |
| `NEXT_PUBLIC_RPC_URL` | No | Chain default | JSON-RPC URL (wagmi uses public default) |

Copy `.env.example` to `.env.local` for local dev. Vercel environments pull from project settings.

## Vercel Project Setup

Production pages on `sepolia.t4.ag` and `t4.ag` share the ETS Ecosystem
GA4 web stream with ets.xyz (`G-Q5H2FK7PK9`). The root layout gates the
Google tag by Vercel environment and hostname. Preview and local builds
skip it. Report each host separately during the mainnet transition.
The tag is in the `<head>` of the served HTML; Search Console verifies
`sepolia.t4.ag` by finding it there.

1. **Project**: the Vercel project `ets-t4ag` is connected to the GitHub repo `ethereum-tag-service/t4ag`. Root Directory is empty (repo root), Node.js is 24.x, and production deploys from `main`.

2. **Set environment variables** in Vercel Dashboard or CLI (`NEXT_PUBLIC_SUBGRAPH_URL` only to override the data endpoint):
   ```bash
   vercel env add NEXT_PUBLIC_ETS_CHANNEL_NAME production preview development
   vercel env add NEXT_PUBLIC_EXPLORER_URL production preview development
   ```

3. **Framework settings** (auto-detected from `vercel.json`):
   - Framework: Next.js
   - Install: `pnpm install --frozen-lockfile`
   - Build: `pnpm build`

4. **Domains**: one hostname per network.
   - Base Sepolia (tracks `main`): `sepolia.t4.ag`. `t4.ag` and `www.t4.ag`
     307-redirect to it until mainnet launches.
   - Base mainnet (later, promoted SHA only, separate Vercel project): `t4.ag`.
   - DNS is at GoDaddy: `A @ 76.76.21.21`, `CNAME sepolia cname.vercel-dns.com`.
   - Never share a `*.vercel.app` URL for wallet use: MetaMask's dapp scanner
     flags every `*.vercel.app` host as a wallet drainer.

## Deploy Flow

### Preview Deploy
Every push to a PR branch triggers a preview deploy; production tracks `main`.
- URL pattern: `t4ag-<hash>.vercel.app` (MetaMask warns on connect here; use
  it for page review, not wallet testing)
- Uses preview environment variables

### Production Promote
```bash
# After preview is verified:
vercel promote <deployment-url> --yes
# Or via Vercel Dashboard: Deployments → Promote to Production
```

### Build Locally (verify before push)
```bash
pnpm build
# Type-checks and builds; a TypeScript error fails the build
```

## Pre-Deploy Verification

Run the full [LAUNCH-SMOKE-CHECKLIST.md](./LAUNCH-SMOKE-CHECKLIST.md) against the preview URL.

**Critical path** (must pass before production promote):
1. Home page loads with live data (not stale/empty)
2. Search resolves known tag as "Minted"
3. Connect wallet on Base Sepolia
4. Mint a New tag — tx confirms, success state shows
5. Basescan links work and point to correct network

## Channel Configuration

The app resolves the minter channel **onchain** via `ETSAccessControls.getChannelAddressFromName(CHANNEL_NAME)`.

- Default channel name: `t4.ag` (set in `lib/config.ts`)
- Override with `NEXT_PUBLIC_ETS_CHANNEL_NAME` env var
- If the channel doesn't exist onchain, the mint CTA shows "Channel unavailable"

**To deploy a new channel** (if needed):
```bash
# Via ETS CLI:
ets channel create --name "t4ag" --network baseSepolia
```

**Verify channel is live:**
- The mint page should NOT show "Channel unavailable"
- The contract call `getChannelAddressFromName("t4.ag")` should return a non-zero address

## Rollback Procedures

### Broken Subgraph
**Symptoms:** "ETS data is unavailable.", "Too many requests. Try again in N seconds." ("1 second" when N is 1), or "The ETS data endpoint is at its request limit. Try again in N minutes." ("1 minute" when N is 1) on the home lists, tag detail or the mint form (whose Mint button stays disabled until the tag lookup succeeds). The search badge shows the two limit messages too, and "Search unavailable" for any other failure.

**Steps:**
1. Check the data endpoint: `curl https://sepolia.data.ets.xyz/` (limits and status) and the smoke query in the data endpoint README (`apps/data-endpoint/README.md` in the ETS repo). Its error `code` says which case applies (`apps/data-endpoint/SPEC.md` in the ETS repo, Errors).
2. `rate_limited` (429) is per visitor. `budget_limited` (503) means the endpoint's shared budget (250 queries per 10 minutes) is spent. `upstream_refused` / `upstream_unavailable` (503) are the gateway; see the data endpoint README.
3. The subgraph deployment behind the endpoint is the endpoint's `SUBGRAPH_URL` (`DEPLOYMENT-GUIDE.md` in the ETS repo, Subgraph Schema Changes). t4.ag moves with it; no t4.ag deploy is needed.
4. Only to bypass the endpoint: set `NEXT_PUBLIC_SUBGRAPH_URL` to another GraphQL URL that accepts GET and needs no key, then redeploy (`NEXT_PUBLIC_*` values are baked in at build).

### Data Endpoint Limits
t4.ag queries the data endpoint from each visitor's browser, so its per-client limits (10 queries per 60 s, 50 per 600 s, per IPv4 address or IPv6 /56) apply per visitor, and the endpoint's global budget (250 per 600 s) is shared with every other consumer. The app fits them by:
- GET queries: identical queries (the home lists) are answered by the Vercel CDN for 5 s and spend no rate-limit units.
- Polling every 60 s (home lists, tag detail), and none while the tab is hidden.
- One request per search (exact and prefix match in one document), after a 400 ms pause in typing.
- After a mint, checking for the indexed coin every 10 s, 6 times.
- On a 429 or 503, sending no query until its `Retry-After` has passed (`lib/subgraph.ts`); for a 503 other than `budget_limited` at most 300 s.

The home lists send the same two GET URLs for every visitor, and the CDN keeps each answer for 5 s. However many home tabs are open, they cost at most about 12 upstream queries a minute per list per CDN region. The budget is spent by per-visitor queries: searches, tag detail and the mint form's lookups, which differ by tag and rarely hit the cache. The 250 queries per 10 minutes is shared with every consumer of the endpoint, not only t4.ag. When it is spent, every visitor sees the request-limit message until the window resets. Raising it is an endpoint decision (its budget or cache TTL), or t4.ag querying with its own gateway key server-side.

### Wrong Channel Config
**Symptoms:** "Channel unavailable" on mint page, or mints go to wrong channel.

**Steps:**
1. Verify `NEXT_PUBLIC_ETS_CHANNEL_NAME` matches an onchain channel
2. Check onchain: call `getChannelAddressFromName` on Basescan
3. If wrong channel was used for mints, the tags are still valid — they just have the wrong channel attribution
4. Fix the env var and redeploy

### Broken Mint Path
**Symptoms:** "Mint failed" on all mints. The message names the cause: a preparation that stopped (`prepareTagCoinMint` error code: paused, minting off, venue disabled, node behind, clock off, terms kept changing) or a reverted transaction.

**Steps:**
1. Check if the channel contract is paused (`paused()` on the channel) and ETSToken (`paused()`)
2. Check that ETSToken has an active launcher (`tagCoinLauncher()` non-zero) and the Clanker v5 factory has `launchCreationEnabled()`
3. Check if the user has sufficient ETH for gas (the mint carries the venue's `nativeLaunchFee`, 0 on Base Sepolia)
4. Try minting via CLI to isolate frontend vs contract issue:
   ```bash
   ets mint --tag "#test" --channel ETSChannel --network baseSepolia
   ```

### Full Rollback
If the deployment is broken beyond quick fix:
```bash
# List recent deployments
vercel ls t4ag

# Promote a known-good deployment
vercel promote <previous-deployment-url> --yes
```

## Post-Deploy Monitoring

- **Vercel Analytics:** Enabled via `@vercel/analytics` — check dashboard for traffic, errors
- **Console logs:** All subgraph errors log with `[t4ag]` prefix
- **Subgraph lag:** After a mint, the mint form checks every 10 s, 6 times (60 s); attempts during a backoff send nothing. If it times out, the success state still shows (tx confirmed) but the user may need to refresh later.

## Operator Sign-Off Points

Before going live, an operator should verify:

- [ ] Preview URL loads correctly
- [ ] Environment variables are set for production
- [ ] Channel resolves to non-zero address
- [ ] At least one test mint succeeds end-to-end
- [ ] Basescan links point to Base Sepolia (not mainnet)
- [ ] Analytics are tracking in Vercel Dashboard
- [ ] Smoke checklist is complete
