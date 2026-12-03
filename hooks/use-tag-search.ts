"use client";

import { type TagSearchResult, fetchTagById, limitMessage, searchTags } from "@/lib/subgraph";
import type { TagDetail, TagSummary } from "@/lib/types";
import { useEffect, useRef, useState } from "react";

interface UseTagSearchResult {
  /** Exact-match tag for the normalized input (null if not found or still loading). */
  exactMatch: TagDetail | null;
  /** Prefix-match results for the typeahead dropdown. */
  results: TagSummary[];
  /** True while any fetch is in-flight. */
  isLoading: boolean;
  /** What the search badge shows for the most recent failed query (`searchErrorText`), or null. */
  error: string | null;
}

/** Search badge text for a failed search: the approved limit message on a rate limit, else "Search unavailable". */
export function searchErrorText(err: unknown): string {
  return limitMessage(err) ?? "Search unavailable";
}

/** Normalize raw input → lowercase machine name (trim, strip #). */
export function normalizeTagInput(input: string): string {
  return input.trim().toLowerCase().replace(/^#/, "");
}

/** Whether a normalized tag name passes basic validation. */
export function isValidTagName(name: string): boolean {
  return name.length >= 2 && name.length <= 32 && /^[a-z0-9_]+$/.test(name);
}

/**
 * Debounced tag search hook for the typeahead.
 *
 * - Skips queries for inputs shorter than `minLength` or that fail tag-name validation.
 * - Debounces by `debounceMs`: each search spends one request of the data
 *   endpoint's per-client rate limit.
 * - Sends one request per search (exact match and prefix matches in one document).
 * - Aborts in-flight requests when the input changes.
 */
export function useTagSearch(input: string, { debounceMs = 400, minLength = 2 } = {}): UseTagSearchResult {
  const [exactMatch, setExactMatch] = useState<TagDetail | null>(null);
  const [results, setResults] = useState<TagSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const normalized = normalizeTagInput(input);
  const isValid = normalized.length >= minLength && /^[a-z0-9_]+$/.test(normalized);
  const isNumericId = /^\d+$/.test(normalized);

  useEffect(() => {
    if (!isValid) {
      setExactMatch(null);
      setResults([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    const timer = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      // One request either way: numeric input → by tag ID; otherwise exact + prefix match in one document.
      const { signal } = controller;
      const search: Promise<TagSearchResult> = isNumericId
        ? fetchTagById(normalized, signal).then((exactMatch) => ({ exactMatch, results: [] }))
        : searchTags(normalized, undefined, signal);

      search
        .then(({ exactMatch: exact, results: prefixResults }) => {
          if (controller.signal.aborted) return;
          setExactMatch(exact);
          setResults(prefixResults);
          setError(null);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          console.error("[t4ag] Tag search failed:", err);
          setError(searchErrorText(err));
          setExactMatch(null);
          setResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsLoading(false);
          }
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [normalized, isValid, isNumericId, debounceMs]);

  return { exactMatch, results, isLoading, error };
}
