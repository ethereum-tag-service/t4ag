"use client";

import { Button } from "@/components/ui/button";
import { EXAMPLE_FEE_RATE, computeFeeExample, formatExampleEth, useRewardSlots } from "@/hooks/use-reward-slots";
import { useTagDetail } from "@/hooks/use-tag-detail";
import { CHAIN, ETSCAN_URL, EXPLORER_URL } from "@/lib/config";
import {
  TAG_STATE_LABEL,
  formatLag,
  indexLagSeconds,
  isIndexLagging,
  mintCtaLabel,
  newTagSummary,
  noCoinSummary,
  shareTextForMinted,
  shareTextForNoCoin,
  tagState,
} from "@/lib/tag-copy";
import { isTagMinted } from "@/lib/types";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

function truncateAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {
        console.warn("[t4ag] Clipboard write failed (requires HTTPS)");
      });
  }, [value]);

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copy ${label}`}
      title={copied ? "Copied" : `Copy ${label}`}
      className="inline-flex items-center rounded-sm p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

function formatDate(unixSeconds: string): string {
  const ts = Number(unixSeconds);
  if (!ts || ts === 0) return "—";
  return new Date(ts * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatEthValue(value: string | undefined | null): string | null {
  if (!value) return null;
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num) || num === 0) return null;
  if (num < 0.0001) return "<0.0001";
  return Number.parseFloat(num.toFixed(6)).toString();
}

function LoadingSkeleton({ tagName }: { tagName: string }) {
  return (
    <div className="space-y-6">
      <p className="animate-pulse text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground/50">Loading</p>
      <h1 className="animate-pulse font-display text-6xl font-semibold leading-[1.02] tracking-tight text-muted-foreground/30 sm:text-7xl">
        #{tagName}
      </h1>
    </div>
  );
}

function ErrorState({ error, tagName, onRetry }: { error: string; tagName: string; onRetry: () => void }) {
  return (
    <div className="space-y-6">
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-destructive">Error</p>
      <h1 className="font-display text-6xl font-semibold leading-[1.02] tracking-tight sm:text-7xl">#{tagName}</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">We couldn&apos;t load this tag. {error}</p>
      <Button onClick={onRetry} variant="outline" size="sm" className="gap-2">
        <RefreshCw className="h-3.5 w-3.5" />
        Try again
      </Button>
    </div>
  );
}

function NotFoundState({ tagName }: { tagName: string }) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-warning">{TAG_STATE_LABEL.new}</p>
        <h1 className="font-display text-6xl font-semibold leading-[1.02] tracking-tight sm:text-7xl">#{tagName}</h1>
      </div>
      <p className="max-w-prose text-base leading-relaxed text-muted-foreground">{newTagSummary(tagName)}</p>
      <Button asChild>
        <Link href={`/tag/${tagName}/mint`}>{mintCtaLabel(`#${tagName}`)}</Link>
      </Button>
    </div>
  );
}

