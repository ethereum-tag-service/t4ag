/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/tag-coin-mint/simulate.ts
 *   commit: 5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b
 * Changes: relative imports without the ".js" suffix (Turbopack does not map .js to .ts).
 */
import {
  type Address,
  BaseError,
  type Client,
  type Hex,
  type StateOverride,
  hexToBigInt,
  isAddressEqual,
  isHex,
  keccak256,
  slice,
  stringToHex,
} from "viem";
import { call, simulateBlocks } from "viem/actions";
import { type MintRevert, TagCoinMintError, decodeMintRevert, isSlippageRevert } from "./errors";

/** One mint as an `eth_call`: the sender, the contract, the calldata and the value. */
export type MintCall = { account: Address; to: Address; data: Hex; value: bigint };

export type MintSimulation = { ok: true } | { ok: false; revert: MintRevert };

/** Where a simulation runs: at a block number, or at the latest block when none is given. */
export type SimulationContext = { blockNumber?: bigint; stateOverride?: StateOverride };

/** How a launch buy was quoted. See `quoteLaunchBuy`. */
export type QuoteMethod = "simulate" | "bisect";

export type LaunchBuyQuote = {
  /** Coin units the buy delivers to the minter at the quoted block. With `bisect`, a lower bound. */
  amountOut: bigint;
  method: QuoteMethod;
};

/** With `bisect`, the quote is at most this fraction (one part in a million) below the true output. */
export const BISECT_QUOTE_PRECISION = 1_000_000n;

const TRANSFER_TOPIC = keccak256(stringToHex("Transfer(address,address,uint256)"));

/** Waits between tries of a request the node answered with "block not found", in milliseconds. */
const BLOCK_LOOKUP_DELAYS = [150, 300, 600];

/**
 * True when the node answered that it does not have the block asked for. An endpoint that
 * spreads requests over several nodes gives this answer for the newest block when the
 * request lands on a node that is a block behind.
 */
export function isBlockUnavailable(error: unknown): boolean {
  if (!(error instanceof BaseError)) return false;
  const match = error.walk((cause) => {
    const candidate = cause as { message?: unknown; details?: unknown };
    return [candidate.message, candidate.details].some(
      (text) => typeof text === "string" && /(block|header) not found|unknown block/i.test(text),
    );
  });
  return match !== null;
}

