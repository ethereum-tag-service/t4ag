import { CHAIN } from "@/lib/config";
import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-border/60">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid gap-10 md:grid-cols-3 md:gap-12">
          <div className="max-w-md space-y-3 md:col-span-2">
            <div className="font-display text-xl font-semibold">t4.ag</div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              TAG coins for hashtags, built on ETS. One coin per hashtag. The minter earns a share of trading fees.
            </p>
          </div>

          <nav className="space-y-2 text-sm">
            <Link href="/what" className="block text-muted-foreground transition-colors hover:text-foreground">
              FAQ
            </Link>
            <a
              href="https://ets.xyz"
              target="_blank"
              rel="noopener noreferrer"
              className="block text-muted-foreground transition-colors hover:text-foreground"
            >
              ETS.xyz &rarr;
            </a>
            <a
              href="https://clanker.world"
              target="_blank"
              rel="noopener noreferrer"
              className="block text-muted-foreground transition-colors hover:text-foreground"
            >
              Clanker &rarr;
            </a>
          </nav>
        </div>

        <div className="mt-10 flex flex-col-reverse gap-3 border-t border-border/40 pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>Powered by ETS</span>
          <span>
            Live on <span className="text-foreground/80">{CHAIN.name}</span> (testnet)
          </span>
        </div>
      </div>
    </footer>
  );
}