export function TagDetail({ tagName }: { tagName: string }) {
  const [retryCount, setRetryCount] = useState(0);
  const { tag, isLoading, error, indexedBlockTimestamp } = useTagDetail(tagName, { retryKey: retryCount });
  const { split: rewardSplit } = useRewardSlots();

  const shareUrls = useMemo(() => {
    if (!tag) return null;
    const url = typeof window !== "undefined" ? window.location.href : `https://t4.ag/tag/${tag.machineName}`;
    const minted = isTagMinted(tag);
    const text = minted ? shareTextForMinted(tag) : shareTextForNoCoin(tag);
    return {
      twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
      farcaster: `https://warpcast.com/~/compose?text=${encodeURIComponent(text)}&embeds[]=${encodeURIComponent(url)}`,
    };
  }, [tag]);

  if (isLoading && !tag) return <LoadingSkeleton tagName={tagName} />;
  if (error && !tag) return <ErrorState error={error} tagName={tagName} onRetry={() => setRetryCount((c) => c + 1)} />;
  if (!tag) return <NotFoundState tagName={tagName} />;

  const minted = isTagMinted(tag);
  // Only when the subgraph trails the chain by more than the threshold — not on tag
  // status, which made every no-coin tag show the notice forever.
  const lagSeconds = indexLagSeconds(indexedBlockTimestamp);
  const showLagBanner = isIndexLagging(lagSeconds);

  const creatorEarnings = formatEthValue(tag.creatorEarningsEth);
  const minterEarnings = formatEthValue(tag.minterEarningsEth);
  const channelEarnings = formatEthValue(tag.channelEarningsEth);
  const protocolEarnings = formatEthValue(tag.protocolEarningsEth);
  const totalFees = formatEthValue(tag.totalFeesEth);
  const hasEarnings = creatorEarnings || minterEarnings || channelEarnings || protocolEarnings || totalFees;
  const feeExample = rewardSplit ? computeFeeExample(rewardSplit) : null;

  return (
    <div className="space-y-10">
      {/* Hero — hashtag as the page's reason to exist */}
      <div className="space-y-4">
        <p className={`text-xs font-medium uppercase tracking-[0.14em] ${minted ? "text-success" : "text-warning"}`}>
          {TAG_STATE_LABEL[tagState(tag)]}
        </p>
        <h1 className="font-display text-6xl font-semibold leading-[1.02] tracking-tight sm:text-7xl">
          {tag.displayVersion}
        </h1>
        {minted && tag.coinAddress ? (
          <p className="inline-flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
            <span>
              Tag ID <span className="font-mono">{tag.id}</span> ·
            </span>
            <span>TAG coin (ERC-20) ·</span>
            <a
              href={`${EXPLORER_URL}/address/${tag.coinAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-mono text-primary hover:underline"
            >
              {truncateAddress(tag.coinAddress)}
              <ExternalLink className="h-3 w-3" />
            </a>
            <CopyButton value={tag.coinAddress} label="coin address" />
            <span>on {CHAIN.name}</span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Tag ID <span className="font-mono">{tag.id}</span>
          </p>
        )}
      </div>

      {showLagBanner && lagSeconds !== null && (
        <p className="text-xs italic text-muted-foreground">
          Syncing from chain. This data is {formatLag(lagSeconds)} behind.
        </p>
      )}

      {/* Primary action block — minted flow */}
      {minted && tag.coinAddress && shareUrls ? (
        <div className="space-y-4">
          <Button asChild size="lg" className="gap-2">
            <a href={`https://clanker.world/clanker/${tag.coinAddress}`} target="_blank" rel="noopener noreferrer">
              Trade on Clanker
              <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <a
              href={`${ETSCAN_URL}/tags/${tag.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
            >
              View on Tagscan
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={`${EXPLORER_URL}/address/${tag.coinAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
            >
              View on Basescan
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={shareUrls.twitter}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
            >
              Share on X
            </a>
            <a
              href={shareUrls.farcaster}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
            >
              Share on Farcaster
            </a>
          </div>
        </div>
      ) : (
        /* On ETS (in use, or created with no records), no coin yet */
        !minted && (
          <div className="space-y-4">
            <p className="max-w-prose text-base leading-relaxed text-muted-foreground">{noCoinSummary(tag)}</p>
            <Button asChild size="lg">
              <Link href={`/tag/${tag.machineName}/mint`}>{mintCtaLabel(tag.displayVersion)}</Link>
            </Button>
            {shareUrls && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
                <a
                  href={`${ETSCAN_URL}/tags/${tag.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
                >
                  View on Tagscan
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={shareUrls.twitter}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
                >
                  Share on X
                </a>
                <a
                  href={shareUrls.farcaster}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
                >
                  Share on Farcaster
                </a>
              </div>
            )}
          </div>
        )
      )}

      {/* Editorial provenance — prose, not key-value rows */}
      <div className="space-y-4">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Provenance</p>
        <p className="text-base leading-relaxed text-muted-foreground">
          {(() => {
            const mintChannelName = tag.mintChannel?.name ?? tag.channel.name;
            return (
              <>
                {minted && tag.minter ? (
                  <>
                    Minted by{" "}
                    <a
                      href={`${EXPLORER_URL}/address/${tag.minter}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-sm text-primary hover:underline"
                    >
                      {truncateAddress(tag.minter)}
                    </a>{" "}
                    via the <span className="text-foreground">{mintChannelName}</span> channel on{" "}
                    <span className="text-foreground">{formatDate(tag.mintedAt)}</span>.{" "}
                  </>
                ) : null}
                First used by{" "}
                <a
                  href={`${EXPLORER_URL}/address/${tag.creator}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-sm text-primary hover:underline"
                >
                  {truncateAddress(tag.creator)}
                </a>{" "}
                via the <span className="text-foreground">{tag.channel.name}</span> channel on{" "}
                <span className="text-foreground">{formatDate(tag.timestamp)}</span>.{" "}
              </>
            );
          })()}
          {minted && tag.mintTxHash && (
            <>
              Mint tx{" "}
              <a
                href={`${EXPLORER_URL}/tx/${tag.mintTxHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-mono text-sm text-primary hover:underline"
              >
                {truncateAddress(tag.mintTxHash)}
                <ExternalLink className="h-3 w-3" />
              </a>
              .
            </>
          )}
        </p>
      </div>

      {/* Usage — minted tags only; the in-use body above already states the count */}
      {minted && (
        <div className="space-y-4">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Usage</p>
          <p className="text-base leading-relaxed text-muted-foreground">
            Used in <span className="font-semibold text-foreground">{tag.tagAppliedInTaggingRecord}</span>{" "}
            <a
              href={`${ETSCAN_URL}/tags/${tag.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-primary hover:underline"
            >
              tagging record{tag.tagAppliedInTaggingRecord === "1" ? "" : "s"}
              <ExternalLink className="h-3 w-3" />
            </a>
            {tag.tagRemovedFromTaggingRecord !== "0" && (
              <>
                {" "}
                and removed <span className="font-semibold text-foreground">{tag.tagRemovedFromTaggingRecord}</span>{" "}
                time{tag.tagRemovedFromTaggingRecord === "1" ? "" : "s"}
              </>
            )}
            .
          </p>
        </div>
      )}

      {/* Fees — mechanism + per-1-ETH distribution + actuals.
       *
       * rewardSplit reflects the CURRENT admin config on ETSToken. Pools minted before
       * a setRewardSlots() change keep their original BPS baked into their Clanker locker;
       * surfacing that would require a subgraph schema extension.
       */}
      {minted && feeExample && (
        <div className="space-y-4">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Fees</p>
          <div className="space-y-3 text-base leading-relaxed text-muted-foreground">
            <p>Every swap on the pool pays a trading fee — around 1%.</p>
            <p>
              For every <span className="font-mono text-foreground">1 ETH</span> swapped: creator earns{" "}
              <span className="font-mono font-semibold text-foreground">
                {formatExampleEth(feeExample.creator)} ETH
              </span>{" "}
              · minter{" "}
              <span className="font-mono font-semibold text-foreground">{formatExampleEth(feeExample.minter)} ETH</span>{" "}
              · channel{" "}
              <span className="font-mono font-semibold text-foreground">
                {formatExampleEth(feeExample.channel)} ETH
              </span>{" "}
              · protocol{" "}
              <span className="font-mono font-semibold text-foreground">
                {formatExampleEth(feeExample.protocol)} ETH
              </span>
              .
            </p>
            {hasEarnings ? (
              <p>
                Paid so far:{" "}
                {totalFees && (
                  <>
                    <span className="font-mono font-semibold text-foreground">{totalFees} ETH</span> total
                    {(creatorEarnings || minterEarnings || channelEarnings || protocolEarnings) && " — "}
                  </>
                )}
                {creatorEarnings && (
                  <>
                    creator <span className="font-mono font-semibold text-foreground">{creatorEarnings} ETH</span>
                  </>
                )}
                {creatorEarnings && (minterEarnings || channelEarnings || protocolEarnings) && " · "}
                {minterEarnings && (
                  <>
                    minter <span className="font-mono font-semibold text-foreground">{minterEarnings} ETH</span>
                  </>
                )}
                {minterEarnings && (channelEarnings || protocolEarnings) && " · "}
                {channelEarnings && (
                  <>
                    channel <span className="font-mono font-semibold text-foreground">{channelEarnings} ETH</span>
                  </>
                )}
                {channelEarnings && protocolEarnings && " · "}
                {protocolEarnings && (
                  <>
                    protocol <span className="font-mono font-semibold text-foreground">{protocolEarnings} ETH</span>
                  </>
                )}
                .
              </p>
            ) : (
              <p className="italic">No trading fees paid.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
