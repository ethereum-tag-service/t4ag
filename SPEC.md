<!-- last-verified: 2026-12-03 -->
# t4.ag — Public Interface Specification

Next.js (App Router) frontend for minting TAG coins for hashtags on Base Sepolia.

## Stability

| Interface | Stability | Notes |
|-----------|-----------|-------|
| Routes (`/`, `/what`, `/tag/[name]`, `/tag/[name]/mint`) | **Stable** | Bookmarkable URLs; `/tag/[name]` accepts bare hashtag with or without `#`. |
| `NEXT_PUBLIC_SUBGRAPH_URL` env override | **Stable** | Overrides the data endpoint; the URL must accept GraphQL GET requests. |
| `lib/config.ts` exported constants | **Internal** | Not imported outside this app. |
| `lib/types.ts` (`TagSummary`, `TagDetail`, `TagStatus`, `isTagMinted`) | **Stable within app** | Single source of truth for tag shape in UI. Changes here require matching subgraph fragment updates in `lib/subgraph.ts`. |
| GraphQL fragments (`TAG_SUMMARY_FIELDS`, `TAG_DETAIL_FIELDS`) | **Coupled to subgraph schema** | Must match the ETS subgraph schema (`apps/data-api/schema.graphql` in the ETS repo). |

## Routes

| Path | Purpose |
|------|---------|
| `GET /` | Homepage — hero, search typeahead, "In use, no coin yet" and "Recently minted" lists |
| `GET /what` | FAQ |
| `GET /tag/[name]` | Tag detail (three states: New / In use / Minted) |
| `GET /tag/[name]/mint` | Mint form (`minter` wallet → t4.ag channel → ETSToken → ClankerV5Launcher) |
| `GET /og` | Link-preview image (1200×630 PNG) for the homepage and `/what` |
| `GET /tag/[name]/og` | Link-preview image for a tag page and its mint page: the hashtag, from the URL alone |
| `GET /icon` | Favicon |

No server actions. No API routes. All onchain reads via wagmi + viem; all indexed reads via the public data endpoint over HTTP.

## Onchain Dependencies

| Contract | Use | Source |
|----------|-----|--------|
| `ETSToken` | `getTagIdByString("#x")` (0: no tag); read by `prepareTagCoinMint` (launcher, nonce, tag, platform, pause) | `lib/vendor/contracts/` |
| `ETSAccessControls` | Channel address lookup | `lib/vendor/contracts/` |
| `ETSChannel` | `getOrCreateTagIds(["#x"])` (new tags, no value), then `mintTagCoin(tagId, mint)` with `mint` and `value` from `prepareTagCoinMint` (`lib/vendor/contracts/tagCoinMint.ts`, ttl 600 s, no buy) | `lib/vendor/contracts/` |
| `ClankerV5Launcher`, Clanker v5 factory | Read by `prepareTagCoinMint` (venue terms, coin address preview) | `lib/vendor/contracts/` |
| Clanker | Trade link (external redirect to clanker.world); disabled, shown as "Coming soon" | N/A — URL only |

## Subgraph Queries

Queries go from the browser to `NEXT_PUBLIC_SUBGRAPH_URL`, by default the public data endpoint `https://sepolia.data.ets.xyz/graphql` (`apps/data-endpoint/SPEC.md` in the ETS repo), as GraphQL GET requests (`?query=&variables=`, no custom headers). Its per-client rate limits apply per visitor; t4.ag fits them as follows:

- Home lists and tag detail poll every 60 s, only while the tab is visible (`lib/poll.ts`). On becoming visible a stale view reloads at once.
- Search sends one request per input pause (400 ms debounce): exact and prefix match in one document.
- After a mint, the mint form checks every 10 s, 6 times; attempts during a backoff send nothing. The tag ID the mint uses is read on chain (`ETSToken.getTagIdByString`), not from the subgraph.
- On a 429 or 503 the client sends nothing until `Retry-After` has passed (30 s if absent; at most 300 s for a 503 other than `budget_limited`); every query made meanwhile fails at once (`lib/subgraph.ts`).
- The mint form keeps its Mint button disabled until the tag lookup succeeds, showing the lookup's failure message (connecting a wallet and switching chain work as before), and retries the lookup once the backoff has passed, or, when the failure started none, after 10 s doubling to at most 300 s; never while the tab is hidden.
- The search badge shows the two limit messages below; any other failure shows `Search unavailable`.
- A failed home-list refresh keeps the rows already shown.