/** Runs a request pinned to a block, again after a short wait while the node does not have the block. */
export async function withBlockLookupRetry<T>(request: () => Promise<T>): Promise<T> {
  for (const delay of BLOCK_LOOKUP_DELAYS) {
    try {
      return await request();
    } catch (error) {
      if (!isBlockUnavailable(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return request();
}

/** The revert data of a failed `eth_call`, or null when the failure is not a revert. */
function revertDataOf(error: unknown): Hex | null {
  if (!(error instanceof BaseError)) return null;
  let sawRevert = false;
  let found: Hex | null = null;
  error.walk((cause) => {
    const candidate = cause as { data?: unknown; message?: unknown; details?: unknown; name?: unknown };
    const data =
      typeof candidate.data === "object" && candidate.data !== null
        ? (candidate.data as { data?: unknown }).data
        : candidate.data;
    if (found === null && isHex(data)) found = data;
    for (const text of [candidate.name, candidate.message, candidate.details]) {
      if (typeof text === "string" && /revert/i.test(text)) sawRevert = true;
    }
    return false;
  });
  if (found !== null) return found;
  return sawRevert ? "0x" : null;
}

/**
 * Run one mint as an `eth_call`. A revert is returned decoded; any other failure (the
 * transport, a sender without the funds) is thrown as it came.
 */
export async function simulateMintCall(
  client: Client,
  mintCall: MintCall,
  context: SimulationContext = {},
): Promise<MintSimulation> {
  try {
    await withBlockLookupRetry(() =>
      call(client, {
        account: mintCall.account,
        to: mintCall.to,
        data: mintCall.data,
        value: mintCall.value,
        ...(context.blockNumber === undefined ? {} : { blockNumber: context.blockNumber }),
        ...(context.stateOverride === undefined ? {} : { stateOverride: context.stateOverride }),
      }),
    );
    return { ok: true };
  } catch (error) {
    const data = revertDataOf(error);
    if (data === null) throw error;
    return { ok: false, revert: decodeMintRevert(data) };
  }
}

/** True when the node answered that it does not have the method. */
function isMethodUnavailable(error: unknown): boolean {
  if (!(error instanceof BaseError)) return false;
  const match = error.walk((cause) => {
    const candidate = cause as { code?: unknown; message?: unknown; details?: unknown };
    if (candidate.code === -32601 || candidate.code === -32004) return true;
    return [candidate.message, candidate.details].some(
      (text) =>
        typeof text === "string" &&
        /eth_simulateV1/.test(text) &&
        /not (found|supported|available|implemented)|unsupported|does not exist/i.test(text),
    );
  });
  return match !== null;
}

export type QuoteParameters = {
  /** The mint call for a given minimum output. The quote probes it with several minimums. */
  callFor: (minAmountOut: bigint) => MintCall;
  /** The predicted coin. */
  coin: Address;
  /** The launcher: it receives the coins bought and passes them on. */
  launcher: Address;
  /** The minter: the recipient of the coins. */
  minter: Address;
  /** A number of coin units no buy can exceed: the factory's launch supply. */
  upperBound: bigint;
  /** `auto` tries `simulate` and falls back to `bisect` when the node has no `eth_simulateV1`. */
  method: QuoteMethod | "auto";
  context: SimulationContext;
};

/**
 * What the launch buy of a mint would deliver to the minter.
 *
 * `simulate` runs the mint once with `eth_simulateV1` and reads the coin's `Transfer` from
 * the launcher to the minter out of the logs: one request, exact.
 *
 * `bisect` needs only `eth_call`: it runs the mint with different minimum outputs and
 * narrows down the largest one that does not revert, to one part in a million. About 30
 * requests; the result is a lower bound.
 *
 * Both run the same call the mint transaction makes. A revert other than a minimum
 * output check is returned for the caller to classify.
 */
export async function quoteLaunchBuy(
  client: Client,
  parameters: QuoteParameters,
): Promise<{ ok: true; quote: LaunchBuyQuote } | { ok: false; revert: MintRevert }> {
  if (parameters.method !== "bisect") {
    try {
      return await quoteBySimulation(client, parameters);
    } catch (error) {
      if (parameters.method === "simulate" || !isMethodUnavailable(error)) throw error;
    }
  }
  return quoteByBisection(client, parameters);
}

/** The innermost message of the error a simulated call carries, when it carries one. */
function nodeMessageOf(error: unknown): string | undefined {
  let message: string | undefined;
  type Level = { reason?: unknown; details?: unknown; shortMessage?: unknown; message?: unknown; cause?: unknown };
  let current = error as Level | undefined;
  for (let depth = 0; depth < 10 && typeof current === "object" && current !== null; depth += 1) {
    const text = [current.reason, current.details, current.shortMessage, current.message].find(
      (candidate) => typeof candidate === "string" && candidate.length > 0,
    );
    if (typeof text === "string") message = text.split("\n")[0];
    current = current.cause as Level | undefined;
  }
  return message;
}

async function quoteBySimulation(client: Client, parameters: QuoteParameters) {
  const { coin, launcher, minter, context } = parameters;
  const mintCall = parameters.callFor(1n);
  const [block] = await withBlockLookupRetry(() =>
    simulateBlocks(client, {
      ...(context.blockNumber === undefined ? {} : { blockNumber: context.blockNumber }),
      blocks: [
        {
          calls: [{ account: mintCall.account, to: mintCall.to, data: mintCall.data, value: mintCall.value }],
          ...(context.stateOverride === undefined ? {} : { stateOverrides: context.stateOverride }),
        },
      ],
    }),
  );
  const result = block.calls[0] as {
    status: string;
    data?: Hex;
    error?: unknown;
    logs?: { address: Address; topics: Hex[]; data: Hex }[];
  };
  if (result.status !== "success") {
    if (isHex(result.data) && result.data !== "0x")
      return { ok: false as const, revert: decodeMintRevert(result.data) };
    // No revert data: say what the node reported, not that the call reverted without data.
    const message = nodeMessageOf(result.error);
    const simulation = { status: String(result.status), ...(message === undefined ? {} : { message }) };
    return { ok: false as const, revert: { ...decodeMintRevert("0x"), simulation } };
  }

  let amountOut = 0n;
  for (const log of result.logs ?? []) {
    if (!isAddressEqual(log.address, coin) || log.topics.length !== 3 || log.topics[0] !== TRANSFER_TOPIC) continue;
    const from = slice(log.topics[1], 12);
    const to = slice(log.topics[2], 12);
    if (isAddressEqual(from, launcher) && isAddressEqual(to, minter)) amountOut += hexToBigInt(log.data);
  }
  if (amountOut === 0n) {
    throw new TagCoinMintError(
      "QUOTE_UNAVAILABLE",
      `The simulated mint logged no transfer of coin ${coin} from the launcher to ${minter}.`,
      { coin, launcher, minter },
    );
  }
  return { ok: true as const, quote: { amountOut, method: "simulate" as const } };
}

function bitLength(value: bigint): number {
  return value.toString(2).length;
}

async function quoteByBisection(client: Client, parameters: QuoteParameters) {
  const { context } = parameters;
  const probe = (minAmountOut: bigint) => simulateMintCall(client, parameters.callFor(minAmountOut), context);

  const first = await probe(1n);
  if (!first.ok) return { ok: false as const, revert: first.revert };

  // `low` passes; `high` is taken to fail: no buy delivers more than the whole supply.
  let low = 1n;
  let high = parameters.upperBound + 1n;
  while (high - low > 1n && (high - low) * BISECT_QUOTE_PRECISION > low) {
    // Halve the bit length while the bounds are orders of magnitude apart, then the interval.
    let middle = (low + high) / 2n;
    if (bitLength(high) - bitLength(low) > 1) {
      const power = 1n << BigInt(Math.floor((bitLength(low) + bitLength(high)) / 2));
      if (power > low && power < high) middle = power;
    }
    const result = await probe(middle);
    if (result.ok) {
      low = middle;
    } else if (isSlippageRevert(result.revert)) {
      high = middle;
    } else {
      return { ok: false as const, revert: result.revert };
    }
  }
  return { ok: true as const, quote: { amountOut: low, method: "bisect" as const } };
}
