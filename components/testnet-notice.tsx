import { IS_TESTNET, TESTNET_NOTICE } from "@/lib/config";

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
      <strong className="font-medium text-foreground">{lead}</strong> {rest}
    </p>
  );
}
