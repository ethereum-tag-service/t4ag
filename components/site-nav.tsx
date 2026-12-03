import { ConnectWalletButton } from "@/components/connect-wallet-button";
import { TestnetNotice } from "@/components/testnet-notice";
import { Badge } from "@/components/ui/badge";
import { CHAIN } from "@/lib/config";
import Link from "next/link";

export function SiteNav() {
  return (
    <header>
      <TestnetNotice />
      <nav className="flex items-center justify-between gap-3 px-6 py-4">
        <Link href="/" className="font-display text-2xl font-semibold leading-none">
          t4.ag
        </Link>
        <div className="flex items-center gap-2 sm:gap-3">
          <Badge
            variant="outline"
            className="shrink-0 border-muted-foreground/25 px-2 py-0.5 text-[11px] font-normal text-muted-foreground"
          >
            {CHAIN.name}
          </Badge>
          <ConnectWalletButton />
        </div>
      </nav>
    </header>
  );
}
