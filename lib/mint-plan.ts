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
import { ETSChannelABI, ETSTokenABI } from "@/lib/vendor/contracts/abis";
import {
  type PrepareTagCoinMintParameters,
  type PreparedTagCoinMint,
  TagCoinMintError,
} from "@/lib/vendor/contracts/tagCoinMint";

type Hex = `0x${string}`;

/** Seconds a prepared mint stays valid, counted from the block it was read at. */
export const MINT_TTL_SECONDS = 600;

export type MintStep = "create" | "mint";

/** What the form shows while a mint runs. `waiting`: whose turn it is. */
export type MintProgress =
  | { step: "create"; stepNumber: number; stepCount: number; waiting: "wallet" | "chain"; hash?: Hex }
  | { step: "prepare"; stepNumber: number; stepCount: number }
  | { step: "mint"; stepNumber: number; stepCount: number; waiting: "wallet" | "chain"; hash?: Hex };

/** The part of a transaction receipt a mint reads. */
export interface MintReceipt {
  status: "success" | "reverted";
  blockNumber: bigint;
}

export interface MintDeps {
  /**
   * ETSToken.getTagIdByString("#x"): 0 when the tag does not exist. With `blockNumber`, read
   * at that block (the creation's receipt block, which the node that served the receipt has).
   */
  readTagId: (blockNumber?: bigint) => Promise<bigint>;
  /** Sends ETSChannel.getOrCreateTagIds(["#x"]) from the minter; resolves with the hash once signed. */
  createTag: () => Promise<Hex>;
  waitForReceipt: (hash: Hex) => Promise<MintReceipt>;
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
  /** The creation transaction, when this mint sent one (it may have reverted or be unconfirmed). */
  readonly createHash: Hex | null;
  /** True when this mint's creation transaction succeeded: the tag is on ETS, and a retry mints only. */
  readonly tagCreated: boolean;
  /** The tag's onchain ID, when it was read; null otherwise (also after a creation whose ID read failed). */
  readonly tagId: bigint | null;

  constructor(
    step: "create" | "prepare" | "mint",
    cause: unknown,
    state: { createHash: Hex | null; tagCreated: boolean; tagId: bigint | null },
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "MintFlowError";
    this.step = step;
    this.cause = cause;
    this.createHash = state.createHash;
    this.tagCreated = state.tagCreated;
    this.tagId = state.tagId;
  }
}

/** A failure to read a new tag's ID after its creation transaction succeeded. */
class TagIdUnreadError extends Error {
  constructor(readonly reason: unknown) {
    super("The tag ID could not be read after the creation.");
    this.name = "TagIdUnreadError";
  }
}

/** viem's WaitForTransactionReceiptTimeoutError: the transaction was sent and is not confirmed yet. */
export function isNotConfirmedYet(err: unknown): boolean {
  const cause = err instanceof MintFlowError ? err.cause : err;
  for (let e: unknown = cause; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if ((e as { name?: string }).name === "WaitForTransactionReceiptTimeoutError") return true;
  }
  return false;
}

/** The transactions a mint takes, given the tag's onchain ID (0: no tag). */
export function mintSteps(tagId: bigint): MintStep[] {
  return tagId === BigInt(0) ? ["create", "mint"] : ["mint"];
}

/** The tag string the contracts take: getTagIdByString needs the leading "#". */
export function tagInput(tagName: string): string {
  return `#${tagName}`;
}

/**
 * The calls a mint sends, for the "About to call" panel. `onEts` false: the tag does not
 * exist. `tagId` null with `onEts`: created by this form, its ID not read yet.
 */
export function functionCalls(tagName: string, onEts: boolean, tagId: string | null): string[] {
  if (!onEts) return [`getOrCreateTagIds(["${tagInput(tagName)}"])`, "mintTagCoin(<new tag ID>, mint)"];
  return [`mintTagCoin(${tagId ?? "<tag ID>"}, mint)`];
}

/** A contract read, as the form's public client takes it. */
export interface ContractRead {
  address: Hex;
  abi: unknown;
  functionName: string;
  args: readonly unknown[];
  blockNumber?: bigint;
}

/** A contract write, as the form's wallet takes it. `account` pins the minter. */
export interface ContractWrite {
  chainId: number;
  account: Hex;
  address: Hex;
  abi: unknown;
  functionName: string;
  args: readonly unknown[];
  value?: bigint;
}

