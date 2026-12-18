/**
 * The t4.ag mint on ETS v2, as plain logic: which wallet transactions a mint takes,
 * the order they run in, and what the user is told when one fails. The wallet and the
 * chain are passed in (`MintDeps`), so this file has no React or wagmi and is unit tested.
 *
 * A tag nobody has used takes two transactions: `ETSChannel.getOrCreateTagIds(["#x"])`
 * creates it (free, no value), then `ETSChannel.mintTagCoin(tagId, mint)` mints its coin.
 * They cannot be one: `prepareTagCoinMint` reads the tag on chain, so the tag must exist
 * before the mint is prepared. A tag that exists takes the mint transaction only.
 */

import { getErrorMessage } from "@/lib/errors";
import { type PreparedTagCoinMint, TagCoinMintError } from "@/lib/vendor/contracts/tagCoinMint";

type Hex = `0x${string}`;

/** Seconds a prepared mint stays valid, counted from the block it was read at. */
export const MINT_TTL_SECONDS = 600;

export type MintStep = "create" | "mint";

/** What the form shows while a mint runs. `waiting`: whose turn it is. */
export type MintProgress =
  | { step: "create"; stepNumber: number; stepCount: number; waiting: "wallet" | "chain"; hash?: Hex }
  | { step: "prepare"; stepNumber: number; stepCount: number }
  | { step: "mint"; stepNumber: number; stepCount: number; waiting: "wallet" | "chain"; hash?: Hex };

export interface MintDeps {
  /** ETSToken.getTagIdByString("#x"): 0 when the tag does not exist. */
  readTagId: () => Promise<bigint>;
  /** Sends ETSChannel.getOrCreateTagIds(["#x"]) from the minter; resolves with the hash once signed. */
  createTag: () => Promise<Hex>;
  waitForReceipt: (hash: Hex) => Promise<"success" | "reverted">;
  /** prepareTagCoinMint for the tag, through the channel, from the minter. */
  prepare: (tagId: bigint) => Promise<PreparedTagCoinMint>;
  /** Sends ETSChannel.mintTagCoin(prepared.tagId, prepared.mint) with prepared.value; resolves with the hash once signed. */
  sendMint: (prepared: PreparedTagCoinMint) => Promise<Hex>;
  onProgress: (progress: MintProgress) => void;
}

export interface MintResult {
  tagId: bigint;
  /** The creation transaction; null when the tag existed. */
  createHash: Hex | null;
  mintHash: Hex;
  coin: string;
}

/** Where a mint failed, and whether the tag was created on the way. */
export class MintFlowError extends Error {
  readonly step: "create" | "prepare" | "mint";
  readonly cause: unknown;
  /** The creation transaction, when this mint sent one (it may have reverted: see `tagId`). */
  readonly createHash: Hex | null;
  /** The tag's onchain ID when the failure came after it was read as existing; null otherwise. */
  readonly tagId: bigint | null;

  constructor(step: "create" | "prepare" | "mint", cause: unknown, createHash: Hex | null, tagId: bigint | null) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "MintFlowError";
    this.step = step;
    this.cause = cause;
    this.createHash = createHash;
    this.tagId = tagId;
  }

  /** True when this mint created the tag and then failed: a retry mints only. */
  get tagCreated(): boolean {
    return this.createHash !== null && this.tagId !== null;
  }
}

/** The transactions a mint takes, given the tag's onchain ID (0: no tag). */
export function mintSteps(tagId: bigint): MintStep[] {
  return tagId === BigInt(0) ? ["create", "mint"] : ["mint"];
}

/** The tag string the contracts take: getTagIdByString needs the leading "#". */
export function tagInput(tagName: string): string {
  return `#${tagName}`;
}

/** The calls a mint sends, for the "About to call" panel. `tagId` null: the tag does not exist. */
export function functionCalls(tagName: string, tagId: string | null): string[] {
  if (tagId === null) return [`getOrCreateTagIds(["${tagInput(tagName)}"])`, "mintTagCoin(<new tag ID>, mint)"];
  return [`mintTagCoin(${tagId}, mint)`];
}