Failures surface as `SubgraphError` with these messages (owner-approved, verbatim; `{n}` rounded up from the time left):

| Cause | Message |
|---|---|
| 429 (per-client limit) | `Too many requests. Try again in {n} seconds.` (`1 second` when {n} is 1) |
| 503 `budget_limited` (global budget) | `The ETS data endpoint is at its request limit. Try again in {n} minutes.` (`1 minute` when {n} is 1) |
| Any other failure | `ETS data is unavailable.` |

Schema fields consumed:

- `Tag`: `id, machineName, displayVersion, coinAddress, status, timestamp, creatorUser, channel, originalInput, mintedAt, minter, mintChannel, mintTxHash, coinVenueRef, tagAppliedInTaggingRecord, tagRemovedFromTaggingRecord, coinTaxAccruedEth` (subgraph v0.1.6, Base Sepolia v2). A field the deployed subgraph lacks fails the whole query.
- `_meta`: `block.timestamp` (index-lag notice)
- `TaggingRecord`: `timestamp`, `tags(where: { status: REGISTERED })` filtered by `tags_: { status: REGISTERED }` — home "In use, no coin yet" list (most recently used first; the Tag entity has no last-used field)

Any ETS subgraph schema change affecting these fields requires coordinated update of `lib/subgraph.ts` fragments + `lib/types.ts`.

## Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `NEXT_PUBLIC_SUBGRAPH_URL` | `https://sepolia.data.ets.xyz/graphql` | GraphQL endpoint; must accept GET and need no key |
| `NEXT_PUBLIC_ETS_CHANNEL_NAME` | `t4.ag` | Channel name for mints (resolved onchain) |
| `NEXT_PUBLIC_EXPLORER_URL` | `https://sepolia.basescan.org` | Explorer base URL |
| `NEXT_PUBLIC_RPC_URL` | chain default | JSON-RPC override (Alchemy URL) |

## Client-Side UX Contracts

- **Keyboard**: `/` focuses search input from anywhere on the page (homepage)
- **Search**: bookmarkable via `?q=<query>` URL param
- **State eyebrow**: three distinct states on tag detail and in search — `New` (no tag on ETS) / `In use` (status `REGISTERED`, applied in ≥1 tagging record) / `Created` (status `REGISTERED`, 0 tagging records) / `Minted` (status `TOKENIZED`) — determined from subgraph `status` field and tag existence
- **Copy**: "Mint" is the only user-facing verb; "register"/"launch" are not used (see CLAUDE.md Lexicon)
- **Testnet notice** (owner, 2026-12-02): on a testnet deployment (`IS_TESTNET` in `lib/config.ts`, the chain's own `testnet` flag; Base Sepolia sets it) every page shows "Testnet. Data may be reset at any time and has no financial value." verbatim, as a band above the nav in `SiteNav` (`components/testnet-notice.tsx`), `Testnet.` in bold. A mainnet chain shows nothing
- **Index-lag notice**: shown on tag detail only when the subgraph's `_meta.block.timestamp` trails wall-clock by more than 60 s
- **Mint flow**: a tag with no onchain ID takes two wallet confirmations, shown as "Step 1 of 2: Create #x on ETS." and "Step 2 of 2: Mint the coin."; a tag that exists takes one. While the mint is prepared the card reads "Preparing the mint." with the count of coin addresses tried. A failure shows "Mint failed" and the cause (`lib/mint-plan.ts`); after a creation it adds "#x is on ETS. Try again mints its coin." No initial buy
- **Link previews**: every page states its own title, canonical URL, and Open Graph / Twitter fields with an explicit image (`lib/site-metadata.ts`). Tag pages are titled "#x on t4.ag", the mint page "Mint #x on t4.ag". The images are drawn by `next/og` from `lib/og-card.tsx` with no subgraph query, so a card shows the hashtag but not its state. Share text never names t4.ag: Farcaster turns a bare domain into a second card
- **Fees block** (minted tags): "Each trade pays a tax. The coin's creator share goes to the ETS platform." and the coin's `coinTaxAccruedEth` (creator tax only) ("{n} ETH credited to the ETS platform.", or "No trade tax paid."). No rate is shown: none is read onchain

## Changed By

Update this spec when modifying:
- `app/*/page.tsx` — route paths or new top-level routes
- `lib/types.ts` — public TypeScript types
- `lib/subgraph.ts` GraphQL fragments — coupled to the ETS subgraph schema
- `lib/config.ts` — environment variable surface
