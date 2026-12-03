import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchInUseTags, fetchRecentMints, fetchTagWithIndexMeta } from "../lib/subgraph";

function rawTag(id: string, name: string, applied = "1") {
  return {
    id,
    machineName: name,
    displayVersion: `#${name}`,
    coinAddress: null,
    status: "REGISTERED",
    timestamp: "1795566352",
    creatorUser: { id: "0xfa8a61d4d5fa9743e640a21ba95c4913ff2a2b18" },
    channel: { id: "0x1", name: "ETSChannel" },
    tagAppliedInTaggingRecord: applied,
  };
}

function stubSubgraph(data: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data }) });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** The GraphQL request a GET call carried: `query` and parsed `variables`. */
function sentRequest(fetchMock: ReturnType<typeof vi.fn>, call = 0) {
  const params = new URL(fetchMock.mock.calls[call][0]).searchParams;
  return { query: params.get("query") ?? "", variables: JSON.parse(params.get("variables") ?? "null") };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchInUseTags", () => {
  it("orders by most recent use and keeps each tag once", async () => {
    stubSubgraph({
      taggingRecords: [
        { timestamp: "300", tags: [rawTag("4", "erc20", "2"), rawTag("5", "tokenstandard")] },
        { timestamp: "200", tags: [rawTag("4", "erc20", "2")] },
        { timestamp: "100", tags: [rawTag("1", "ountlive")] },
      ],
    });

    const tags = await fetchInUseTags(10);

    expect(tags.map((t) => t.machineName)).toEqual(["erc20", "tokenstandard", "ountlive"]);
    expect(tags[0]).toMatchObject({ lastUsedAt: "300", tagAppliedInTaggingRecord: "2" });
    expect(tags[2]).toMatchObject({ lastUsedAt: "100", channel: { name: "ETSChannel" } });
  });

  it("stops at the limit", async () => {
    stubSubgraph({
      taggingRecords: [{ timestamp: "300", tags: [rawTag("4", "erc20"), rawTag("5", "tokenstandard")] }],
    });
    expect(await fetchInUseTags(1)).toHaveLength(1);
  });

  it("filters to tags with no coin (status REGISTERED)", async () => {
    const fetchMock = stubSubgraph({ taggingRecords: [] });
    expect(await fetchInUseTags(6)).toEqual([]);
    const body = sentRequest(fetchMock);
    expect(body.query).toContain("tags_: { status: REGISTERED }");
    expect(body.query).toContain("tags(where: { status: REGISTERED })");
    expect(body.query).toContain("orderBy: timestamp");
  });
});

describe("fetchTagWithIndexMeta", () => {
  it("returns the tag and indexed block time from one request", async () => {
    const fetchMock = stubSubgraph({ tags: [rawTag("4", "erc20")], _meta: { block: { timestamp: 1795646500 } } });
    const result = await fetchTagWithIndexMeta("#ERC20");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.tag).toMatchObject({ machineName: "erc20", tagAppliedInTaggingRecord: "1" });
    expect(result.indexedBlockTimestamp).toBe(1795646500);
    const body = sentRequest(fetchMock);
    expect(body.query).toContain("_meta { block { timestamp } }");
    expect(body.variables).toEqual({ name: "erc20" });
  });

  it("looks up numeric identifiers by ID and tolerates a missing _meta", async () => {
    const fetchMock = stubSubgraph({ tag: null, _meta: null });
    expect(await fetchTagWithIndexMeta("4")).toEqual({ tag: null, indexedBlockTimestamp: null });
    expect(sentRequest(fetchMock).variables).toEqual({ id: "4" });
  });
});

describe("fetchRecentMints", () => {
  it("returns minter and mint time", async () => {
    stubSubgraph({
      tags: [
        {
          ...rawTag("2", "ethereum"),
          status: "TOKENIZED",
          coinAddress: "0x5ad6",
          mintedAt: "1795622056",
          minter: { id: "0xc2e3b4a0070ecbde6c60ce6262e983b68d5228a8" },
        },
      ],
    });
    const fetchMock = vi.mocked(fetch) as unknown as ReturnType<typeof vi.fn>;
    const [tag] = await fetchRecentMints(6);
    expect(sentRequest(fetchMock).query).toContain("where: { status: TOKENIZED }");
    expect(tag).toMatchObject({
      machineName: "ethereum",
      mintedAt: "1795622056",
      minter: "0xc2e3b4a0070ecbde6c60ce6262e983b68d5228a8",
    });
  });
});
