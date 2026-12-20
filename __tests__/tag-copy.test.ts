import { describe, expect, it } from "vitest";
import {
  NO_COIN_SUMMARY,
  NO_TAGGING_RECORDS,
  TAG_STATE_LABEL,
  formatLag,
  indexLagSeconds,
  isIndexLagging,
  mintCtaLabel,
  newTagSummary,
  shareTextForMintSuccess,
  shareTextForMinted,
  shareTextForNoCoin,
  tagState,
  taggingRecordCount,
} from "../lib/tag-copy";
import type { TagDetail } from "../lib/types";

const RETIRED_VERBS = /regist|launch/i;
const COACHING = /be the first|be the minter|just |and counting|already/i;

function makeTag(overrides: Partial<TagDetail> = {}): TagDetail {
  return {
    id: "4",
    machineName: "erc20",
    displayVersion: "#erc20",
    coinAddress: null,
    status: "REGISTERED",
    timestamp: "1795638070",
    creator: "0xfa8a61d4d5fa9743e640a21ba95c4913ff2a2b18",
    channel: { id: "0x1", name: "ETSChannel" },
    originalInput: "#erc20",
    mintedAt: "0",
    minter: null,
    mintChannel: null,
    mintTxHash: null,
    coinVenueRef: null,
    tagAppliedInTaggingRecord: "1",
    tagRemovedFromTaggingRecord: "0",
    coinTaxAccruedEth: "0",
    ...overrides,
  };
}

describe("tagState", () => {
  it("is new when the tag does not exist on ETS", () => {
    expect(tagState(null)).toBe("new");
  });

  it("is in-use for a REGISTERED tag applied in tagging records", () => {
    expect(tagState({ status: "REGISTERED", tagAppliedInTaggingRecord: "1" })).toBe("in-use");
  });

  it("is created for a REGISTERED tag with zero tagging records", () => {
    expect(tagState({ status: "REGISTERED", tagAppliedInTaggingRecord: "0" })).toBe("created");
    expect(tagState({ status: "REGISTERED" })).toBe("created");
  });

  it("is minted for TOKENIZED, whatever the record count", () => {
    expect(tagState({ status: "TOKENIZED", tagAppliedInTaggingRecord: "0" })).toBe("minted");
  });

  it("labels the states New / Created / In use / Minted", () => {
    expect(TAG_STATE_LABEL).toEqual({ new: "New", created: "Created", "in-use": "In use", minted: "Minted" });
  });
});

describe("zero-record (created) tag copy", () => {
  const created = makeTag({ tagAppliedInTaggingRecord: "0" });

  it("never says 'In use' or '0 tagging records'", () => {
    expect(NO_COIN_SUMMARY).toBe("No TAG coin yet.");
    expect(NO_TAGGING_RECORDS).toBe("No tagging records yet.");
    expect(NO_TAGGING_RECORDS).not.toMatch(/in use|0 tagging/i);
    expect(shareTextForNoCoin(created)).toBe("#erc20 is on ETS. No coin yet.");
  });

  it("still offers Mint", () => {
    expect(mintCtaLabel(created.displayVersion)).toBe("Mint #erc20");
  });

  it("in-use tags share as in use", () => {
    expect(shareTextForNoCoin(makeTag())).toBe("#erc20 is in use on ETS. No coin yet.");
  });
});

describe("tagging record counts", () => {
  it("uses the singular for one record", () => {
    expect(taggingRecordCount("1")).toBe("1 tagging record");
  });

  it("uses the plural otherwise", () => {
    expect(taggingRecordCount(0)).toBe("0 tagging records");
    expect(taggingRecordCount("12")).toBe("12 tagging records");
  });
});

describe("state copy", () => {
  it("describes a new tag in ETS terms", () => {
    expect(newTagSummary("zzznewtag")).toBe("Nobody has used #zzznewtag on ETS yet.");
  });

  it("CTA is Mint #tag", () => {
    expect(mintCtaLabel("#erc20")).toBe("Mint #erc20");
  });
});

describe("share text", () => {
  const now = 1795646500 * 1000;

  it("leads with trade tax when the coin has paid any", () => {
    const tag = makeTag({ status: "TOKENIZED", coinTaxAccruedEth: "0.0123456", mintedAt: "1795622056" });
    expect(shareTextForMinted(tag, now)).toBe(
      "#erc20 is a TAG coin on Base. 0.0123 ETH in trade tax credited to the ETS platform.",
    );
  });

  it("does not lead with trade tax below 0.001 ETH", () => {
    const tag = makeTag({ status: "TOKENIZED", coinTaxAccruedEth: "0.0009", mintedAt: "1" });
    expect(shareTextForMinted(tag, now)).toBe("#erc20 is a TAG coin on Base.");
  });

  it("falls back to usage, then recency, then baseline", () => {
    expect(shareTextForMinted(makeTag({ status: "TOKENIZED", tagAppliedInTaggingRecord: "10" }), now)).toBe(
      "#erc20 is a TAG coin on Base, used in 10 tagging records.",
    );
    expect(shareTextForMinted(makeTag({ status: "TOKENIZED", mintedAt: "1795640000" }), now)).toBe(
      "#erc20 was minted as a TAG coin on Base today.",
    );
    expect(shareTextForMinted(makeTag({ status: "TOKENIZED", mintedAt: "1795000000" }), now)).toBe(
      "#erc20 is a TAG coin on Base.",
    );
  });

  it("never names a domain, which Farcaster would turn into a second link card", () => {
    const texts = [
      shareTextForNoCoin(makeTag()),
      shareTextForNoCoin(makeTag({ tagAppliedInTaggingRecord: "0" })),
      shareTextForMintSuccess("erc20"),
      shareTextForMinted(makeTag({ status: "TOKENIZED", mintedAt: "1795640000" }), now),
    ];
    for (const text of texts) expect(text).not.toMatch(/t4\.ag/i);
    expect(shareTextForMintSuccess("erc20")).toBe("I minted #erc20 as a TAG coin.");
  });

  it("never uses retired verbs or coaching copy", () => {
    const texts = [
      shareTextForNoCoin(makeTag()),
      shareTextForNoCoin(makeTag({ tagAppliedInTaggingRecord: "0" })),
      NO_COIN_SUMMARY,
      NO_TAGGING_RECORDS,
      shareTextForMintSuccess("erc20"),
      shareTextForMinted(makeTag({ status: "TOKENIZED", mintedAt: "1795640000" }), now),
      newTagSummary("erc20"),
    ];
    for (const text of texts) {
      expect(text).not.toMatch(RETIRED_VERBS);
      expect(text).not.toMatch(COACHING);
    }
  });
});

describe("index lag", () => {
  const now = 1795646500 * 1000;

  it("is null when the subgraph reports no block timestamp", () => {
    expect(indexLagSeconds(null, now)).toBeNull();
    expect(isIndexLagging(null)).toBe(false);
  });

  it("does not flag a subgraph a few seconds behind", () => {
    expect(isIndexLagging(indexLagSeconds(1795646500 - 8, now))).toBe(false);
  });

  it("flags real lag past the threshold", () => {
    const lag = indexLagSeconds(1795646500 - 300, now);
    expect(lag).toBe(300);
    expect(isIndexLagging(lag)).toBe(true);
    expect(formatLag(300)).toBe("5 min");
    expect(formatLag(7200)).toBe("2 h");
  });

  it("clamps a block timestamp ahead of the local clock to zero", () => {
    expect(indexLagSeconds(1795646500 + 30, now)).toBe(0);
  });
});
