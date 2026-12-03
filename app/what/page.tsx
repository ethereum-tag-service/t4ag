import { Providers } from "@/components/providers";
import { SiteNav } from "@/components/site-nav";
import Link from "next/link";
import type { ReactNode } from "react";

type Faq = { q: string; a: ReactNode };

const faqs: Faq[] = [
  {
    q: "What is t4.ag?",
    a: (
      <>
        <p>t4.ag mints TAG coins for hashtags. It is built on ETS.</p>
        <p>Search a tag. See whether a coin exists for it. Mint one when it doesn&apos;t.</p>
      </>
    ),
  },
  {
    q: "What is a TAG coin?",
    a: (
      <>
        <p>
          A TAG coin is a tokenized hashtag — a tradeable ERC-20 currency tied to a single hashtag in the ETS ecosystem.
        </p>
        <p>One hashtag, one coin.</p>
        <p>
          The ticker is always <strong className="text-foreground">TAG</strong>. The name is the hashtag itself — a TAG
          coin for #bitcoin is named #bitcoin. The ETS registry enforces the one-per-tag rule onchain.
        </p>
        <p>
          Today, TAG coins are deployed on <strong className="text-foreground">Base Sepolia</strong> via Clanker, which
          opens an instant Uniswap V4 market for each one.
        </p>
      </>
    ),
  },
  {
    q: "Why would I mint one?",
    a: (
      <>
        <p>
          Every swap on your coin&apos;s pool pays you a share of the trading fee, for the life of the pool. You are
          also the coin&apos;s minter of record, permanently and onchain.
        </p>
      </>
    ),
  },
  {
    q: "What do I get when I mint?",
    a: (
      <>
        <p>Four things:</p>
        <ul className="ml-5 list-disc space-y-2">
          <li>
            <strong className="text-foreground">Instant liquidity.</strong> The TAG coin is deployed via{" "}
            <Link
              href="https://clanker.world"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              Clanker
            </Link>{" "}
            into a live Uniswap V4 pool the moment your mint confirms — tradable on Base Sepolia immediately.
          </li>
          <li>
            <strong className="text-foreground">Trading fees.</strong>
            {" A share of every swap on the coin's Clanker pool, for as long as it trades."}
          </li>
          <li>
            <strong className="text-foreground">Initial buy.</strong>
            {" Optional. Purchase any amount of the tag's token supply inside the mint transaction itself."}
          </li>
          <li>
            <strong className="text-foreground">Onchain attribution.</strong> A permanent, indexable record that you are
            the minter of this hashtag.
          </li>
        </ul>
      </>
    ),
  },
  {
    q: "Why hold a TAG coin?",
    a: (
      <>
        <p>TAG coins are designed to be productive.</p>
        <p>
          Two utilities are on the roadmap. First, stake your TAG coins to earn a share of tagging fees. Second, provide
          liquidity for the coin and stake that LP position for additional rewards.
        </p>
        <p>Neither is live yet.</p>
      </>
    ),
  },
  {
    q: "How do trading fees work?",
    a: (
      <>
        <p>
          Every swap on a TAG coin&apos;s Clanker pool pays a fee. Clanker&apos;s hook routes a share of those fees to
          the creator and minter as rewards.
        </p>
        <p>
          Fee rates and the creator/minter split are set per pool at mint and fixed for the life of the pool. A minted
          tag&apos;s page shows the split for every 1 ETH swapped.
        </p>
      </>
    ),
  },
  {
    q: "What's the difference between the creator and the minter?",
    a: (
      <>
        <p>
          Every hashtag in ETS gets a unique onchain ID on first use. Every later use — trading, tagging, anything in
          the ecosystem — resolves to that same ID. The wallet address that uses it first is the{" "}
          <strong className="text-foreground">creator</strong>.
        </p>
        <p>
          Anyone can mint a TAG coin for a tag through a channel such as t4.ag. The wallet address that mints the coin
          is the <strong className="text-foreground">minter</strong> — which may or may not be the same as the creator.
          On t4.ag, minting a tag nobody has used yet creates the tag and its coin in one transaction.
        </p>
        <p>Minting creates a permanent onchain link between the tag ID and the coin&apos;s token address.</p>
      </>
    ),
  },
  {
    q: "Can I sell my TAG coin?",
    a: (
      <>
        <p>
          Yes. Every TAG coin is minted on Base Sepolia with an open Uniswap V4 market via Clanker. From the moment the
          mint confirms, the coin is tradable by anyone.
        </p>
        <p>Selling your tokens doesn&apos;t change your minter status. You keep earning your share of trading fees.</p>
      </>
    ),
  },
  {
    q: "What chain is this on? Is it live on mainnet?",
    a: (
      <>
        <p>
          t4.ag runs on <strong className="text-foreground">Base Sepolia</strong> (testnet) as an MVP / POC. TAG coins
          are Base-native tokens — deployed via Clanker in that environment.
        </p>
        <p>Base mainnet is on the roadmap but not yet live. Don&apos;t treat testnet TAG coins as mainnet assets.</p>
      </>
    ),
  },
  {
    q: "So this is like a domain name?",
    a: (
      <>
        <p>
          Sort of — but with a twist. Like DNS or ENS, t4.ag lets you look up a unique string and record attribution.
          But tags are different from names. Domain names point to a single owner or destination. Tags are re-used
          across many contexts, by many parties. So the ETS ecosystem treats hashtags{" "}
          <em>not as digital real estate, but as currencies</em>: assets that many can own, use, and participate in.
        </p>
      </>
    ),
  },
  {
    q: "What is ETS?",
    a: (
      <>
        <p>ETS is the protocol underneath t4.ag.</p>
        <p>
          It provides the shared onchain system for tags, tagging records, and attribution. t4.ag is one product built
          on top of that system.
        </p>
        <p>
          <Link
            href="https://ets.xyz"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Learn more at ETS.xyz &rarr;
          </Link>
        </p>
      </>
    ),
  },
];

export default function WhatPage() {
  return (
    <Providers>
      <div className="flex min-h-screen flex-col">
        <SiteNav />

        <main className="flex flex-1 flex-col items-center px-6 pt-12 pb-24">
          <div className="w-full max-w-2xl space-y-10">
            <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">FAQ</h1>

            <div className="space-y-10">
              {faqs.map((item) => (
                <div key={item.q} className="space-y-2">
                  <h2 className="font-display text-xl font-semibold">{item.q}</h2>
                  <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">{item.a}</div>
                </div>
              ))}
            </div>

            <Link
              href="/"
              className="inline-block text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              &larr; Back to search
            </Link>
          </div>
        </main>
      </div>
    </Providers>
  );
}