/**
 * Runs a mint: reads the tag on chain, creates it if needed, prepares the mint and sends it.
 * Throws MintFlowError naming the step that failed. A retry after a failure starts from the
 * chain again, so a tag created by an earlier attempt is not created twice.
 */
export async function runMint(deps: MintDeps): Promise<MintResult> {
  let tagId = await deps.readTagId();
  const steps = mintSteps(tagId);
  const stepCount = steps.length;
  let createHash: Hex | null = null;

  if (steps[0] === "create") {
    try {
      deps.onProgress({ step: "create", stepNumber: 1, stepCount, waiting: "wallet" });
      createHash = await deps.createTag();
      deps.onProgress({ step: "create", stepNumber: 1, stepCount, waiting: "chain", hash: createHash });
      const status = await deps.waitForReceipt(createHash);
      if (status !== "success") throw new Error("The transaction that creates the tag reverted.");
      tagId = await deps.readTagId();
      if (tagId === BigInt(0)) throw new Error("The tag was not found on ETS after its creation.");
    } catch (err) {
      throw new MintFlowError("create", err, createHash, null);
    }
  }

  const stepNumber = stepCount;
  let prepared: PreparedTagCoinMint;
  try {
    deps.onProgress({ step: "prepare", stepNumber, stepCount });
    prepared = await deps.prepare(tagId);
  } catch (err) {
    throw new MintFlowError("prepare", err, createHash, tagId);
  }

  let mintHash: Hex | undefined;
  try {
    deps.onProgress({ step: "mint", stepNumber, stepCount, waiting: "wallet" });
    mintHash = await deps.sendMint(prepared);
    deps.onProgress({ step: "mint", stepNumber, stepCount, waiting: "chain", hash: mintHash });
    const status = await deps.waitForReceipt(mintHash);
    if (status !== "success") throw new Error("The mint transaction reverted.");
  } catch (err) {
    throw new MintFlowError("mint", err, createHash, tagId);
  }

  return { tagId, createHash, mintHash, coin: prepared.coin };
}

function isUserRejection(err: unknown): boolean {
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const name = (e as { name?: string }).name;
    const code = (e as { code?: number }).code;
    if (name === "UserRejectedRequestError" || code === 4001) return true;
  }
  return false;
}

/** One line for a preparation that stopped, by TagCoinMintError code. */
export function prepareErrorMessage(err: TagCoinMintError, tagName: string): string {
  switch (err.code) {
    case "TAG_HAS_COIN":
      return `#${tagName} has a coin.`;
    case "TAG_NOT_FOUND":
      return `#${tagName} is not on ETS.`;
    case "PAUSED":
      return "ETS or the t4.ag channel is paused. Minting is unavailable.";
    case "MINTING_DISABLED":
      return "Coin minting is off on ETS.";
    case "VENUE_DISABLED":
      return "The coin venue is not creating coins.";
    case "INSUFFICIENT_BALANCE":
      return "The wallet does not hold enough ETH for the mint.";
    case "NODE_STALE":
      return "The network node is behind the chain. Try again in a minute.";
    case "CLOCK_SKEW":
      return "This device's clock is more than 30 seconds off the network's. Set the clock and try again.";
    case "RETRIES_EXHAUSTED":
      return "The mint could not be prepared: the onchain terms kept changing. Try again.";
    default:
      return `The mint could not be prepared. ${err.message}`;
  }
}

/** The message for a failed mint, or null when the user stopped it (no message). */
export function mintErrorMessage(err: unknown, tagName: string): string | null {
  const flow = err instanceof MintFlowError ? err : null;
  const cause = flow ? flow.cause : err;
  if (cause instanceof TagCoinMintError) {
    if (cause.code === "ABORTED") return null;
    return prepareErrorMessage(cause, tagName);
  }
  if (isUserRejection(cause)) return "The request was rejected in the wallet.";
  const detail = getErrorMessage(cause);
  if (flow?.step === "create") return `#${tagName} was not created. ${detail ?? ""}`.trim();
  if (flow?.step === "mint") {
    return `The mint transaction failed. ${detail ?? ""} Try again to prepare it anew.`.replace(/\s+/g, " ").trim();
  }
  return detail ?? "The mint failed.";
}
