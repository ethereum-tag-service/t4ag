/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/tag-coin-mint/errors.ts
 *   commit: 5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b
 * Changes: relative imports without the ".js" suffix (Turbopack does not map .js to .ts).
 */
import { type Abi, type Hex, decodeErrorResult } from "viem";
import { ClankerV5LauncherABI, ETSChannelABI, ETSCoreABI, ETSTokenABI, IClankerV5FactoryABI } from "../abis";

/**
 * Why a tag coin mint cannot be prepared, or why one attempt at preparing it failed.
 *
 * The first group ends the preparation. The second group is the reason of a retry and
 * appears in attempt reports; when the attempts run out, the error thrown has the code
 * `RETRIES_EXHAUSTED` and names the last reason in `details.lastCode`.
 */
export type TagCoinMintErrorCode =
  // Ends the preparation.
  | "INVALID_INPUT"
  | "MINTING_DISABLED"
  | "UNKNOWN_VENUE"
  | "LAUNCHER_TOKEN_MISMATCH"
  | "TAG_NOT_FOUND"
  | "TAG_HAS_COIN"
  | "PAUSED"
  | "VENUE_DISABLED"
  | "BUY_UNAVAILABLE"
  | "BUY_BELOW_MINIMUM"
  | "INSUFFICIENT_BALANCE"
  | "QUOTE_TOO_SMALL"
  | "QUOTE_UNAVAILABLE"
  | "SEED_EXHAUSTED"
  | "SEED_PREVIEW_MISMATCH"
  | "MINT_REVERTED"
  | "RETRIES_EXHAUSTED"
  | "NODE_STALE"
  | "CLOCK_SKEW"
  | "RANDOMNESS_UNAVAILABLE"
  | "ABORTED"
  // Reason of a retry.
  | "STALE_CONFIG_VERSION"
  | "STALE_QUOTE_REVISION"
  | "STALE_LAUNCH_FEE"
  | "LAUNCHER_CHANGED"
  | "PLATFORM_CHANGED"
  | "DEADLINE_PASSED"
  | "SLIPPAGE"
  | "COIN_ADDRESS_UNAVAILABLE"
  | "BLOCK_UNAVAILABLE";

/** A revert of the simulated mint, decoded against the ETS and venue ABIs. */
export type MintRevert = {
  /** The custom error's name, `Error` for a reason string, `Panic`, or null when the data matches no known error. */
  errorName: string | null;
  /** The error's arguments, in ABI order. Empty when `errorName` is null. */
  args: readonly unknown[];
  /** The raw revert data. `0x` for a revert without data. */
  data: Hex;
  /**
   * Set when `eth_simulateV1` reported a call that did not succeed and gave no revert data:
   * the status it reported and the node's message, if it sent one.
   */
  simulation?: { status: string; message?: string };
};

/** What the preparation does after a revert: read again, mine another seed, or stop. */
export type MintRevertAction = "refresh" | "remine" | "stop";

export class TagCoinMintError extends Error {
  readonly code: TagCoinMintErrorCode;
  /** Values the message was built from. */
  readonly details: Record<string, unknown>;
  /** The decoded revert, when a simulated mint reverted. */
  readonly revert: MintRevert | undefined;

  constructor(code: TagCoinMintErrorCode, message: string, details: Record<string, unknown> = {}, revert?: MintRevert) {
    super(message);
    this.name = "TagCoinMintError";
    this.code = code;
    this.details = details;
    this.revert = revert;
  }
}

/**
 * Every custom error a mint can revert with on its way through ETSChannel, ETS Core,
 * ETSToken, ClankerV5Launcher and the Clanker v5 factory. `decodeErrorResult` adds
 * `Error(string)` and `Panic(uint256)` itself.
 */
export const TAG_COIN_MINT_ERROR_ABI = [
  ETSChannelABI,
  ETSCoreABI,
  ETSTokenABI,
  ClankerV5LauncherABI,
  IClankerV5FactoryABI,
].flatMap((abi) => (abi as { type: string }[]).filter((item) => item.type === "error")) as unknown as Abi;

