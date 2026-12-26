"use client";

import { TestEthLink } from "@/components/testnet-notice";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { useResolvedChannel } from "@/hooks/use-resolved-channel";
import { pendingTagLookup, useTagDetail } from "@/hooks/use-tag-detail";
import { CHAIN, CHAIN_ID, DEPLOYMENT_ENV, EXPLORER_URL, IS_TESTNET } from "@/lib/config";
import {
  MintFlowError,
  type MintProgress,
  buildMintDeps,
  functionCalls,
  isNotConfirmedYet,
  mintErrorMessage,
  runMint,
} from "@/lib/mint-plan";
import { TAG_STATE_LABEL, mintCtaLabel, shareTextForMintSuccess } from "@/lib/tag-copy";
import { isTagMinted } from "@/lib/types";
import { getContractAddresses } from "@/lib/vendor/contracts/deployments";
import { prepareTagCoinMint } from "@/lib/vendor/contracts/tagCoinMint";
import { AlertCircle, CheckCircle, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEther, zeroAddress } from "viem";
import { useAccount, useBalance, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";

const RECONCILE_INTERVAL = 10_000; // poll subgraph every 10s after tx success (data endpoint rate limits)
const RECONCILE_MAX_ATTEMPTS = 6; // give up after ~60s

type MintState = "confirm" | "running" | "success" | "reconciling" | "error";

type Hex = `0x${string}`;

interface MintTagFormProps {
  tagName: string;
}

function formatEthAmount(valueWei: bigint): string {
  if (valueWei === BigInt(0)) return "0";
  const raw = formatEther(valueWei);
  const [whole, fractional = ""] = raw.split(".");
  const trimmed = fractional.slice(0, 6).replace(/0+$/, "");
  return trimmed.length > 0 ? `${whole}.${trimmed}` : whole;
}

function truncateAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function TxLink({ hash, label }: { hash: Hex; label: string }) {
  return (
    <a
      href={`${EXPLORER_URL}/tx/${hash}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
    >
      <ExternalLink className="h-3 w-3" />
      {label}
    </a>
  );
}

/** Heading and detail line of the in-flight card. */
function progressCopy(progress: MintProgress, tagName: string, seedsTried: number): { title: string; detail: string } {
  const prefix = progress.stepCount > 1 ? `Step ${progress.stepNumber} of ${progress.stepCount}: ` : "";
  if (progress.step === "create") {
    return {
      title: `${prefix}Create #${tagName} on ETS.`,
      detail: progress.waiting === "wallet" ? "Confirm in your wallet." : "Waiting for the transaction to confirm.",
    };
  }
  if (progress.step === "prepare") {
    return {
      title: `${prefix}Mint the coin.`,
      detail:
        seedsTried > 0 ? `Preparing the mint. ${formatCount(seedsTried)} coin addresses tried.` : "Preparing the mint.",
    };
  }
  return {
    title: `${prefix}Mint the coin.`,
    detail: progress.waiting === "wallet" ? "Confirm in your wallet." : "Waiting for the transaction to confirm.",
  };
}

export function MintTagForm({ tagName }: MintTagFormProps) {
  const [state, setState] = useState<MintState>("confirm");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<MintProgress | null>(null);
  const [seedsTried, setSeedsTried] = useState(0);
  const [createHash, setCreateHash] = useState<Hex | null>(null);
  // Set once this form's creation transaction succeeded, until the subgraph indexes the tag.
  // The ID stays null when it could not be read after the creation.
  const [created, setCreated] = useState<{ tagId: string | null } | null>(null);
  const [txHash, setTxHash] = useState<Hex | null>(null);
  // The last failure was a transaction sent and not confirmed yet, not a failure.
  const [notConfirmed, setNotConfirmed] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Ends a seed search in progress when the form unmounts.
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const { address, isConnected, chainId } = useAccount();
  const { data: balance } = useBalance({
    address,
    chainId: CHAIN_ID,
    query: { enabled: !!address, refetchOnWindowFocus: "always" },
  });
  const publicClient = usePublicClient({ chainId: CHAIN_ID });
  const { writeContractAsync, isPending } = useWriteContract();
  const { switchChain, isPending: isSwitchingChain } = useSwitchChain();

  const tagLookup = useTagDetail(tagName, { refreshInterval: 0, retryUntilLoaded: true });
  const existingTag = tagLookup.tag;
  // Until the lookup succeeds the tag may already have a coin; a mint then stops in preparation.
  const lookup = pendingTagLookup(tagLookup);
  const alreadyMinted = existingTag ? isTagMinted(existingTag) : false;
  const tagOnEts = Boolean(existingTag) || created !== null;
  const onchainTagId = existingTag ? existingTag.id : (created?.tagId ?? null);
  const existsButUnminted = tagOnEts && !alreadyMinted;

  const isCorrectChain = !chainId || chainId === CHAIN_ID;
  const { resolvedChannel, isConfigMissing } = useResolvedChannel();
  const etsToken = getContractAddresses(DEPLOYMENT_ENV)?.token as Hex | undefined;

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

  const needsFunds = error && /not hold enough ETH|insufficient (funds|balance)|not enough ETH/i.test(error);
  const needsChainSwitch = mounted && isConnected && !isCorrectChain;
  const ctaLabel = needsChainSwitch
    ? isSwitchingChain
      ? "Switching…"
      : `Switch to ${CHAIN.name}`
    : mintCtaLabel(`#${tagName}`);

  const disabledReason = !mounted
    ? "Connect wallet to mint"
    : isConfigMissing || !etsToken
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
    state === "running" ||
    state === "reconciling";

  // "Show the machine" — the exact calls this mint will send
  const plannedCalls = functionCalls(tagName, tagOnEts, onchainTagId);

  const reconcile = useCallback(
    async (hash: Hex) => {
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
    if (!isConnected || !address || !resolvedChannel || resolvedChannel === zeroAddress || !publicClient || !etsToken) {
      setError("Wallet not connected or channel unavailable. Please reconnect and try again.");
      setState("error");
      return;
    }
    if (alreadyMinted) {
      setError(`#${tagName} has a coin.`);
      setState("error");
      return;
    }

    const channel = resolvedChannel;
    const controller = new AbortController();
    abortRef.current = controller;
    setState("running");
    setError(null);
    setProgress(null);
    setCreateHash(null);
    setTxHash(null);
    setSeedsTried(0);
    setNotConfirmed(false);

    try {
      const deps = buildMintDeps({
        chainId: CHAIN_ID,
        etsToken,
        channel,
        minter: address,
        tagName,
        readContract: (call) => publicClient.readContract(call as Parameters<typeof publicClient.readContract>[0]),
        waitForReceipt: async (hash) => {
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          return { status: receipt.status, blockNumber: receipt.blockNumber };
        },
        // `account` pins the connected account: a wallet that switched accounts since is
        // rejected instead of sending from a minter the mint was not prepared for.
        writeContract: (call) => writeContractAsync(call as Parameters<typeof writeContractAsync>[0]),
        prepareMint: (parameters) => prepareTagCoinMint(publicClient, parameters),
        signal: controller.signal,
        onSeedProgress: setSeedsTried,
        onProgress: (next) => {
          setProgress(next);
          if (next.step === "create" && next.hash) setCreateHash(next.hash);
          if (next.step === "mint" && next.hash) setTxHash(next.hash);
        },
      });
      const result = await runMint(deps);
      reconcile(result.mintHash);
    } catch (err) {
      const message = mintErrorMessage(err, tagName);
      if (message === null) return; // aborted: the form is gone
      console.error("[MintTagForm] Mint failed:", err);
      if (err instanceof MintFlowError) {
        setCreateHash(err.createHash);
        if (err.tagCreated) setCreated({ tagId: err.tagId === null ? null : err.tagId.toString() });
      }
      setNotConfirmed(isNotConfirmedYet(err));
      setError(message);
      setState("error");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  // Before the first step reports (the tag ID is being read on chain).
  const running = progress
    ? progressCopy(progress, tagName, seedsTried)
    : { title: `Mint #${tagName}.`, detail: "Reading the tag on ETS." };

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

      {/* In-flight: create (new tags), prepare, mint */}
      {state === "running" && (
        <div className="space-y-3 rounded-xl border border-border/60 bg-card p-5">
          <div className="flex items-center gap-4">
            <Spinner className="h-6 w-6 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-medium">{running.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{running.detail}</p>
            </div>
          </div>
          {(createHash || txHash) && (
            <div className="flex flex-wrap gap-4">
              {createHash && <TxLink hash={createHash} label="Creation transaction" />}
              {txHash && <TxLink hash={txHash} label="Mint transaction" />}
            </div>
          )}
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
          {txHash && <TxLink hash={txHash} label="View transaction" />}
        </div>
      )}

      {/* Success — editorial celebration, peak moment */}
      {state === "success" && (
        <div className="space-y-4 rounded-xl border border-success/30 bg-success/[0.04] p-6 sm:p-8">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-success">{TAG_STATE_LABEL.minted}</p>
          <p className="font-display text-4xl font-semibold leading-[1.1] sm:text-5xl">
            #{tagName} <em className="font-normal italic text-muted-foreground">is now a TAG coin.</em>
          </p>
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

      {/* Error — reason leads, not a generic failure */}
      {state === "error" && (
        <div className="space-y-4 rounded-xl border border-destructive/30 bg-destructive/[0.04] p-5">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
            <div className="space-y-1.5">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-destructive">
                {notConfirmed ? "Not confirmed yet" : "Mint failed"}
              </p>
              <p className="text-sm text-foreground">{error ?? "Something went wrong. Please try again."}</p>
              {IS_TESTNET && needsFunds && (
                <p className="text-sm">
                  <TestEthLink />
                </p>
              )}
              {created && !existingTag && (
                <p className="text-sm text-muted-foreground">#{tagName} is on ETS. Try again mints its coin.</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Button
              onClick={() => {
                setError(null);
                setProgress(null);
                setState("confirm");
              }}
              variant="outline"
              size="sm"
            >
              Try again
            </Button>
            {createHash && <TxLink hash={createHash} label="Creation transaction" />}
            {txHash && <TxLink hash={txHash} label="Mint transaction" />}
          </div>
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
                ? "You'll be the coin's minter of record."
                : "You'll be the tag's creator and the coin's minter of record."}
            </p>
            {!tagOnEts && !lookup.pending && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                Two wallet confirmations: one creates #{tagName} on ETS, one mints its coin.
              </p>
            )}
          </div>

          <Separator />

          {/* Wallet context */}
          {mounted && isConnected && (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Wallet balance</span>
                <span className="font-mono text-foreground">
                  {balance ? `${formatEthAmount(balance.value)} ETH` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Network fee</span>
                <span className="text-muted-foreground">Shown in wallet</span>
              </div>
              {IS_TESTNET && (
                <p className="pt-1">
                  {balance?.value === BigInt(0) && "You need test ETH to mint. "}
                  <TestEthLink />
                </p>
              )}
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
              {plannedCalls.map((call, i) => (
                <span key={call}>
                  {i > 0 && ", then "}
                  <span className="text-foreground/80">{call}</span>
                </span>
              ))}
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