/** What `buildMintDeps` needs: the addresses, the minter, and the chain and wallet as plain functions. */
export interface MintEnvironment {
  chainId: number;
  etsToken: Hex;
  channel: Hex;
  /** The connected account: the creator of a new tag and the minter, who sends both transactions. */
  minter: Hex;
  tagName: string;
  readContract: (call: ContractRead) => Promise<unknown>;
  waitForReceipt: (hash: Hex) => Promise<MintReceipt>;
  writeContract: (call: ContractWrite) => Promise<Hex>;
  /** prepareTagCoinMint bound to the public client. */
  prepareMint: (parameters: PrepareTagCoinMintParameters) => Promise<PreparedTagCoinMint>;
  signal?: AbortSignal;
  onSeedProgress?: (attempts: number) => void;
  onProgress: (progress: MintProgress) => void;
}

/** The calls a mint makes, built from the environment. Pure: every side effect is in `env`. */
export function buildMintDeps(env: MintEnvironment): MintDeps {
  const tag = tagInput(env.tagName);
  return {
    readTagId: async (blockNumber) =>
      (await env.readContract({
        address: env.etsToken,
        abi: ETSTokenABI,
        functionName: "getTagIdByString",
        args: [tag],
        ...(blockNumber === undefined ? {} : { blockNumber }),
      })) as bigint,
    createTag: () =>
      env.writeContract({
        chainId: env.chainId,
        account: env.minter,
        address: env.channel,
        abi: ETSChannelABI,
        functionName: "getOrCreateTagIds",
        args: [[tag]],
      }),
    waitForReceipt: env.waitForReceipt,
    prepare: (tagId) =>
      env.prepareMint({
        etsToken: env.etsToken,
        channel: env.channel,
        tagId,
        minter: env.minter,
        ttlSeconds: MINT_TTL_SECONDS,
        ...(env.signal ? { signal: env.signal } : {}),
        ...(env.onSeedProgress ? { onSeedProgress: env.onSeedProgress } : {}),
      }),
    sendMint: (prepared) =>
      env.writeContract({
        chainId: env.chainId,
        account: env.minter,
        address: env.channel,
        abi: ETSChannelABI,
        functionName: "mintTagCoin",
        args: [prepared.tagId, prepared.mint],
        value: prepared.value,
      }),
    onProgress: env.onProgress,
  };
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
  let tagCreated = false;

  if (steps[0] === "create") {
    try {
      deps.onProgress({ step: "create", stepNumber: 1, stepCount, waiting: "wallet" });
      createHash = await deps.createTag();
      deps.onProgress({ step: "create", stepNumber: 1, stepCount, waiting: "chain", hash: createHash });
      const receipt = await deps.waitForReceipt(createHash);
      if (receipt.status !== "success") throw new Error("The transaction that creates the tag reverted.");
      tagCreated = true;
      // At the receipt's block: a load-balanced node may not have reached it at "latest" yet.
      try {
        tagId = await deps.readTagId(receipt.blockNumber);
      } catch (err) {
        throw new TagIdUnreadError(err);
      }
      if (tagId === BigInt(0)) throw new TagIdUnreadError(new Error("The tag ID read as 0."));
    } catch (err) {
      throw new MintFlowError("create", err, { createHash, tagCreated, tagId: tagCreated && tagId ? tagId : null });
    }
  }

  const stepNumber = stepCount;
  let prepared: PreparedTagCoinMint;
  try {
    deps.onProgress({ step: "prepare", stepNumber, stepCount });
    prepared = await deps.prepare(tagId);
  } catch (err) {
    throw new MintFlowError("prepare", err, { createHash, tagCreated, tagId });
  }

  let mintHash: Hex | undefined;
  try {
    deps.onProgress({ step: "mint", stepNumber, stepCount, waiting: "wallet" });
    mintHash = await deps.sendMint(prepared);
    deps.onProgress({ step: "mint", stepNumber, stepCount, waiting: "chain", hash: mintHash });
    const receipt = await deps.waitForReceipt(mintHash);
    if (receipt.status !== "success") throw new Error("The mint transaction reverted.");
  } catch (err) {
    throw new MintFlowError("mint", err, { createHash, tagCreated, tagId });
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
  if (isNotConfirmedYet(cause)) {
    return flow?.step === "create"
      ? `The transaction that creates #${tagName} is not confirmed yet. Check it before trying again.`
      : "The mint transaction is not confirmed yet. Check it before trying again.";
  }
  if (cause instanceof TagIdUnreadError) {
    const reason = getErrorMessage(cause.reason);
    return `The transaction that creates #${tagName} confirmed. Its tag ID could not be read yet${reason ? ` (${reason})` : ""}.`;
  }
  const detail = getErrorMessage(cause);
  if (flow?.step === "create") return `#${tagName} was not created. ${detail ?? ""}`.trim();
  if (flow?.step === "mint") {
    return `The mint transaction failed. ${detail ?? ""} Try again to prepare it anew.`.replace(/\s+/g, " ").trim();
  }
  return detail ?? "The mint failed.";
}