/** Decode revert data. Data that matches no known error is returned with a null name. */
export function decodeMintRevert(data: Hex): MintRevert {
  if (data.length >= 10) {
    try {
      const decoded = decodeErrorResult({ abi: TAG_COIN_MINT_ERROR_ABI, data });
      return { errorName: decoded.errorName, args: (decoded.args ?? []) as readonly unknown[], data };
    } catch {
      // Not an error of these contracts: reported below with a null name.
    }
  }
  return { errorName: null, args: [], data };
}

/** Reason string prefix of the Clanker v5 launch buy adapter's minimum output check. */
const VENUE_SLIPPAGE_REASON = "ERR_EXCEEDED_SLIPPAGE";

const CLASSES = new Map<string, { action: MintRevertAction; code: TagCoinMintErrorCode }>([
  ["ConfigVersionMismatch", { action: "refresh", code: "STALE_CONFIG_VERSION" }],
  ["StaleConfig", { action: "refresh", code: "STALE_CONFIG_VERSION" }],
  ["QuoteRevisionMismatch", { action: "refresh", code: "STALE_QUOTE_REVISION" }],
  ["NativeLaunchFeeMismatch", { action: "refresh", code: "STALE_LAUNCH_FEE" }],
  ["TagCoinLauncherMismatch", { action: "refresh", code: "LAUNCHER_CHANGED" }],
  ["PlatformMismatch", { action: "refresh", code: "PLATFORM_CHANGED" }],
  ["DeadlinePassed", { action: "refresh", code: "DEADLINE_PASSED" }],
  ["LaunchExpired", { action: "refresh", code: "DEADLINE_PASSED" }],
  ["BoughtBelowMinimum", { action: "refresh", code: "SLIPPAGE" }],
  ["CoinMismatch", { action: "remine", code: "COIN_ADDRESS_UNAVAILABLE" }],
  ["CoinAlreadyDeployed", { action: "remine", code: "COIN_ADDRESS_UNAVAILABLE" }],
  ["LaunchSaltUsed", { action: "remine", code: "COIN_ADDRESS_UNAVAILABLE" }],
  ["InvalidTokenAddressSuffix", { action: "remine", code: "COIN_ADDRESS_UNAVAILABLE" }],
  ["CoinAddressAlreadySet", { action: "stop", code: "TAG_HAS_COIN" }],
  ["InvalidTagId", { action: "stop", code: "TAG_NOT_FOUND" }],
  ["TagCoinMintingDisabled", { action: "stop", code: "MINTING_DISABLED" }],
  ["LaunchCreationDisabled", { action: "stop", code: "VENUE_DISABLED" }],
  ["LaunchBuyAdapterNotConfigured", { action: "stop", code: "BUY_UNAVAILABLE" }],
  ["BuyBelowMinimum", { action: "stop", code: "BUY_BELOW_MINIMUM" }],
]);

/** True when the revert is a minimum output check: the launcher's, or the venue adapter's reason string. */
export function isSlippageRevert(revert: MintRevert): boolean {
  if (revert.errorName === "BoughtBelowMinimum") return true;
  return (
    revert.errorName === "Error" &&
    typeof revert.args[0] === "string" &&
    revert.args[0].startsWith(VENUE_SLIPPAGE_REASON)
  );
}

/**
 * The retry class of a revert. A revert that is not listed stops the preparation with
 * `MINT_REVERTED`: an unknown failure is never retried and never guessed at.
 */
export function classifyMintRevert(revert: MintRevert): { action: MintRevertAction; code: TagCoinMintErrorCode } {
  if (isSlippageRevert(revert)) return { action: "refresh", code: "SLIPPAGE" };
  const listed = revert.errorName === null ? undefined : CLASSES.get(revert.errorName);
  return listed ? { ...listed } : { action: "stop", code: "MINT_REVERTED" };
}

/** One line that names the revert: `ErrorName(arg, arg)`, or the raw data when it is unknown. */
export function describeMintRevert(revert: MintRevert): string {
  if (revert.simulation !== undefined) {
    const said = revert.simulation.message ? `, node message "${revert.simulation.message}"` : ", no node message";
    return `a simulated call with status "${revert.simulation.status}" and no revert data${said}`;
  }
  if (revert.errorName === null) {
    return revert.data === "0x" ? "a revert without data" : `unknown revert data ${revert.data}`;
  }
  return `${revert.errorName}(${revert.args.map((arg) => String(arg)).join(", ")})`;
}
