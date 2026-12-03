"use client";

import { Footer } from "@/components/footer";
import { Providers } from "@/components/providers";
import { HomeTagLists } from "@/components/recent-mints";
import { SearchTypeahead } from "@/components/search-typeahead";
import { SiteNav } from "@/components/site-nav";

function TagCoinMinterApp() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteNav />

      {/* Hero — centered search, intentional rhythm, ~60vh */}
      <section className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-16">
        <div className="w-full max-w-2xl space-y-10 text-center">
          <div className="space-y-5">
            <h1 className="font-display text-4xl font-semibold leading-[1.05] text-balance sm:text-5xl md:text-6xl">
              Mint a coin for any <em className="italic font-normal">hashtag</em>.
            </h1>
            <p className="text-base text-muted-foreground text-balance sm:text-lg">
              One TAG coin per hashtag. The minter earns a share of every swap.
            </p>
          </div>

          <SearchTypeahead />
        </div>
      </section>

      {/* Home lists — in use without a coin, then recently minted; left-aligned, show the machine */}
      <section className="border-t border-border/60">
        <div className="mx-auto w-full max-w-2xl px-6 py-16">
          <HomeTagLists />
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default function Home() {
  return (
    <Providers>
      <TagCoinMinterApp />
    </Providers>
  );
}
