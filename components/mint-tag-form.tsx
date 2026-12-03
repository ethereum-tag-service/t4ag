"use client";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { useResolvedChannel } from "@/hooks/use-resolved-channel";
import { pendingTagLookup, useTagDetail } from "@/hooks/use-tag-detail";
import { CHAIN, CHAIN_ID, EXPLORER_URL } from "@/lib/config";
import { getErrorMessage } from "@/lib/errors";
import { TAG_STATE_LABEL, mintCtaLabel, shareTextForMintSuccess } from "@/lib/tag-copy";
import { isTagMinted } from "@/lib/types";
import { ETSChannelABI } from "@/lib/vendor/contracts/abis";
import { AlertCircle, CheckCircle, ChevronDown, Coins, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatEther, zeroAddress } from "viem";
import { useAccount, useBalance, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";

const TAG_PER_ETH = 10_100_000_000n; // ~9.87e-11 ETH per TAG (PRD reference)
const RECONCILE_INTERVAL = 10_000; // poll subgraph every 10s after tx success (data endpoint rate limits)
const RECONCILE_MAX_ATTEMPTS = 6; // give up after ~60s
const PRESET_TAG_AMOUNTS = [0, 250_000, 1_000_000, 5_000_000];
const MAX_TAG_AMOUNT = 1_000_000_000;

type MintState = "confirm" | "minting" | "success" | "reconciling" | "error";

interface MintTagFormProps {
  tagName: string;
}

function formatTagCount(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function parseTagInput(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits === "") return 0;
  return Math.min(Number.parseInt(digits, 10), MAX_TAG_AMOUNT);
}

function formatEthAmount(valueWei: bigint): string {
  if (valueWei === 0n) return "0";
  const raw = formatEther(valueWei);
  const [whole, fractional = ""] = raw.split(".");
  const trimmed = fractional.slice(0, 6).replace(/0+$/, "");
  return trimmed.length > 0 ? `${whole}.${trimmed}` : whole;
}

function truncateAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function MintTagForm({ tagName }: MintTagFormProps) {
  const [state, setState] = useState<MintState>("confirm");
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null);
  const [targetTagAmount, setTargetTagAmount] = useState(0);
  const [initialBuyOpen, setInitialBuyOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [inputRaw, setInputRaw] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const { address, isConnected, chainId } = useAccount();
  const { data: balance } = useBalance({ address, query: { enabled: !!address } });
  const publicClient = usePublicClient();
  const { writeContractAsync, isPending } = useWriteContract();
  const { switchChain, isPending: isSwitchingChain } = useSwitchChain();

  const tagLookup = useTagDetail(tagName, { refreshInterval: 0, retryUntilLoaded: true });
  const existingTag = tagLookup.tag;
  // Until the lookup succeeds the tag may already have a coin; a mint then reverts onchain.
  const lookup = pendingTagLookup(tagLookup);
  const alreadyMinted = existingTag ? isTagMinted(existingTag) : false;
  const existsButUnminted = existingTag && !alreadyMinted;

  const isCorrectChain = !chainId || chainId === CHAIN_ID;
  const { resolvedChannel, isConfigMissing } = useResolvedChannel();

  // Share URLs for the post-mint success state.
  const successShareUrls = useMemo(() => {
    const tagUrl =
      typeof window !== "undefined" ? `${window.location.origin}/tag/${tagName}` : `https://t4.ag/tag/${tagName}`;
    const text = shareTextForMintSuccess(tagName);
    return {
      twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(tagUrl)}`,
      farcaster: `https://warpcast.com/~/compose?text=${encodeURIComponent(text)}&embeds[]=${encodeURIComponent(tagUrl)}`,
    };
  }, [tagName]);

  const estimatedWei = useMemo(() => {
    if (targetTagAmount <= 0) return 0n;
    return (BigInt(targetTagAmount) * 1_000_000_000_000_000_000n) / TAG_PER_ETH;
  }, [targetTagAmount]);

  const estimatedEthLabel = formatEthAmount(estimatedWei);
  const balanceWei = balance?.value ?? 0n;
  const hasEnoughEth = targetTagAmount === 0 || balanceWei >= estimatedWei;

  const needsChainSwitch = mounted && isConnected && !isCorrectChain;
  const ctaLabel = needsChainSwitch
    ? isSwitchingChain
      ? "Switching…"
      : `Switch to ${CHAIN.name}`
    : targetTagAmount > 0
      ? `Mint #${tagName} + Buy`
      : mintCtaLabel(`#${tagName}`);

  const disabledReason = !mounted
    ? "Connect wallet to mint"
    : isConfigMissing
      ? "Deployment not configured"
      : !isConnected
        ? "Connect wallet to mint"
        : needsChainSwitch
          ? // Don't block the button — click handler will trigger the switch instead.
            null
          : lookup.pending
            ? lookup.reason
            : !resolvedChannel || resolvedChannel === zeroAddress
              ? "Channel unavailable"
              : alreadyMinted
                ? `#${tagName} has a coin`
                : targetTagAmount > 0 && !hasEnoughEth
                  ? "Insufficient ETH for initial buy"
                  : null;

  // Surface a hint when the wallet reports a chain ID that doesn't match our config —
  // typically a stale "Base Sepolia" entry in MetaMask with an outdated chain ID.
  const chainMismatchHint = needsChainSwitch && chainId ? `Wallet is on chain ${chainId}; expected ${CHAIN_ID}` : null;

  const isCtaDisabled =
    Boolean(disabledReason) ||
    // Minting waits for the tag lookup; switching chain does not (the CTA then switches, not mints).
    (lookup.pending && !needsChainSwitch) ||
    isPending ||
    isSwitchingChain ||
    state === "minting" ||
    state === "reconciling";

  // "Show the machine" — the exact function call this mint will send
  const functionCall = existsButUnminted
    ? `mintTagCoin(${existingTag?.id ?? ""})`
    : `createAndMintTagCoin("#${tagName}")`;

  const reconcile = useCallback(
    async (hash: `0x${string}`) => {
      setState("reconciling");
      const { fetchTagByName } = await import("@/lib/subgraph");
      for (let attempt = 0; attempt < RECONCILE_MAX_ATTEMPTS; attempt++) {
        await new Promise((r) => setTimeout(r, RECONCILE_INTERVAL));
        try {
          const tag = await fetchTagByName(tagName);
          if (tag && isTagMinted(tag)) {
            setState("success");
            return;
          }
        } catch (err) {
          // During a backoff an attempt fails at once without a request, so keep going:
          // later attempts reach the endpoint once Retry-After has passed.
          console.warn(`[t4ag] Reconciliation attempt ${attempt + 1}/${RECONCILE_MAX_ATTEMPTS} failed:`, err);
        }
      }
      console.warn("[t4ag] Reconciliation timed out, showing success anyway. TxHash:", hash);
      setState("success");
    },
    [tagName],
  );

  const handleMint = async () => {
    if (lookup.pending) return;
    if (!isConnected || !resolvedChannel || resolvedChannel === zeroAddress || !publicClient) {
      setError("Wallet not connected or channel unavailable. Please reconnect and try again.");
      setState("error");
      return;
    }
    if (alreadyMinted) {
      setError(`#${tagName} has a coin.`);
      setState("error");
      return;
    }
    if (targetTagAmount > 0 && !hasEnoughEth) {
      setError("Insufficient ETH balance for the estimated initial buy amount.");
      setState("error");
      return;
    }

    setState("minting");
    setError(null);

    try {
      const hash = existsButUnminted
        ? await writeContractAsync({
            address: resolvedChannel,
            abi: ETSChannelABI,
            functionName: "mintTagCoin",
            args: [BigInt(existingTag.id)],
            value: estimatedWei,
          })
        : await writeContractAsync({
            address: resolvedChannel,
            abi: ETSChannelABI,
            functionName: "createAndMintTagCoin",
            args: [`#${tagName}`],
            value: estimatedWei,
          });

      setTxHash(hash);

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status === "success") {
        reconcile(hash);
      } else {
        setError(
          "Transaction reverted. If the initial buy failed, no tokens were delivered and your ETH was not spent.",
        );
        setState("error");
      }
    } catch (err) {
      console.error("[MintTagForm] Transaction failed:", err);
      const detail = getErrorMessage(err);
      setError(
        detail ?? "Transaction failed. If the initial buy failed, no tokens were delivered and your ETH was not spent.",
      );
      setState("error");
    }
  };

  // Amount picker handlers
  const inputDisplayValue = inputFocused ? inputRaw : targetTagAmount === 0 ? "" : formatTagCount(targetTagAmount);

  return (
    <div className="space-y-6">
      {/* Already-minted guard */}
      {alreadyMinted && existingTag && state === "confirm" && (
        <div className="space-y-4 rounded-xl border border-success/30 bg-success/[0.04] p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-success">{TAG_STATE_LABEL.minted}</p>
              <p className="font-display text-3xl font-semibold leading-tight">
                #{tagName} <em className="font-normal italic text-muted-foreground">is a TAG coin.</em>
              </p>
            </div>
            <CheckCircle className="mt-1 h-5 w-5 shrink-0 text-success" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {existingTag.coinAddress && (
              <a
                href={`${EXPLORER_URL}/address/${existingTag.coinAddress}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                View coin on Basescan
              </a>
            )}
            <Link
              href={`/tag/${tagName}`}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              View tag detail &rarr;
            </Link>
          </div>
        </div>
      )}

      {/* In-flight */}
      {state === "minting" && (
        <div className="flex items-center gap-4 rounded-xl border border-border/60 bg-card p-5">
          <Spinner className="h-6 w-6 shrink-0 text-primary" />
          <div>
            <p className="text-sm font-medium">Minting #{tagName}…</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Confirm the transaction in your wallet.</p>
          </div>
        </div>
      )}

      {state === "reconciling" && (
        <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/[0.04] p-5">
          <div className="flex items-center gap-4">
            <Spinner className="h-6 w-6 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-medium">Transaction confirmed</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Indexing #{tagName}…</p>
            </div>
          </div>
          {txHash && (
            <a
              href={`${EXPLORER_URL}/tx/${txHash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
            >
              <ExternalLink className="h-3 w-3" />
              View transaction
            </a>
          )}
        </div>
      )}

      {/* Success — editorial celebration, peak moment */}
      {state === "success" && (
        <div className="space-y-4 rounded-xl border border-success/30 bg-success/[0.04] p-6 sm:p-8">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-success">{TAG_STATE_LABEL.minted}</p>
          <p className="font-display text-4xl font-semibold leading-[1.1] sm:text-5xl">
            #{tagName} <em className="font-normal italic text-muted-foreground">is now a TAG coin.</em>
          </p>
          {targetTagAmount > 0 && (
            <p className="text-sm text-muted-foreground">
              Your {formatTagCount(targetTagAmount)} TAG tokens are in your wallet.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Button asChild variant="outline" size="sm">
              <Link href={`/tag/${tagName}`}>View your tag</Link>
            </Button>
            <a
              href={successShareUrls.twitter}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-muted-foreground underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
            >
              Share on X
            </a>
            <a
              href={successShareUrls.farcaster}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-muted-foreground underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
            >
              Share on Farcaster
            </a>
            {txHash && (
              <a
                href={`${EXPLORER_URL}/tx/${txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground underline decoration-border/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
              >
                View transaction
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <Button asChild variant="ghost" size="sm">
              <Link href="/">Mint another</Link>
            </Button>
          </div>
        </div>
      )}

      {/* Error — reason leads, not generic "Transaction failed" */}
      {state === "error" && (
        <div className="space-y-4 rounded-xl border border-destructive/30 bg-destructive/[0.04] p-5">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-destructive">Transaction failed</p>
              <p className="mt-1.5 text-sm text-foreground">{error ?? "Something went wrong. Please try again."}</p>
            </div>
          </div>
          <Button
            onClick={() => {
              setError(null);
              setState("confirm");
            }}
            variant="outline"
            size="sm"
          >
            Try again
          </Button>
        </div>
      )}

      {/* Primary card — confirm state. #tagname lives inside as hero. */}
      {state === "confirm" && !alreadyMinted && (
        <div className="space-y-5 rounded-xl border border-border/60 bg-card p-6 sm:p-8">
          {/* Hero header */}
          <div className="space-y-3">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Mint</p>
            <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
              #{tagName}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {existsButUnminted
                ? "You'll become the permanent minter."
                : "You'll become the permanent creator and minter."}{" "}
              Every swap on the pool pays you fees for the life of the pool.
            </p>
          </div>

          {/* Initial buy — disclosure, collapsed by default */}
          <div>
            <button
              type="button"
              onClick={() => setInitialBuyOpen((v) => !v)}
              aria-expanded={initialBuyOpen}
              className="group flex items-center gap-2 text-sm font-medium text-foreground transition-colors hover:text-primary"
            >
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:text-primary ${
                  initialBuyOpen ? "" : "-rotate-90"
                }`}
              />
              {initialBuyOpen ? "Initial buy" : "Add an initial buy"}
              {!initialBuyOpen && <span className="text-xs font-normal text-muted-foreground">(optional)</span>}
            </button>

            {initialBuyOpen && (
              <div className="mt-5 space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Optionally buy some of the tag&apos;s tokens inside the mint transaction — before the market opens.
                  Powered by Clanker DevBuy.
                </p>

                {/* Preset amounts */}
                <div className="flex flex-wrap gap-2">
                  {PRESET_TAG_AMOUNTS.map((amount) => {
                    const selected = targetTagAmount === amount && !inputFocused && inputRaw === "";
                    return (
                      <Button
                        key={amount}
                        type="button"
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        onClick={() => {
                          setTargetTagAmount(amount);
                          setInputRaw("");
                        }}
                      >
                        {amount === 0 ? "None" : formatTagCount(amount)}
                      </Button>
                    );
                  })}
                </div>

                {/* Typeable amount */}
                <div className="space-y-1.5">
                  <label htmlFor="initial-buy-amount" className="text-xs text-muted-foreground">
                    Or enter a custom amount
                  </label>
                  <div className="relative">
                    <input
                      id="initial-buy-amount"
                      type="text"
                      inputMode="numeric"
                      value={inputDisplayValue}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9]/g, "");
                        setInputRaw(raw);
                        setTargetTagAmount(parseTagInput(raw));
                      }}
                      onFocus={() => {
                        setInputFocused(true);
                        setInputRaw(targetTagAmount === 0 ? "" : String(targetTagAmount));
                      }}
                      onBlur={() => {
                        setInputFocused(false);
                        setInputRaw("");
                      }}
                      placeholder="0"
                      className="w-full rounded-md border border-border bg-background px-3 py-2 pr-14 font-mono text-base transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/15"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-muted-foreground">
                      TAG
                    </span>
                  </div>
                </div>

                {/* Spend / Receive — the prominent money pair */}
                {targetTagAmount > 0 && (
                  <div className="space-y-2.5 rounded-md bg-muted/50 p-4">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                        Spend
                      </span>
                      <span className={`font-mono text-lg ${hasEnoughEth ? "text-foreground" : "text-destructive"}`}>
                        {estimatedEthLabel} ETH
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                        Est. receive
                      </span>
                      <span className="font-mono text-sm text-muted-foreground">
                        ~{formatTagCount(targetTagAmount)} TAG
                      </span>
                    </div>
                    <p className="border-t border-border/40 pt-2 text-[11px] text-muted-foreground">
                      Actual TAG received depends on pool price at block inclusion.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <Separator />

          {/* Wallet context */}
          {mounted && isConnected && (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Wallet balance</span>
                <span className={hasEnoughEth ? "font-mono text-foreground" : "font-mono text-destructive"}>
                  {formatEthAmount(balanceWei)} ETH
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Network fee</span>
                <span className="text-muted-foreground">Shown in wallet</span>
              </div>
            </div>
          )}

          {/* CTA */}
          <div className="space-y-2">
            <Button
              onClick={needsChainSwitch ? () => switchChain({ chainId: CHAIN_ID }) : handleMint}
              disabled={isCtaDisabled}
              className="w-full"
              size="lg"
            >
              {ctaLabel}
            </Button>
            {chainMismatchHint && (
              <p className="text-center text-xs text-muted-foreground">
                {chainMismatchHint}. If your wallet already lists {CHAIN.name}, delete any stale entry with a different
                chain ID and re-add with <span className="font-mono">{CHAIN_ID}</span>.
              </p>
            )}
            {disabledReason && <p className="text-center text-xs text-destructive">{disabledReason}</p>}
          </div>

          {/* Show the machine — subtle onchain provenance */}
          <div className="space-y-1.5 border-t border-border/50 pt-4 text-[11px] text-muted-foreground">
            <p className="font-medium uppercase tracking-[0.14em]">About to call</p>
            <p className="break-all font-mono leading-relaxed">
              <span className="text-foreground/80">{functionCall}</span>
              {resolvedChannel && resolvedChannel !== zeroAddress && (
                <>
                  {" "}
                  via{" "}
                  <a
                    href={`${EXPLORER_URL}/address/${resolvedChannel}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-primary hover:underline"
                  >
                    Channel {truncateAddress(resolvedChannel)}
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </>
              )}{" "}
              on {CHAIN.name}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
