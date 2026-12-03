import { describe, expect, it } from "vitest";
import { pendingTagLookup } from "../hooks/use-tag-detail";
import { searchErrorText } from "../hooks/use-tag-search";
import { SubgraphError, limitMessage, lookupRetryDelayMs } from "../lib/subgraph";
import type { TagDetail } from "../lib/types";

const RATE_LIMITED = "Too many requests. Try again in 42 seconds.";
const BUDGET_LIMITED = "The ETS data endpoint is at its request limit. Try again in 10 minutes.";

describe("limitMessage", () => {
  it("returns the approved text for rate_limited and budget_limited", () => {
    expect(limitMessage(new SubgraphError("rate_limited", 42))).toBe(RATE_LIMITED);
    expect(limitMessage(new SubgraphError("budget_limited", 600))).toBe(BUDGET_LIMITED);
  });

  it("returns null for unavailable and for other errors", () => {
    expect(limitMessage(new SubgraphError("unavailable"))).toBeNull();
    expect(limitMessage(new Error("boom"))).toBeNull();
    expect(limitMessage("boom")).toBeNull();
  });
});

describe("SubgraphError messages: singular unit for 1", () => {
  it("rate_limited: 1 second, 2 seconds", () => {
    expect(new SubgraphError("rate_limited", 1).message).toBe("Too many requests. Try again in 1 second.");
    expect(new SubgraphError("rate_limited", 0.2).message).toBe("Too many requests. Try again in 1 second.");
    expect(new SubgraphError("rate_limited", 1.5).message).toBe("Too many requests. Try again in 2 seconds.");
    expect(new SubgraphError("rate_limited", 2).message).toBe("Too many requests. Try again in 2 seconds.");
  });

  it("budget_limited: up to 60 s rounds to 1 minute, then 2 minutes", () => {
    const one = "The ETS data endpoint is at its request limit. Try again in 1 minute.";
    expect(new SubgraphError("budget_limited", 1).message).toBe(one);
    expect(new SubgraphError("budget_limited", 60).message).toBe(one);
    expect(new SubgraphError("budget_limited", 61).message).toBe(
      "The ETS data endpoint is at its request limit. Try again in 2 minutes.",
    );
    expect(new SubgraphError("budget_limited", 120).message).toBe(
      "The ETS data endpoint is at its request limit. Try again in 2 minutes.",
    );
  });

  it("unavailable is unchanged", () => {
    expect(new SubgraphError("unavailable", 1).message).toBe("ETS data is unavailable.");
  });
});

describe("searchErrorText (search badge)", () => {
  it("shows the approved limit message on a rate limit", () => {
    expect(searchErrorText(new SubgraphError("rate_limited", 42))).toBe(RATE_LIMITED);
    expect(searchErrorText(new SubgraphError("budget_limited", 600))).toBe(BUDGET_LIMITED);
  });

  it("keeps 'Search unavailable' for any other error", () => {
    expect(searchErrorText(new SubgraphError("unavailable"))).toBe("Search unavailable");
    expect(searchErrorText(new TypeError("x"))).toBe("Search unavailable");
  });
});

describe("lookupRetryDelayMs", () => {
  it("waits for the backoff to pass, rounded up to whole seconds", () => {
    expect(lookupRetryDelayMs(new SubgraphError("rate_limited", 41.2))).toBe(42_000);
    expect(lookupRetryDelayMs(new SubgraphError("budget_limited", 600))).toBe(600_000);
  });

  it("waits at least 10 s when the backoff is shorter, whatever the failure count", () => {
    expect(lookupRetryDelayMs(new SubgraphError("rate_limited", 3))).toBe(10_000);
    expect(lookupRetryDelayMs(new SubgraphError("rate_limited", 42), 5)).toBe(42_000);
  });

  it("with no backoff running, starts at 10 s and doubles per earlier failure", () => {
    const err = new SubgraphError("unavailable");
    expect([0, 1, 2, 3, 4].map((n) => lookupRetryDelayMs(err, n))).toEqual([10_000, 20_000, 40_000, 80_000, 160_000]);
    expect(lookupRetryDelayMs(new Error("x"))).toBe(10_000);
  });

  it("caps the no-backoff wait at 300 s", () => {
    const err = new SubgraphError("unavailable");
    expect(lookupRetryDelayMs(err, 5)).toBe(300_000);
    expect(lookupRetryDelayMs(err, 50)).toBe(300_000);
  });
});

describe("pendingTagLookup (mint CTA)", () => {
  const tag = { id: "4", machineName: "erc20" } as TagDetail;

  it("is pending with the lookup error as the reason when the lookup failed and no tag is known", () => {
    expect(pendingTagLookup({ tag: null, isLoading: false, error: RATE_LIMITED })).toEqual({
      pending: true,
      reason: RATE_LIMITED,
    });
    // A retry in flight keeps the last error as the reason.
    expect(pendingTagLookup({ tag: null, isLoading: true, error: RATE_LIMITED })).toEqual({
      pending: true,
      reason: RATE_LIMITED,
    });
  });

  it("is pending with no reason while the first lookup runs", () => {
    expect(pendingTagLookup({ tag: null, isLoading: true, error: null })).toEqual({ pending: true, reason: null });
  });

  it("is known when the lookup found no tag (new) or found one", () => {
    expect(pendingTagLookup({ tag: null, isLoading: false, error: null })).toEqual({ pending: false, reason: null });
    expect(pendingTagLookup({ tag, isLoading: false, error: RATE_LIMITED })).toEqual({ pending: false, reason: null });
  });
});
