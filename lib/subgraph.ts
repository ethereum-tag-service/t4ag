/**
 * ETS Subgraph Client for t4ag
 *
 * Minimal GraphQL client following the Explorer pattern (native fetch, typed results).
 * Scoped to the queries the Minter MVP needs: tag lookup, search, home lists.
 */

import { SUBGRAPH_URL } from "./config";
import type { InUseTag, MintedTag, TagDetail, TagStatus, TagSummary } from "./types";

// ---------------------------------------------------------------------------
// Core client
// ---------------------------------------------------------------------------

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
}

/**
 * Why a query failed, as the UI tells it:
 * - `rate_limited`: this client is over the endpoint's per-client limit (HTTP 429).
 * - `budget_limited`: the endpoint's shared global budget is spent (503 `budget_limited`).
 * - `unavailable`: anything else (upstream down, network, a GraphQL error).
 */
type SubgraphErrorCode = "rate_limited" | "budget_limited" | "unavailable";

/** A failed subgraph query. `message` is the owner-approved user-facing text. */
export class SubgraphError extends Error {
  readonly code: SubgraphErrorCode;
  /** Seconds until the page-wide backoff ends; 0 when no backoff is running. */
  readonly secondsLeft: number;
  constructor(code: SubgraphErrorCode, secondsLeft = 0) {
    super(subgraphErrorMessage(code, secondsLeft));
    this.name = "SubgraphError";
    this.code = code;
    this.secondsLeft = secondsLeft;
  }
}

/** The approved limit message when `err` is a per-client or global rate limit, else null. */
export function limitMessage(err: unknown): string | null {
  return err instanceof SubgraphError && err.code !== "unavailable" ? err.message : null;
}

/** First retry of a failed lookup that started no backoff; doubles per failure. */
const LOOKUP_RETRY_MS = 10_000;
/** Longest wait between retries of a failed lookup that started no backoff. */
const LOOKUP_RETRY_MAX_MS = 300_000;

/**
 * When to retry a failed lookup. While a backoff runs: once it has passed
 * (at least 10 s). Otherwise each retry is a real request, so the wait grows
 * with `failures`, the earlier failures that started no backoff:
 * 10 s, 20 s, 40 s … capped at 300 s.
 */
export function lookupRetryDelayMs(err: unknown, failures = 0): number {
  if (err instanceof SubgraphError && err.secondsLeft > 0) {
    return Math.max(Math.ceil(err.secondsLeft) * 1000, LOOKUP_RETRY_MS);
  }
  return Math.min(LOOKUP_RETRY_MS * 2 ** failures, LOOKUP_RETRY_MAX_MS);
}

/** "1 second", "2 seconds": `n` with its unit, singular for 1 (owner, 2026-12-03). */
function count(n: number, unit: "second" | "minute"): string {
  return n === 1 ? `1 ${unit}` : `${n} ${unit}s`;
}

function subgraphErrorMessage(code: SubgraphErrorCode, secondsLeft: number): string {
  switch (code) {
    case "rate_limited":
      return `Too many requests. Try again in ${count(Math.max(1, Math.ceil(secondsLeft)), "second")}.`;
    case "budget_limited":
      return `The ETS data endpoint is at its request limit. Try again in ${count(Math.max(1, Math.ceil(secondsLeft / 60)), "minute")}.`;
    default:
      return "ETS data is unavailable.";
  }
}

/** Backoff when a 429 or 503 carries no usable `Retry-After`. */
const DEFAULT_RETRY_AFTER_SECONDS = 30;

/**
 * Longest backoff for an `unavailable` 503. The endpoint asks for 3600 s on
 * `upstream_refused` (spend cap, key refused); an hour without data in an open
 * tab is too long when the cause may clear sooner. Rate limits keep their full
 * `Retry-After`, which states when the window resets.
 */
const MAX_UNAVAILABLE_BACKOFF_SECONDS = 300;

/** `Retry-After` in delta-seconds (the form the data endpoint sends), else the default. */
function parseRetryAfter(header: string | null): number {
  const seconds = header && /^\d+$/.test(header.trim()) ? Number(header.trim()) : Number.NaN;
  return seconds > 0 ? seconds : DEFAULT_RETRY_AFTER_SECONDS;
}

/**
 * Page-wide backoff. The endpoint's limits are per client (IP), so every hook
 * on the page shares them: after a 429 or 503 no query is sent until
 * `Retry-After` has passed. A query made meanwhile fails at once without
 * spending a request.
 */
