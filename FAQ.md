<!-- last-reviewed: 2026-11-25 -->
<!-- last-edited: 2026-11-25 -->
<!-- editor: owner decision 2026-11-25: "Mint" is the only user verb; register/launch retired from t4.ag copy; "minter" stays as the role noun -->
<!-- editor: ed:positioning pass 2 — verb/state swap to "launch"/"launched" (superseded by the 2026-11-25 decision) -->
<!-- editor: ed:positioning pass 1 — present-truth / Base Sepolia tightening -->

# t4.ag — FAQ

Canonical copy for the `/what` FAQ page. Kept in sync with `app/what/page.tsx`.

---

## What is t4.ag?

t4.ag mints TAG coins for hashtags. It is built on ETS.

Search a tag. See whether a coin exists for it. Mint one when it doesn't.

---

## What is a TAG coin?

A TAG coin is a tokenized hashtag — a tradeable ERC-20 currency tied to a single hashtag in the ETS ecosystem.

One hashtag, one coin.

The ticker is always **TAG**. The name is the hashtag itself — a TAG coin for #bitcoin is named #bitcoin. The ETS registry enforces the one-per-tag rule onchain.

Today, TAG coins are deployed on **Base Sepolia** via Clanker, which opens an instant Uniswap V4 market for each one.

---

## Why would I mint one?

Every swap on your coin's pool pays you a share of the trading fee, for the life of the pool. You are also the coin's minter of record, permanently and onchain.

---

## What do I get when I mint?

Four things:

- **Instant liquidity.** The TAG coin is deployed via [Clanker](https://clanker.world) into a live Uniswap V4 pool the moment your mint confirms — tradable on Base Sepolia immediately.
- **Trading fees.** A share of every swap on the coin's Clanker pool, for as long as it trades.
- **Initial buy.** Optional. Purchase any amount of the tag's token supply inside the mint transaction itself.
- **Onchain attribution.** A permanent, indexable record that you are the minter of this hashtag.

---

## Why hold a TAG coin?

TAG coins are designed to be productive.

Two utilities are on the roadmap. First, stake your TAG coins to earn a share of tagging fees. Second, provide liquidity for the coin and stake that LP position for additional rewards.

Neither is live yet.

---

## How do trading fees work?

Every swap on a TAG coin's Clanker pool pays a fee. Clanker's hook routes a share of those fees to the creator and minter as rewards.

Fee rates and the creator/minter split are set per pool at mint and fixed for the life of the pool. A minted tag's page shows the split for every 1 ETH swapped.

---

## What's the difference between the creator and the minter?

Every hashtag in ETS gets a unique onchain ID on first use. Every later use — trading, tagging, anything in the ecosystem — resolves to that same ID. The wallet address that uses it first is the **creator**.

Anyone can mint a TAG coin for a tag through a channel such as t4.ag. The wallet address that mints the coin is the **minter** — which may or may not be the same as the creator. On t4.ag, minting a tag nobody has used yet creates the tag and its coin in one transaction.

Minting creates a permanent onchain link between the tag ID and the coin's token address.

---

## Can I sell my TAG coin?

Yes. Every TAG coin is minted on Base Sepolia with an open Uniswap V4 market via Clanker. From the moment the mint confirms, the coin is tradable by anyone.

Selling your tokens doesn't change your minter status. You keep earning your share of trading fees.

---

## What chain is this on? Is it live on mainnet?

t4.ag runs on **Base Sepolia** (testnet) as an MVP / POC. TAG coins are Base-native tokens — deployed via Clanker in that environment.

Base mainnet is on the roadmap but not yet live. Don't treat testnet TAG coins as mainnet assets.

---

## So this is like a domain name?

Sort of — but with a twist. Like DNS or ENS, t4.ag lets you look up a unique string and record attribution. But tags are different from names. Domain names point to a single owner or destination. Tags are re-used across many contexts, by many parties. So the ETS ecosystem treats hashtags *not as digital real estate, but as currencies*: assets that many can own, use, and participate in.

---

## What is ETS?

ETS is the protocol underneath t4.ag.

It provides the shared onchain system for tags, tagging records, and attribution. t4.ag is one product built on top of that system.

[Learn more at ETS.xyz →](https://ets.xyz)
