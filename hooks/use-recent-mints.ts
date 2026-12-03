"use client";

import { startPolling } from "@/lib/poll";
import { fetchInUseTags, fetchRecentMints, fetchUserMintedTags } from "@/lib/subgraph";
import type { InUseTag, MintedTag, TagSummary } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

/** List refresh interval: 60 s, visible tabs only (fits the data endpoint's per-client limits). */
const POLL_INTERVAL = 60_000;

interface PolledListResult<T> {
  tags: T[];
  isLoading: boolean;
  error: string | null;
}

/**
 * Shared poll loop for the home/user tag lists: fetch on mount and every
 * `refreshInterval` ms while the tab is visible (0 disables polling), aborting
 * the previous request. A failed refresh keeps the last rows.
 * `fetcher` is null when there is nothing to load (e.g. no wallet).
 * `key` must change whenever `fetcher`'s inputs change.
 */
function usePolledList<T>(
  fetcher: ((signal: AbortSignal) => Promise<T[]>) | null,
  key: string,
  refreshInterval: number,
  label: string,
): PolledListResult<T> {
  const [tags, setTags] = useState<T[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands in for the fetcher's inputs; the fetcher itself is read through a ref
  useEffect(() => {
    if (!fetcherRef.current) {
      setTags([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    async function load() {
      const run = fetcherRef.current;
      if (!run) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const result = await run(controller.signal);
        if (controller.signal.aborted) return;
        setTags(result);
        setError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error(`[t4ag] ${label} fetch failed:`, err);
        setError(err instanceof Error ? err.message : `Failed to load ${label}`);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    const stopPolling = startPolling(load, refreshInterval);

    return () => {
      stopPolling();
      abortRef.current?.abort();
    };
  }, [key, refreshInterval, label]);

  return { tags, isLoading, error };
}

/** Recently minted tags, newest mint first. */
export function useRecentMints(limit = 10, { refreshInterval = POLL_INTERVAL } = {}): PolledListResult<MintedTag> {
  return usePolledList((signal) => fetchRecentMints(limit, signal), `${limit}`, refreshInterval, "recent mints");
}

/** Tags in use on ETS with no coin yet, most recently used first. */
export function useInUseTags(limit = 10, { refreshInterval = POLL_INTERVAL } = {}): PolledListResult<InUseTag> {
  return usePolledList((signal) => fetchInUseTags(limit, signal), `${limit}`, refreshInterval, "in-use tags");
}

/** Tags minted by a specific user. */
export function useUserMintedTags(
  userAddress: string | undefined,
  limit = 20,
  { refreshInterval = POLL_INTERVAL } = {},
): PolledListResult<TagSummary> {
  return usePolledList(
    userAddress ? (signal) => fetchUserMintedTags(userAddress, limit, signal) : null,
    `${userAddress ?? ""}:${limit}`,
    refreshInterval,
    "user minted tags",
  );
}
