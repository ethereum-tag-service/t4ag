/**
 * User-facing copy that depends on tag data. Kept free of React so it can be
 * unit tested. Lexicon: "Mint" is the only user verb; "minter" is the role
 * noun. "Register" and "launch" do not appear in user copy (see CLAUDE.md).
 */

import { isTagMinted } from "./types";
import type { TagDetail, TagStatus } from "./types";

/**
 * UI states a hashtag can be in on t4.ag. "created" is the edge case of a tag
 * that exists on ETS (e.g. created via CLI) but was never applied in a tagging
 * record — it has no coin, but calling it "in use" would be false.
 */
export type TagState = "new" | "created" | "in-use" | "minted";

export const TAG_STATE_LABEL: Record<TagState, string> = {
  new: "New",
  created: "Created",
  "in-use": "In use",
  minted: "Minted",
};

/** `null` tag = nobody has used the hashtag on ETS yet. */
export function tagState(tag: { status: TagStatus; tagAppliedInTaggingRecord?: string } | null): TagState {
  if (!tag) return "new";
  if (isTagMinted(tag)) return "minted";
  return Number.parseInt(tag.tagAppliedInTaggingRecord || "0", 10) > 0 ? "in-use" : "created";
}

/** "1 tagging record" / "3 tagging records". */
export function taggingRecordCount(count: string | number): string {
  const n = typeof count === "number" ? count : Number.parseInt(count || "0", 10);
  return `${n} tagging record${n === 1 ? "" : "s"}`;
}

/** Body line for a tag used in tagging records but without a coin. */
export function inUseSummary(tagAppliedInTaggingRecord: string): string {
  return `Used in ${taggingRecordCount(tagAppliedInTaggingRecord)}. No coin yet.`;
}

export const CREATED_SUMMARY = "Created on ETS. No tagging records yet. No coin yet.";

/** Body line for any tag that exists on ETS without a coin ("created" or "in-use"). */
export function noCoinSummary(tag: { status: TagStatus; tagAppliedInTaggingRecord: string }): string {
  return tagState(tag) === "created" ? CREATED_SUMMARY : inUseSummary(tag.tagAppliedInTaggingRecord);
}

export function newTagSummary(tagName: string): string {
  return `Nobody has used #${tagName} on ETS yet.`;
}

export function mintCtaLabel(displayVersion: string): string {
  return `Mint ${displayVersion}`;
}

/**
 * Share text for a minted tag. Picks the strongest fact available —
 * trade tax > usage > recency > baseline — and states it.
 */
export function shareTextForMinted(tag: TagDetail, nowMs: number = Date.now()): string {
  const tradeTax = Number.parseFloat(tag.coinTaxAccruedEth || "0");
  const usage = Number.parseInt(tag.tagAppliedInTaggingRecord || "0", 10);
  const mintedTs = Number.parseInt(tag.mintedAt || "0", 10);
  const mintedToday = mintedTs > 0 && nowMs / 1000 - mintedTs < 86_400;

  if (Number.isFinite(tradeTax) && tradeTax >= 0.001) {
    return `${tag.displayVersion} is a TAG coin on Base. ${Number.parseFloat(tradeTax.toFixed(4))} ETH in trade tax credited to the ETS platform.`;
  }
  if (usage >= 10) {
    return `${tag.displayVersion} is a TAG coin on Base, used in ${taggingRecordCount(usage)}.`;
  }
  if (mintedToday) {
    return `${tag.displayVersion} was minted as a TAG coin on Base today.`;
  }
  return `${tag.displayVersion} is a TAG coin on Base.`;
}

/** Share text for a tag on ETS without a coin ("created" or "in-use"). */
export function shareTextForNoCoin(tag: TagDetail): string {
  const where = tagState(tag) === "created" ? "on ETS" : "in use on ETS";
  return `${tag.displayVersion} is ${where}. No coin yet. Mint it on t4.ag.`;
}

export function shareTextForMintSuccess(tagName: string): string {
  return `I minted #${tagName} as a TAG coin on t4.ag.`;
}

/**
 * Seconds the subgraph trails wall-clock time. `null` when the subgraph did not
 * report a block timestamp.
 */
export function indexLagSeconds(indexedBlockTimestamp: number | null, nowMs: number = Date.now()): number | null {
  if (!indexedBlockTimestamp) return null;
  return Math.max(0, Math.floor(nowMs / 1000 - indexedBlockTimestamp));
}

/**
 * Base produces a block every ~2s and the hosted subgraph normally trails the
 * head by well under a minute. Anything past this threshold is real lag worth
 * telling the reader about.
 */
export const INDEX_LAG_THRESHOLD_SECONDS = 60;

export function isIndexLagging(lagSeconds: number | null): boolean {
  return lagSeconds !== null && lagSeconds > INDEX_LAG_THRESHOLD_SECONDS;
}

/** "2 min" / "3 h" — compact duration for the lag notice. */
export function formatLag(lagSeconds: number): string {
  if (lagSeconds < 3600) return `${Math.max(1, Math.round(lagSeconds / 60))} min`;
  if (lagSeconds < 86_400) return `${Math.round(lagSeconds / 3600)} h`;
  return `${Math.round(lagSeconds / 86_400)} d`;
}
