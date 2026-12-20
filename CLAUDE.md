<!-- last-reviewed: 2026-04-19 -->
# t4.ag Context for Claude

## Overview

Public-facing Next.js app (App Router) for minting hashtag coins on Base Sepolia via ETS + Clanker. Lives at https://sepolia.t4.ag (Base Sepolia; `t4.ag` redirects there until mainnet). Wraps the ETSToken mint flow, the Clanker LP locker trade experience, and a subgraph-powered discovery UI.

This repo was split out of the ETS monorepo (`apps/t4ag`) at ETS commit `286be695f2866fb59feb3b0e9156c0a1f0b5e1f4`. ETS code it needs is vendored under `lib/vendor/` (see README). Rules for agents: [AGENTS.md](./AGENTS.md).

**Audience**: crypto-native "degens" familiar with Uniswap/Clanker, not general public. Copy and affordances assume that.

## Key Files

- `app/page.tsx` — homepage (hero, search typeahead, home lists)
- `components/recent-mints.tsx` — `HomeTagLists`: "In use, no coin yet" (REGISTERED tags, most recently used first, via `fetchInUseTags`) and "Recently minted" (newest mint first, with minter)
- `app/tag/[name]/page.tsx` — tag detail (three-state: New / In use / Minted)
- `app/tag/[name]/mint/page.tsx` — mint flow
- `app/what/page.tsx` — FAQ
- `lib/config.ts` — runtime config (chain, subgraph URL, channel name)
- `lib/subgraph.ts` — minimal GraphQL client (GET, page-wide `Retry-After` backoff, `SubgraphError` with the approved failure messages) + fragments. `TAG_DETAIL_FIELDS` must name only fields of the deployed subgraph (v0.1.6); an unknown field fails the whole query.
- `lib/poll.ts` — `startPolling`: interval polling that pauses while the tab is hidden
- `lib/types.ts` — `TagSummary`, `TagDetail`, `TagStatus`, `isTagMinted` helper
- `lib/vendor/contracts/` — vendored from ETS (v2, commit `5b8fb91a`): ABIs, Base Sepolia v2 addresses, and `tagCoinMint.ts` + `tag-coin-mint/` (`prepareTagCoinMint`); do not edit, re-vendor
- `lib/mint-plan.ts` — the mint as plain logic (`runMint`: read the tag ID on chain, create the tag if needed, prepare, mint) and the failure messages; wallet and chain are injected, unit tested
- `hooks/use-tag-detail.ts` — tag fetcher with `retryKey` for explicit re-fetch
- `lib/tag-copy.ts` — data-dependent user copy: state labels, counts, CTA, share text, index-lag check (unit tested)
- `components/mint-tag-form.tsx` — mint form + wallet flow states
- `components/tag-detail.tsx` — three-state view, fees block, dynamic share text
- `components/search-typeahead.tsx` — arrow-key nav + `/` global shortcut
- `lib/site-metadata.ts` — `pageMetadata`: title, canonical URL, Open Graph / Twitter fields and image for one page; `SITE_URL`
- `lib/og-card.tsx` — link-preview artwork and the icon (`next/og`), served by `app/og/route.tsx`, `app/tag/[name]/og/route.tsx`, `app/icon.tsx`; fonts in `assets/fonts/`
- `lib/tag-name.ts` — `parseTagParam`: the tag name in a `/tag/[name]` URL, or null

## Lexicon (Policy 4)