let backoff: { code: SubgraphErrorCode; until: number } | null = null;

/** Collapse whitespace so the GET URL (and the CDN cache key) is short and stable. */
function compact(graphqlQuery: string): string {
  return graphqlQuery.replace(/\s+/g, " ").trim();
}

/**
 * Send a GraphQL query with GET (`?query=&variables=`). GET results are
 * CDN-cached by URL for a few seconds, and a CDN hit spends none of this
 * client's rate limit; with no custom headers the request also needs no CORS
 * preflight. Throws `SubgraphError` on any failure except an abort.
 */
async function query<T>(graphqlQuery: string, variables?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (backoff) {
    const secondsLeft = (backoff.until - Date.now()) / 1000;
    if (secondsLeft > 0) throw new SubgraphError(backoff.code, secondsLeft);
    backoff = null;
  }

  const url = new URL(SUBGRAPH_URL);
  url.searchParams.set("query", compact(graphqlQuery));
  if (variables) url.searchParams.set("variables", JSON.stringify(variables));

  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    console.error("[t4ag] Subgraph request failed:", err);
    throw new SubgraphError("unavailable");
  }

  let result: GraphQLResponse<T> | null = null;
  try {
    result = await response.json();
  } catch (err) {
    if (signal?.aborted) throw err;
    // Not JSON (an edge 429, an HTML error page); the status decides below.
  }

  if (response.status === 429 || response.status === 503) {
    const endpointCode = result?.errors?.[0]?.extensions?.code;
    const code: SubgraphErrorCode =
      response.status === 429 ? "rate_limited" : endpointCode === "budget_limited" ? "budget_limited" : "unavailable";
    const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
    const seconds = code === "unavailable" ? Math.min(retryAfter, MAX_UNAVAILABLE_BACKOFF_SECONDS) : retryAfter;
    backoff = { code, until: Date.now() + seconds * 1000 };
    console.error(`[t4ag] Subgraph HTTP ${response.status} ${endpointCode ?? ""}; retrying after ${seconds} s`);
    throw new SubgraphError(code, seconds);
  }

  if (!response.ok || !result) {
    console.error(`[t4ag] Subgraph HTTP ${response.status}`, result?.errors?.[0]?.message ?? "");
    throw new SubgraphError("unavailable");
  }

  if (result.errors?.length) {
    console.error("[t4ag] Subgraph GQL error:", result.errors[0].message);
    throw new SubgraphError("unavailable");
  }

  if (!result.data) {
    console.error("[t4ag] Subgraph returned no data");
    throw new SubgraphError("unavailable");
  }

  return result.data;
}

// ---------------------------------------------------------------------------
// Shared fragments
// ---------------------------------------------------------------------------

const TAG_SUMMARY_FIELDS = `
  id
  machineName
  displayVersion
  coinAddress
  status
  timestamp
  creatorUser { id }
  channel { id name }
  tagAppliedInTaggingRecord
`;

const TAG_DETAIL_FIELDS = `
  ${TAG_SUMMARY_FIELDS}
  originalInput
  mintedAt
  minter { id }
  mintChannel { id name }
  mintTxHash
  poolId
  tagRemovedFromTaggingRecord
  creatorEarningsEth
  minterEarningsEth
  channelEarningsEth
  protocolEarningsEth
  totalFeesEth
`;

// ---------------------------------------------------------------------------
// Mappers (subgraph response → app types)
// ---------------------------------------------------------------------------

// Union of TAG_SUMMARY_FIELDS and TAG_DETAIL_FIELDS shapes. Detail-only fields are
// optional here because:
//   (a) summary queries don't return them, and the same RawTag type is used for both
//       toTagSummary and toTagDetail (see below);
//   (b) during a subgraph deploy window, the app may briefly query a schema version
//       that pre-dates a field being added — the `?? "0"` fallbacks in toTagDetail
//       keep the UI functional instead of crashing on a short-lived skew.
interface RawTag {
  id: string;
  machineName: string;
  displayVersion: string;
  coinAddress: string | null;
  status: TagStatus;
  timestamp: string;
  creatorUser: { id: string };
  channel: { id: string; name: string };
  originalInput?: string;
  mintedAt?: string;
  minter?: { id: string } | null;
  mintChannel?: { id: string; name: string } | null;
  mintTxHash?: string | null;
  poolId?: string | null;
  tagAppliedInTaggingRecord?: string;
  tagRemovedFromTaggingRecord?: string;
  creatorEarningsEth?: string;
  minterEarningsEth?: string;
  channelEarningsEth?: string;
  protocolEarningsEth?: string;
  totalFeesEth?: string;
}

