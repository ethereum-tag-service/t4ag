import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The backoff is module state, so each test loads a fresh copy of the client.
async function loadClient() {
  vi.resetModules();
  return import("../lib/subgraph");
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => body,
  };
}

function endpointError(code: string) {
  return { errors: [{ message: "fixed endpoint text", extensions: { code } }] };
}

function stubFetch(...responses: unknown[]) {
  const fetchMock = vi.fn();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const tagRow = {
  id: "4",
  machineName: "erc20",
  displayVersion: "#erc20",
  coinAddress: null,
  status: "REGISTERED",
  timestamp: "1",
  creatorUser: { id: "0x1" },
  channel: { id: "0x2", name: "t4.ag" },
  tagAppliedInTaggingRecord: "3",
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-03T00:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("query transport", () => {
  it("sends GET with query and variables in the URL, no body and no custom headers", async () => {
    const { fetchRecentMints } = await loadClient();
    const fetchMock = stubFetch(jsonResponse(200, { data: { tags: [] } }));
    await fetchRecentMints(6);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url).startsWith("https://sepolia.data.ets.xyz/graphql?")).toBe(true);
    expect(init).toEqual({ signal: undefined });
    const params = new URL(url).searchParams;
    expect(params.get("query")).not.toMatch(/\s{2,}|\n/);
    expect(params.get("query")).toMatch(/^query RecentMints\(\$limit: Int!\) \{ tags\(/);
    expect(JSON.parse(params.get("variables") ?? "")).toEqual({ limit: 6 });
  });
});

describe("searchTags", () => {
  it("returns the exact match and the prefix matches from one request", async () => {
    const { searchTags } = await loadClient();
    const fetchMock = stubFetch(
      jsonResponse(200, { data: { exact: [tagRow], prefix: [tagRow, { ...tagRow, id: "5", machineName: "erc20x" }] } }),
    );
    const result = await searchTags("#ERC20");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.exactMatch).toMatchObject({ machineName: "erc20", tagRemovedFromTaggingRecord: "0" });
    expect(result.results.map((t) => t.machineName)).toEqual(["erc20", "erc20x"]);
    const params = new URL(fetchMock.mock.calls[0][0]).searchParams;
    expect(params.get("query")).toContain("exact: tags(where: { machineName: $name }, first: 1)");
    expect(params.get("query")).toContain("prefix: tags(");
    expect(JSON.parse(params.get("variables") ?? "")).toEqual({ name: "erc20", limit: 8 });
  });

  it("returns null and no results when nothing matches", async () => {
    const { searchTags } = await loadClient();
    stubFetch(jsonResponse(200, { data: { exact: [], prefix: [] } }));
    expect(await searchTags("zz")).toEqual({ exactMatch: null, results: [] });
  });
});

describe("tag detail fields (subgraph v0.1.6)", () => {
  // Fields subgraph v0.1.6 does not have. Asking for any of them fails the whole document.
  const REMOVED = [
    "poolId",
    "creatorEarningsEth",
    "minterEarningsEth",
    "channelEarningsEth",
    "protocolEarningsEth",
    "totalFeesEth",
  ];

  async function sentQuery(run: (client: Awaited<ReturnType<typeof loadClient>>) => Promise<unknown>, body: unknown) {
    const client = await loadClient();
    const fetchMock = stubFetch(jsonResponse(200, { data: body }));
    await run(client);
    return new URL(fetchMock.mock.calls[0][0]).searchParams.get("query") ?? "";
  }

  it("no detail query asks for a field v0.1.6 removed", async () => {
    const queries = [
      await sentQuery((c) => c.fetchTagWithIndexMeta("erc20"), { tags: [], _meta: null }),
      await sentQuery((c) => c.fetchTagWithIndexMeta("4"), { tag: null, _meta: null }),
      await sentQuery((c) => c.fetchTagByName("erc20"), { tags: [] }),
      await sentQuery((c) => c.fetchTagById("4"), { tag: null }),
      await sentQuery((c) => c.searchTags("erc"), { exact: [], prefix: [] }),
    ];
    for (const query of queries) {
      expect(query).toMatch(/\bcoinVenueRef\b/);
      expect(query).toMatch(/\bcoinTaxAccruedEth\b/);
      for (const field of REMOVED) expect(query).not.toMatch(new RegExp(`\\b${field}\\b`));
    }
  });

  it("maps coinVenueRef and coinTaxAccruedEth, with defaults when absent", async () => {
    const { fetchTagByName } = await loadClient();
    stubFetch(
      jsonResponse(200, {
        data: {
          tags: [
            {
              ...tagRow,
              status: "TOKENIZED",
              coinAddress: "0x57e60d6221d1b9c185021dd53e5027c1abd6cccc",
              coinVenueRef: "0xabc1",
              coinTaxAccruedEth: "0.25",
            },
          ],
        },
      }),
    );
    expect(await fetchTagByName("erc20")).toMatchObject({ coinVenueRef: "0xabc1", coinTaxAccruedEth: "0.25" });

    const fresh = await loadClient();
    stubFetch(jsonResponse(200, { data: { tags: [tagRow] } }));
    expect(await fresh.fetchTagByName("erc20")).toMatchObject({ coinVenueRef: null, coinTaxAccruedEth: "0" });
  });
});

describe("errors and backoff", () => {
  it("429: rate_limited with the approved text, and no request until Retry-After has passed", async () => {
    const { fetchRecentMints, SubgraphError } = await loadClient();
    const fetchMock = stubFetch(
      jsonResponse(429, endpointError("rate_limited"), { "Retry-After": "42" }),
      jsonResponse(200, { data: { tags: [] } }),
    );

    const first = await fetchRecentMints().catch((e) => e);
    expect(first).toBeInstanceOf(SubgraphError);
    expect(first.code).toBe("rate_limited");
    expect(first.message).toBe("Too many requests. Try again in 42 seconds.");

    vi.advanceTimersByTime(30_000);
    const blocked = await fetchRecentMints().catch((e) => e);
    expect(blocked.message).toBe("Too many requests. Try again in 12 seconds.");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(12_000);
    await expect(fetchRecentMints()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Client-side handling only. A real Vercel edge-rule 429 likely lacks
  // Access-Control-Allow-Origin, so in a browser fetch rejects instead (→ unavailable).
  it("a 429 with no JSON body and no Retry-After is rate_limited for the 30 s default", async () => {
    const { fetchRecentMints } = await loadClient();
    stubFetch({
      ok: false,
      status: 429,
      headers: new Headers(),
      json: async () => {
        throw new SyntaxError("not json");
      },
    });
    await expect(fetchRecentMints()).rejects.toThrow("Too many requests. Try again in 30 seconds.");
  });

  it("503 budget_limited: the approved text in whole minutes, rounded up", async () => {
    const { fetchInUseTags } = await loadClient();
    const fetchMock = stubFetch(jsonResponse(503, endpointError("budget_limited"), { "Retry-After": "600" }));

    const err = await fetchInUseTags().catch((e) => e);
    expect(err.code).toBe("budget_limited");
    expect(err.message).toBe("The ETS data endpoint is at its request limit. Try again in 10 minutes.");

    vi.advanceTimersByTime(61_000);
    await expect(fetchInUseTags()).rejects.toThrow(
      "The ETS data endpoint is at its request limit. Try again in 9 minutes.",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("503 upstream_unavailable: unavailable, and backs off for Retry-After", async () => {
    const { fetchRecentMints } = await loadClient();
    const fetchMock = stubFetch(jsonResponse(503, endpointError("upstream_unavailable"), { "Retry-After": "30" }));
    const err = await fetchRecentMints().catch((e) => e);
    expect(err.code).toBe("unavailable");
    expect(err.message).toBe("ETS data is unavailable.");
    await expect(fetchRecentMints()).rejects.toThrow("ETS data is unavailable.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an unknown extensions.code", endpointError("something_new")],
    ["no extensions.code", { errors: [{ message: "x" }] }],
    ["a non-JSON body", null],
  ])("503 with %s and no Retry-After: unavailable, backing off for the 30 s default", async (_label, body) => {
    const { fetchRecentMints } = await loadClient();
    const fetchMock = stubFetch(
      body === null
        ? {
            ok: false,
            status: 503,
            headers: new Headers(),
            json: async () => {
              throw new SyntaxError("not json");
            },
          }
        : jsonResponse(503, body),
      jsonResponse(200, { data: { tags: [] } }),
    );
    const err = await fetchRecentMints().catch((e) => e);
    expect(err.code).toBe("unavailable");
    expect(err.secondsLeft).toBe(30);
    vi.advanceTimersByTime(29_000);
    await expect(fetchRecentMints()).rejects.toThrow("ETS data is unavailable.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1_000);
    await expect(fetchRecentMints()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("503 upstream_refused with Retry-After 3600: backoff capped at 300 s", async () => {
    const { fetchRecentMints } = await loadClient();
    const fetchMock = stubFetch(
      jsonResponse(503, endpointError("upstream_refused"), { "Retry-After": "3600" }),
      jsonResponse(200, { data: { tags: [] } }),
    );
    const err = await fetchRecentMints().catch((e) => e);
    expect(err.code).toBe("unavailable");
    expect(err.secondsLeft).toBe(300);
    vi.advanceTimersByTime(299_000);
    await expect(fetchRecentMints()).rejects.toThrow("ETS data is unavailable.");
    vi.advanceTimersByTime(1_000);
    await expect(fetchRecentMints()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rate limits keep their full Retry-After (no cap)", async () => {
    const { fetchRecentMints } = await loadClient();
    stubFetch(jsonResponse(503, endpointError("budget_limited"), { "Retry-After": "3600" }));
    const err = await fetchRecentMints().catch((e) => e);
    expect(err.secondsLeft).toBe(3600);
    expect(err.message).toBe("The ETS data endpoint is at its request limit. Try again in 60 minutes.");
  });

  it.each([
    ["a 502", () => jsonResponse(502, endpointError("response_too_large"))],
    ["a 400", () => jsonResponse(400, endpointError("bad_request"))],
    ["a GraphQL error in a 200", () => jsonResponse(200, { errors: [{ message: "store error" }] })],
    ["a 200 with no data", () => jsonResponse(200, {})],
  ])("%s: unavailable, with no backoff", async (_label, response) => {
    const { fetchRecentMints } = await loadClient();
    const fetchMock = stubFetch(response(), jsonResponse(200, { data: { tags: [] } }));
    await expect(fetchRecentMints()).rejects.toThrow("ETS data is unavailable.");
    await expect(fetchRecentMints()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a network error: unavailable", async () => {
    const { fetchRecentMints } = await loadClient();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(fetchRecentMints()).rejects.toThrow("ETS data is unavailable.");
  });

  it("an abort while reading the body is rethrown as is", async () => {
    const { fetchRecentMints } = await loadClient();
    const controller = new AbortController();
    const abortError = new DOMException("aborted", "AbortError");
    stubFetch({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => {
        controller.abort();
        throw abortError;
      },
    });
    await expect(fetchRecentMints(10, controller.signal)).rejects.toBe(abortError);
  });

  it("an abort is rethrown as is", async () => {
    const { fetchRecentMints } = await loadClient();
    const controller = new AbortController();
    controller.abort();
    const abortError = new DOMException("aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError));
    await expect(fetchRecentMints(10, controller.signal)).rejects.toBe(abortError);
  });
});