Site-wide convention (owner decision 2026-11-25, reversing the earlier ban on "mint" as a verb):
- **Mint** — the ONLY user-facing verb. On t4.ag the user does one thing: make a coin for a hashtag. For a new hashtag that is two wallet transactions: `ETSChannel.getOrCreateTagIds(["#x"])` ("Step 1 of 2: Create #x on ETS."), then `ETSChannel.mintTagCoin(tagId, mint)` ("Step 2 of 2: Mint the coin."). For a tag that exists it is `mintTagCoin` alone. The mint is prepared by `prepareTagCoinMint` (seed search, terms, simulation; a few seconds), so the two cannot be one transaction. Buttons read "Mint #tag".
- **Minter** — the ROLE NOUN (the wallet that minted the coin; the minter of record. On ETS v2 the coin's creator share of the trade tax goes to the ETS platform; the minter gets none of it).
- **Register / registrar / launch / launchpad** — retired from t4.ag user copy. A tag comes into existence on ETS the first time anyone uses it, through any channel; that is ETS's vocabulary, not a t4.ag action. The mint step that does this reads "Create #x on ETS". There is no initial buy: the Base Sepolia venue has no launch-buy adapter.

House copy rule (AGENTS.md "state the fact and stop"): no coaching or qualifying copy ("Be the first", "just", "already", "and counting"). Empty states state the fact.

## State Lifecycle

A tag passes through three UI states (labels live in `lib/tag-copy.ts`):
1. **New** — nobody has used the hashtag on ETS (no subgraph match). "Nobody has used #x on ETS yet." CTA "Mint #x".
2. **In use** — tag exists on ETS (status `REGISTERED`) and has been applied in at least one tagging record, no coin. "No TAG coin yet." above the CTA "Mint #x"; the Usage section reads "Used in N tagging records.", with "tagging records" linked to Tagscan.
3. **Minted** — coin deployed (status `TOKENIZED`). Share affordances; the "Trade on Clanker" button is disabled with "Coming soon" beside it (owner decision 2026-12-20).

Edge case (owner decision 2026-11-25): a `REGISTERED` tag with **0** tagging records (e.g. a bare tag created via CLI) is **Created**, not "In use": "No TAG coin yet." above the CTA "Mint #x", and the Usage section reads "No tagging records yet." It never reads "Used in 0 tagging records".

Every tag on ETS, minted or not, has the same Usage section below Provenance (owner decision 2026-12-20).

The tag detail eyebrow and the search badge reflect this state. See `components/tag-detail.tsx`.

The "Syncing from chain" notice on tag detail is driven by real index lag (subgraph `_meta.block.timestamp` more than 60 s behind wall-clock, fetched in the same GraphQL document as the tag), never by tag status.

The home "In use, no coin yet" list filters `status: REGISTERED`. It sorts by the newest tagging record containing the tag. `TaggingRecord.timestamp` is creation-only, so a tag appended to an old record sorts by that old time.

## Fees

On ETS v2 a coin's creator share of the trade tax goes to the ETS platform in full (ClankerV5Launcher `creatorAllocationShare` is `FULL_SHARE`); creator, minter and channel get none of it. Clanker's own fee is not ETS's, so never write that all of the tax goes to ETS. The Fees block on tag detail reads "Each trade pays a tax. The coin's creator share goes to the ETS platform." and shows the subgraph's `coinTaxAccruedEth` (creator tax credited to the platform). It states no rate: none is read onchain.

## Gotchas

- **`.env.local` overrides** the `SUBGRAPH_URL` default in `lib/config.ts` (the public data endpoint, `https://sepolia.data.ets.xyz/graphql`). Check both when debugging a version mismatch. The subgraph version behind the default is the data endpoint's `SUBGRAPH_URL`, not a t4.ag setting.
- **Data endpoint rate limits** apply per visitor (10 queries per 60 s, 50 per 600 s) and a global budget is shared. Every new query or poll spends them: keep polling through `lib/poll.ts` (60 s, visible tabs only) and queries through `query()` in `lib/subgraph.ts` (GET, `Retry-After` backoff). See SPEC.md "Subgraph Queries".
- **Subgraph GraphQL schema skew**: there is no tolerance. A field the deployed subgraph lacks fails the whole document (v0.1.6 removed the per-role earnings fields and `poolId`, which took tag detail, search and the mint lookup down). Check fragment changes against the deployed version before shipping.
- **Link previews**: a page that sets `openGraph` replaces its parent's whole, image included, so every page goes through `pageMetadata`, which names the image. The cards query no subgraph (crawlers would spend the shared budget). Share text must not contain `t4.ag` or any bare domain: Farcaster embeds it as a second card.
- **Wallet hydration**: `mounted` gate in `mint-tag-form.tsx` keeps SSR/client in sync. Don't read wallet state in `useMemo` without it or you'll hit hydration mismatches.
- **ETSChannel vs t4.ag vs t4ag**: three distinct channels exist onchain. The t4.ag UI mints into `NEXT_PUBLIC_ETS_CHANNEL_NAME` (defaults to `t4.ag`). Do not confuse with `t4ag` (no dot) or `ETSChannel` (protocol default).

## Related Documentation

- [AGENTS.md](./AGENTS.md)
- [t4ag SPEC.md](./SPEC.md)
- [FAQ](./FAQ.md) — source copy for `/what` page
- ETS Distribution plugin (`ets-distribution`, separate repo) — channel positioning + messaging rules
