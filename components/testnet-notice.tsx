import { IS_TESTNET, TESTNET_NOTICE } from "@/lib/config";

export function TestEthLink() {
  return (
    <a
      href="https://ets.xyz/faucet"
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-foreground underline underline-offset-2"
    >
      Get Base Sepolia ETH
    </a>
  );
}

/**
 * The site-wide testnet notice (owner, 2026-12-02): a quiet band
 * above the nav on every page. Rendered only when the configured chain is a
 * testnet, so a mainnet build shows nothing.
 */
export function TestnetNotice({ testnet = IS_TESTNET }: { testnet?: boolean }) {
  if (!testnet) return null;
  const [lead, rest] = TESTNET_NOTICE;
  return (
    <p className="border-b border-border/60 bg-secondary px-6 py-2 text-center text-xs text-muted-foreground">
      <strong className="font-medium text-foreground">{lead}</strong> {rest} <TestEthLink />
    </p>
  );
}