function toTagSummary(raw: RawTag): TagSummary {
  return {
    id: raw.id,
    machineName: raw.machineName,
    displayVersion: raw.displayVersion,
    coinAddress: raw.coinAddress ?? null,
    status: raw.status,
    timestamp: raw.timestamp,
    creator: raw.creatorUser.id,
    channel: raw.channel,
    tagAppliedInTaggingRecord: raw.tagAppliedInTaggingRecord ?? "0",
  };
}

function toTagDetail(raw: RawTag): TagDetail {
  return {
    ...toTagSummary(raw),
    originalInput: raw.originalInput ?? "",
    mintedAt: raw.mintedAt ?? "0",
    minter: raw.minter?.id ?? null,
    mintChannel: raw.mintChannel ?? null,
    mintTxHash: raw.mintTxHash ?? null,
    poolId: raw.poolId ?? null,
    tagRemovedFromTaggingRecord: raw.tagRemovedFromTaggingRecord ?? "0",
    creatorEarningsEth: raw.creatorEarningsEth ?? "0",
    minterEarningsEth: raw.minterEarningsEth ?? "0",
    channelEarningsEth: raw.channelEarningsEth ?? "0",
    protocolEarningsEth: raw.protocolEarningsEth ?? "0",
    totalFeesEth: raw.totalFeesEth ?? "0",
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** Clamp a limit to [1, max]. */
function clamp(n: number, max: number): number {
  return Math.min(Math.max(n, 1), max);
}

export interface TagWithIndexMeta {
  tag: TagDetail | null;
  /** Latest block timestamp (unix s) the subgraph had indexed, or null if not reported. */
  indexedBlockTimestamp: number | null;
}

type IndexMeta = { _meta: { block: { timestamp: number | null } } | null };

/**
 * Tag lookup plus the subgraph's indexed-block timestamp in one GraphQL
 * document. `identifier` is a bare machineName (leading # stripped) or a
 * numeric tag ID.
 */
export async function fetchTagWithIndexMeta(identifier: string, signal?: AbortSignal): Promise<TagWithIndexMeta> {
  const bare = identifier.toLowerCase().replace(/^#/, "");
  if (/^\d+$/.test(bare)) {
    const result = await query<{ tag: RawTag | null } & IndexMeta>(
      `query TagById($id: ID!) {
        tag(id: $id) { ${TAG_DETAIL_FIELDS} }
        _meta { block { timestamp } }
      }`,
      { id: bare },
      signal,
    );
    return {
      tag: result.tag ? toTagDetail(result.tag) : null,
      indexedBlockTimestamp: result._meta?.block.timestamp ?? null,
    };
  }
  const result = await query<{ tags: RawTag[] } & IndexMeta>(
    `query TagByName($name: String!) {
      tags(where: { machineName: $name }, first: 1) { ${TAG_DETAIL_FIELDS} }
      _meta { block { timestamp } }
    }`,
    { name: bare },
    signal,
  );
  return {
    tag: result.tags.length > 0 ? toTagDetail(result.tags[0]) : null,
    indexedBlockTimestamp: result._meta?.block.timestamp ?? null,
  };
}

/**
 * Exact lookup by machineName (bare name without #).
 * Strips # if provided for convenience.
 */
export async function fetchTagByName(machineName: string, signal?: AbortSignal): Promise<TagDetail | null> {
  const bare = machineName.toLowerCase().replace(/^#/, "");
  const result = await query<{ tags: RawTag[] }>(
    `query TagByName($name: String!) {
      tags(where: { machineName: $name }, first: 1) { ${TAG_DETAIL_FIELDS} }
    }`,
    { name: bare },
    signal,
  );
  return result.tags.length > 0 ? toTagDetail(result.tags[0]) : null;
}

/**
 * Fetch a single tag by its sequential ID.
 */
export async function fetchTagById(tagId: string, signal?: AbortSignal): Promise<TagDetail | null> {
  const result = await query<{ tag: RawTag | null }>(
    `query TagById($id: ID!) {
      tag(id: $id) { ${TAG_DETAIL_FIELDS} }
    }`,
    { id: tagId },
    signal,
  );
  return result.tag ? toTagDetail(result.tag) : null;
}

export interface TagSearchResult {
  /** The tag whose machineName equals the input, or null. */
  exactMatch: TagDetail | null;
  /** Tags whose machineName starts with the input, most used first. */
  results: TagSummary[];
}

/**
 * Typeahead search: the exact match and the prefix matches in one GraphQL
 * document (one request against the endpoint's rate limit). Prefix results
 * are bounded to `limit` (default 8, max 20).
 */
export async function searchTags(input: string, limit = 8, signal?: AbortSignal): Promise<TagSearchResult> {
  const bounded = clamp(limit, 20);
  const result = await query<{ exact: RawTag[]; prefix: RawTag[] }>(
    `query SearchTags($name: String!, $limit: Int!) {
      exact: tags(where: { machineName: $name }, first: 1) { ${TAG_DETAIL_FIELDS} }
      prefix: tags(
        where: { machineName_starts_with: $name }
        first: $limit
        orderBy: tagAppliedInTaggingRecord
        orderDirection: desc
      ) { ${TAG_SUMMARY_FIELDS} }
    }`,
    { name: input.toLowerCase().replace(/^#/, ""), limit: bounded },
    signal,
  );
  return {
    exactMatch: result.exact.length > 0 ? toTagDetail(result.exact[0]) : null,
    results: result.prefix.map(toTagSummary),
  };
}

/**
 * Recently minted tags (status TOKENIZED, newest mint first), with minter and
 * mint time. Bounded to max 50 results.
 */
export async function fetchRecentMints(limit = 10, signal?: AbortSignal): Promise<MintedTag[]> {
  const bounded = clamp(limit, 50);
  const result = await query<{ tags: RawTag[] }>(
    `query RecentMints($limit: Int!) {
      tags(
        where: { status: TOKENIZED }
        first: $limit
        orderBy: mintedAt
        orderDirection: desc
      ) { ${TAG_SUMMARY_FIELDS} mintedAt minter { id } }
    }`,
    { limit: bounded },
    signal,
  );
  return result.tags.map((raw) => ({
    ...toTagSummary(raw),
    mintedAt: raw.mintedAt ?? "0",
    minter: raw.minter?.id ?? null,
  }));
}

/** How many recent tagging records to scan for in-use tags (several tags per record are common). */
const IN_USE_RECORD_SCAN = 100;

/**
 * Tags in use on ETS with no coin yet (status REGISTERED), most recently used
 * first. The Tag entity has no last-used field, so this walks the newest
 * tagging records that contain a REGISTERED tag and keeps each tag's first
 * (= most recent) appearance. Bounded to max 50 results.
 *
 * Known limit: TaggingRecord.timestamp is the record's creation time and is not
 * bumped when a tag is appended to an existing record later. A REGISTERED tag
 * appended to an old record is therefore shown and sorted by that old time.
 */
export async function fetchInUseTags(limit = 10, signal?: AbortSignal): Promise<InUseTag[]> {
  const bounded = clamp(limit, 50);
  const result = await query<{ taggingRecords: Array<{ timestamp: string; tags: RawTag[] | null }> }>(
    `query InUseTags($scan: Int!) {
      taggingRecords(
        where: { tags_: { status: REGISTERED } }
        first: $scan
        orderBy: timestamp
        orderDirection: desc
      ) {
        timestamp
        tags(where: { status: REGISTERED }) { ${TAG_SUMMARY_FIELDS} }
      }
    }`,
    { scan: IN_USE_RECORD_SCAN },
    signal,
  );

  const seen = new Set<string>();
  const tags: InUseTag[] = [];
  for (const record of result.taggingRecords) {
    for (const raw of record.tags ?? []) {
      if (seen.has(raw.id)) continue;
      seen.add(raw.id);
      tags.push({
        ...toTagSummary(raw),
        lastUsedAt: record.timestamp,
      });
      if (tags.length === bounded) return tags;
    }
  }
  return tags;
}

/**
 * Tags minted by a specific user address.
 * Bounded to max 50 results.
 */
export async function fetchUserMintedTags(
  userAddress: string,
  limit = 20,
  signal?: AbortSignal,
): Promise<TagSummary[]> {
  const bounded = clamp(limit, 50);
  const result = await query<{ tags: RawTag[] }>(
    `query UserMintedTags($minter: String!, $limit: Int!) {
      tags(
        where: { minter: $minter, status: TOKENIZED }
        first: $limit
        orderBy: mintedAt
        orderDirection: desc
      ) { ${TAG_SUMMARY_FIELDS} }
    }`,
    { minter: userAddress.toLowerCase(), limit: bounded },
    signal,
  );
  return result.tags.map(toTagSummary);
}
