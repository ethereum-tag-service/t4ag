"use client";

import { startPolling } from "@/lib/poll";
import { SubgraphError, fetchTagWithIndexMeta, lookupRetryDelayMs } from "@/lib/subgraph";
import type { TagDetail } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

interface UseTagDetailResult {
  tag: TagDetail | null;
  isLoading: boolean;
  error: string | null;
  /** Latest block timestamp (unix s) the subgraph had indexed at the last fetch. */
  indexedBlockTimestamp: number | null;
}

/**
 * Fetch a single tag by name or sequential ID.
 *
 * - If `identifier` looks like a numeric ID, fetches by ID.
 * - Otherwise, treats it as a machineName lookup.
 * - Polls every `refreshInterval` ms while mounted and the tab is visible
 *   (default 60 s, 0 to disable).
 * - Bump `retryKey` to force an immediate re-fetch (used by error-state retry buttons).
 * - `retryUntilLoaded`: until a lookup succeeds, retry each failed one once the
 *   backoff has passed, or after a growing wait (10 s doubling to 300 s) when it
 *   started none (`lookupRetryDelayMs`); never while the tab is hidden. For
 *   callers that must know the tag's state, such as the mint form.
 */
export function useTagDetail(
  identifier: string,
  {
    refreshInterval = 60_000,
    retryKey = 0,
    retryUntilLoaded = false,
  }: { refreshInterval?: number; retryKey?: number; retryUntilLoaded?: boolean } = {},
): UseTagDetailResult {
  const [tag, setTag] = useState<TagDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [indexedBlockTimestamp, setIndexedBlockTimestamp] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const normalized = identifier.toLowerCase().replace(/^#/, "").trim();

  // biome-ignore lint/correctness/useExhaustiveDependencies: retryKey is an explicit re-fetch trigger, not read in the effect
  useEffect(() => {
    if (!normalized) {
      setTag(null);
      setIsLoading(false);
      return;
    }

    let loaded = false;
    // Retry state (retryUntilLoaded): failures that started no backoff, the timer, and
    // the visibility wait that runs the retry once the tab is visible.
    let failures = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let stopRetry: (() => void) | undefined;

    function cancelRetry() {
      clearTimeout(retryTimer);
      stopRetry?.();
      stopRetry = undefined;
    }

    function scheduleRetry(err: unknown) {
      const delay = lookupRetryDelayMs(err, failures);
      if (!(err instanceof SubgraphError && err.secondsLeft > 0)) failures += 1;
      // When the delay ends, retry at once if the tab is visible, else when it becomes visible.
      retryTimer = setTimeout(() => {
        stopRetry = startPolling(load, 0);
      }, delay);
    }

    async function load() {
      cancelRetry();
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        setIsLoading(true);
        // Tag and the subgraph's indexed-block time come back in one GraphQL document.
        const result = await fetchTagWithIndexMeta(normalized, controller.signal);

        if (controller.signal.aborted) return;
        loaded = true;
        setTag(result.tag);
        setIndexedBlockTimestamp(result.indexedBlockTimestamp);
        setError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("[t4ag] Tag detail fetch failed:", err);
        setError(err instanceof Error ? err.message : "Failed to load tag");
        if (retryUntilLoaded && !loaded) scheduleRetry(err);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    const stopPolling = startPolling(load, refreshInterval);

    return () => {
      stopPolling();
      cancelRetry();
      abortRef.current?.abort();
    };
  }, [normalized, refreshInterval, retryKey, retryUntilLoaded]);

  return { tag, isLoading, error, indexedBlockTimestamp };
}

/**
 * Whether the tag's state is unknown, so a mint must wait: no tag and the
 * lookup failed (`reason` is its error message) or has not finished
 * (`reason` null). A lookup that found no tag is known: the tag is new.
 */
export function pendingTagLookup({ tag, isLoading, error }: Pick<UseTagDetailResult, "tag" | "isLoading" | "error">): {
  pending: boolean;
  reason: string | null;
} {
  if (tag) return { pending: false, reason: null };
  if (error) return { pending: true, reason: error };
  return { pending: isLoading, reason: null };
}
