# t4ag Launch Smoke Checklist

Manual verification steps for chain-coupled behavior that cannot run in CI.

## Pre-Deploy

- [ ] `pnpm test` passes (all unit tests green)
- [ ] `pnpm build` succeeds with no new warnings
- [ ] `NEXT_PUBLIC_SUBGRAPH_URL` env var is set correctly for the target environment

## Search & Read (no wallet needed)

- [ ] Home page loads, shows the "In use, no coin yet" list (or "No tags in use without a coin.")
- [ ] Home page shows the "Recently minted" list (or "No tags minted.")
- [ ] An "In use, no coin yet" row links to `/tag/{name}` and that page shows the "In use" eyebrow
- [ ] Type a known minted tag (e.g., `ethereum`) — shows "Minted" badge
- [ ] Type a tag in use without a coin (e.g., `erc20`) — shows "In use" badge
- [ ] Type an unknown tag name (e.g., `xyznotreal99`) — shows "New" badge
- [ ] Type a numeric tag ID (e.g., `1`) — resolves to the tag's machineName
- [ ] Type `a` (1 char) — shows "2+ characters"
- [ ] Type `hello!` (special chars) — shows "Use a–z, 0–9, _"
- [ ] Click a minted tag — navigates to `/tag/{name}` with live detail
- [ ] Click a New or In use tag — navigates to `/tag/{name}/mint`
- [ ] Tag detail page shows correct Basescan links (click and verify)

## Write Flow (wallet required, Base Sepolia ETH)

- [ ] Connect wallet (MetaMask or Coinbase) — address shown in nav
- [ ] Disconnect — button reverts to "Connect Wallet"
- [ ] Wrong chain — mint button shows "Switch to Base Sepolia"
- [ ] Mint a New tag — "Step 1 of 2: Create #x on ETS." asks for a wallet confirmation, then "Step 2 of 2: Mint the coin." prepares and asks for a second; success state
- [ ] Mint an In use or Created tag — one wallet confirmation; success state
- [ ] Tx success — shows "Minted" with Basescan tx link
- [ ] Tx failure (reject in wallet) — shows error, "Try again" works
- [ ] After mint, tag detail page shows minted status (may take 30-60s for indexer)

## Edge Cases

- [ ] Rapidly type and delete in search — no stale results or errors
- [ ] Slow subgraph (throttle network in DevTools) — loading spinner shows
- [ ] Subgraph down — "Search unavailable" message, no crash
- [ ] Page refresh mid-mint — no stuck state, form resets
