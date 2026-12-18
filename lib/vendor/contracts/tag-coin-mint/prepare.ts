/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/tag-coin-mint/prepare.ts
 *   commit: 5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b
 * Changes: relative imports without the ".js" suffix (Turbopack does not map .js to .ts).
 */
import {
  type Abi,
  type Address,
  type Client,
  type Hex,
  type StateOverride,
  encodeFunctionData,
  getAddress,
  isAddress,
  isAddressEqual,
  isHex,
  size,
  toHex,
  zeroAddress,
} from "viem";
import { getBalance, getBlock, readContract } from "viem/actions";
import { ClankerV5LauncherABI, ETSChannelABI, ETSTokenABI, IClankerV5FactoryABI } from "../abis";
import {
  type AbortSignalLike,
  CLANKER_V5_VENUE_DATA_SCHEMA,
  CLANKER_VENUE_ID,
  type ClankerV5SeedScope,
  type ClankerV5VenueData,
  DEFAULT_MAX_SEED_ATTEMPTS,
  encodeClankerV5VenueData,
  mineClankerV5SeedAsync,
  nextClientSeed,
} from "./clankerV5";
import {
  type MintRevert,
  type MintRevertAction,
  TagCoinMintError,
  type TagCoinMintErrorCode,
  classifyMintRevert,
  describeMintRevert,
} from "./errors";
import {
  type LaunchBuyQuote,
  type MintCall,
  type QuoteMethod,
  type SimulationContext,
  isBlockUnavailable,
  quoteLaunchBuy,
  simulateMintCall,
  withBlockLookupRetry,
} from "./simulate";

const tokenAbi = ETSTokenABI as Abi;
const channelAbi = ETSChannelABI as Abi;
const launcherAbi = ClankerV5LauncherABI as Abi;
const factoryAbi = IClankerV5FactoryABI as Abi;

/** Attempts a preparation makes before it throws `RETRIES_EXHAUSTED`, unless told otherwise. */
export const DEFAULT_MAX_ATTEMPTS = 8;
/** The largest `maxAttempts`. */
export const MAX_ATTEMPTS_LIMIT = 64;
/** The largest `maxSeedAttempts`: 2^32. */
export const MAX_SEED_ATTEMPTS_LIMIT = 4_294_967_296;
/**
 * The smallest `ttlSeconds`. A preparation itself takes the seed search (3 seconds on
 * average as measured, and by that rate over 13 seconds in one search of a hundred) and 20 to 60 requests;
 * the caller then signs and the chain includes. A deadline closer than a minute is spent
 * before the transaction lands.
 */
export const MIN_TTL_SECONDS = 60;
/**
 * The largest `ttlSeconds`: one day. The venue has moved its ETH quote revision about once
 * a day, and each move voids every mint prepared before it, so a later deadline binds nothing.
 */
export const MAX_TTL_SECONDS = 86_400;
/**
 * How far a block's timestamp may be from the caller's clock, in seconds, unless told
 * otherwise. Base produces a block every 2 seconds or faster, so a node at the head of the
 * chain serves a block a few seconds old; 30 seconds leaves room for a clock that is off by
 * some seconds and for a short stall of the chain, and is half the smallest ttl.
 */
export const DEFAULT_MAX_BLOCK_AGE_SECONDS = 30;

const MAX_UINT256 = 2n ** 256n - 1n;

/** ITagCoinLauncher.TagCoinRequest: what ETSToken sends the launcher for a mint. */
export type TagCoinRequest = {
  tagId: bigint;
  displayVersion: string;
  machineName: string;
  tagCreator: Address;
  channel: Address;
  minter: Address;
  platform: Address;
};

/** IETSToken.TagCoinMint: the envelope `ETSChannel.mintTagCoin` takes. */
export type TagCoinMintEnvelope = { expectedLauncher: Address; activationNonce: bigint; venueData: Hex };

/** One attempt at preparing a mint, as reported to `onAttempt`. */
export type TagCoinMintAttempt = {
  /** 1 for the first attempt. */
  attempt: number;
  maxAttempts: number;
  /** The block every input of this attempt was read at. */
  blockNumber: bigint;
  /** `prepared`: the mint simulated without a revert. `retry`: another attempt follows. `stopped`: the preparation ends with an error. */
  outcome: "prepared" | "retry" | "stopped";
  /** After a revert or a stop: what the helper does next. */
  action?: MintRevertAction;
  code?: TagCoinMintErrorCode;
  /** One sentence that states what happened. */
  message?: string;
  revert?: MintRevert;
};

export type TagCoinMintOptions = {
  /** Wei to spend on the launch buy. Zero or absent: no buy. */
  amountIn?: bigint;
  /**
   * Largest shortfall against the quote the minter accepts, in basis points (0 to 9,999).
   * Required with a buy: `minAmountOut` is the quote less this share, rounded down.
   */
  slippageBps?: number;
  /** Seconds after the read block's timestamp at which the mint stops being valid. 60 to 86,400. */
  ttlSeconds: number;
  /**
   * How far the timestamp of a block the node serves may be from `now()`, in seconds.
   * From 1 to `ttlSeconds - 1`. Default 30. A block older than this ends the preparation
   * with `NODE_STALE`; one further ahead of the clock ends it with `CLOCK_SKEW`.
   */
  maxBlockAgeSeconds?: number;
  /** The caller's clock: Unix time in seconds. Default `Date.now() / 1000`. */
  now?: () => number;
  /** First seed the search tries. 32 bytes. Default: 32 random bytes from `globalThis.crypto`. */
  startSeed?: Hex;
  /** Seeds one search may try. 1 to 2^32. Default 4,194,304. */
  maxSeedAttempts?: number;
  /** Attempts before `RETRIES_EXHAUSTED`. 1 to 64. Default 8. */
  maxAttempts?: number;
  /** How the launch buy is quoted. Default `auto`: `eth_simulateV1`, or `eth_call` bisection where the node lacks it. */
  quoteMethod?: QuoteMethod | "auto";
  /** Aborting it ends the preparation with `ABORTED`: between attempts, and inside the seed search every 512 seeds. */
  signal?: AbortSignalLike;
  /** Called during a seed search after every 512 seeds that found nothing, with the seeds tried so far. */
  onSeedProgress?: (attempts: number) => void;
  /** Called once per attempt, after it ended. */
  onAttempt?: (attempt: TagCoinMintAttempt) => void;
};

/** What names a mint through a channel. */
export type TagCoinMintTarget = {
  /** The ETSToken proxy. */
  etsToken: Address;
  /** The ETSChannel the mint goes through. */
  channel: Address;
  tagId: bigint;
  /** The account that will send the transaction. It pays the value and receives the coins bought. */
  minter: Address;
};

export type PrepareTagCoinMintParameters = TagCoinMintOptions & TagCoinMintTarget;

export type PrepareClankerV5LaunchParameters = TagCoinMintOptions & {
  /** A ClankerV5Launcher. */
  launcher: Address;
  /** The request ETSToken would send. */
  request: TagCoinRequest;
  /**
   * State overrides sent with every read and simulation: the launcher's code at an address
   * where it is not deployed, a balance for the simulated sender. Only a dry run takes
   * them; a mint prepared for sending is simulated on the chain's own state.
   */
  stateOverride?: StateOverride;
};

/** What a preparation found, whichever contract the simulated call went to. */
export type PreparedTerms = {
  venue: { id: Hex; schemaVersion: bigint; launcher: Address; factory: Address };
  /** The decoded venue data. */
  terms: ClankerV5VenueData;
  /** `abi.encode(terms)`: 288 bytes. */
  venueData: Hex;
  /** The address the coin will have. */
  coin: Address;
  /** Wei the call must carry: the venue's native launch fee plus `amountIn`, exactly. */
  value: bigint;
  /** Last block timestamp at which the mint may execute. */
  deadline: bigint;
  /** The block every input was read at, and its timestamp. */
  blockNumber: bigint;
  blockTimestamp: bigint;
  /** The block whose state the pre-send simulation ran on. Never older than `blockNumber`. */
  simulatedAtBlock: bigint;
  /** The launch buy's quote and the minimum derived from it. Null without a buy. */
  quote: (LaunchBuyQuote & { minAmountOut: bigint; slippageBps: number }) | null;
  /** Seeds the search tried in the attempt that succeeded. Zero when an earlier attempt's seed was kept. */
  seedAttempts: number;
  /** Attempts made, counting the one that succeeded. */
  attempts: number;
};

/** A mint through a channel, ready for the minter to send. */
export type PreparedTagCoinMint = PreparedTerms & {
  tagId: bigint;
  /** The second argument of `ETSChannel.mintTagCoin(tagId, mint)`. */
  mint: TagCoinMintEnvelope;
  /** The call that was simulated on the chain's own state: send exactly this. */
  transaction: MintCall;
};

/**
 * The result of `prepareClankerV5Launch`. It is not a transaction anyone can send: the
 * sender is ETSToken, and the simulation may have run on overridden state. It has no
 * `transaction`, `tagId` or `mint`, so it does not fit where a `PreparedTagCoinMint` is taken.
 */
export type ClankerV5LaunchDryRun = PreparedTerms & {
  dryRun: true;
  /** The call that was simulated: `launcher.launch(request, venueData)` from the launcher's ETSToken. */
  simulatedCall: MintCall;
};

/** What one attempt read about the mint before it turned to the venue. */
type Envelope = {
  launcher: Address;
  request: TagCoinRequest;
  /** The ETSToken the launcher must serve, when the caller named one. */
  etsToken: Address | null;
  /** ETSToken's activation nonce, when the mint goes through ETSToken. */
  activationNonce: bigint | null;
  /** The sender of the simulated call, given the ETSToken the launcher serves. */
  payer: (launcherToken: Address) => Address;
  /** Builds the call for a venue data blob. */
  callFor: (venueData: Hex, value: bigint, payer: Address) => MintCall;
};

type Source = (context: SimulationContext) => Promise<Envelope>;

type MinedSeed = { key: string; clientSeed: Hex; coin: Address };

/** The options after validation, with every default filled in. */
type Settings = {
  amountIn: bigint;
  slippageBps: number;
  ttlSeconds: bigint;
  maxBlockAge: bigint;
  now: () => number;
  startSeed: Hex;
  maxSeedAttempts: number;
  maxAttempts: number;
  quoteMethod: QuoteMethod | "auto";
  signal: AbortSignalLike | undefined;
  onSeedProgress: ((attempts: number) => void) | undefined;
  onAttempt: ((attempt: TagCoinMintAttempt) => void) | undefined;
  stateOverride: StateOverride | undefined;
};

function fail(code: TagCoinMintErrorCode, message: string, details: Record<string, unknown> = {}): never {
  throw new TagCoinMintError(code, message, details);
}

/** A contract read at the attempt's block, with the attempt's state override. */
function reader(client: Client, context: SimulationContext) {
  return <T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) =>
    withBlockLookupRetry(() => readContract(client, { address, abi, functionName, args, ...context })) as Promise<T>;
}

function randomSeed(): Hex {
  const source = (globalThis as { crypto?: { getRandomValues?: (bytes: Uint8Array) => unknown } }).crypto;
  if (typeof source?.getRandomValues !== "function") {
    fail(
      "RANDOMNESS_UNAVAILABLE",
      "This runtime has no globalThis.crypto.getRandomValues. Pass startSeed: 32 random bytes as a hex string.",
    );
  }
  const bytes = new Uint8Array(32);
  source.getRandomValues(bytes);
  return toHex(bytes);
}

function wholeNumber(name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    fail("INVALID_INPUT", `${name} is not a whole number from ${min} to ${max}: ${String(value)}.`);
  }
  return value;
}

function uint256(name: string, value: unknown): bigint {
  if (typeof value !== "bigint" || value < 0n || value > MAX_UINT256) {
    fail("INVALID_INPUT", `${name} is not a bigint from 0 to 2^256 - 1: ${String(value)}.`);
  }
  return value;
}

/** The checksummed form of an address parameter. */
function addressOf(name: string, value: unknown): Address {
  if (typeof value !== "string" || !isAddress(value, { strict: false })) {
    fail("INVALID_INPUT", `${name} is not an address: ${String(value)}.`);
  }
  return getAddress(value);
}

/** Every option checked, before any request. The random start seed is drawn last. */
function validateOptions(options: TagCoinMintOptions, stateOverride?: StateOverride): Settings {
  const amountIn = uint256("amountIn", options.amountIn ?? 0n);
  let slippageBps = 0;
  if (options.slippageBps !== undefined) slippageBps = wholeNumber("slippageBps", options.slippageBps, 0, 9_999);
  else if (amountIn > 0n) fail("INVALID_INPUT", "A launch buy needs slippageBps.");

  const ttlSeconds = wholeNumber("ttlSeconds", options.ttlSeconds, MIN_TTL_SECONDS, MAX_TTL_SECONDS);
  const maxBlockAge = wholeNumber(
    "maxBlockAgeSeconds",
    options.maxBlockAgeSeconds ?? DEFAULT_MAX_BLOCK_AGE_SECONDS,
    1,
    ttlSeconds - 1,
  );
  const maxAttempts = wholeNumber("maxAttempts", options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, 1, MAX_ATTEMPTS_LIMIT);
  const maxSeedAttempts = wholeNumber(
    "maxSeedAttempts",
    options.maxSeedAttempts ?? DEFAULT_MAX_SEED_ATTEMPTS,
    1,
    MAX_SEED_ATTEMPTS_LIMIT,
  );
  const quoteMethod = options.quoteMethod ?? "auto";
  if (quoteMethod !== "auto" && quoteMethod !== "simulate" && quoteMethod !== "bisect") {
    fail("INVALID_INPUT", `quoteMethod is not "auto", "simulate" or "bisect": ${String(quoteMethod)}.`);
  }
  if (options.now !== undefined && typeof options.now !== "function") {
    fail("INVALID_INPUT", "now is not a function.");
  }
  if (options.startSeed !== undefined && (!isHex(options.startSeed) || size(options.startSeed) !== 32)) {
    fail("INVALID_INPUT", `startSeed is not 32 bytes as a hex string: ${String(options.startSeed)}.`);
  }
  return {
    amountIn,
    slippageBps,
    ttlSeconds: BigInt(ttlSeconds),
    maxBlockAge: BigInt(maxBlockAge),
    now: options.now ?? (() => Date.now() / 1000),
    startSeed: options.startSeed ?? randomSeed(),
    maxSeedAttempts,
    maxAttempts,
    quoteMethod,
    signal: options.signal,
    onSeedProgress: options.onSeedProgress,
    onAttempt: options.onAttempt,
    stateOverride,
  };
}

/**
 * Stops unless the block's timestamp is within the tolerance of the caller's clock. The
 * deadline is counted from a block the node served: a node that is behind the chain by
 * more than the ttl would hand out a deadline that has passed, and its own simulation
 * would not show it.
 */
function checkFresh(block: { number: bigint; timestamp: bigint }, settings: Settings) {
  const seconds = settings.now();
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) {
    fail("INVALID_INPUT", `now() did not return a number: ${String(seconds)}.`);
  }
  const age = BigInt(Math.floor(seconds)) - block.timestamp;
  const details = {
    blockNumber: block.number,
    blockTimestamp: block.timestamp,
    now: Math.floor(seconds),
    maxBlockAgeSeconds: Number(settings.maxBlockAge),
  };
  if (age > settings.maxBlockAge) {
    fail(
      "NODE_STALE",
      `Block ${block.number}, the newest the node served, is ${age} seconds old by the local clock. The limit is ${settings.maxBlockAge} seconds.`,
      details,
    );
  }
  if (-age > settings.maxBlockAge) {
    fail(
      "CLOCK_SKEW",
      `Block ${block.number} is ${-age} seconds ahead of the local clock. The limit is ${settings.maxBlockAge} seconds.`,
      details,
    );
  }
}

/**
 * The preparation loop. Each attempt reads everything at one block, mines (or keeps) a
 * seed, quotes the buy, encodes the venue data and simulates the call at a block that is
 * not older than the one it read at.
 */
async function prepare(client: Client, settings: Settings, source: Source) {
  const { amountIn, slippageBps, maxAttempts, stateOverride } = settings;
  const overrides = stateOverride ? { stateOverride } : {};
  let startSeed = settings.startSeed;
  let mined: MinedSeed | undefined;
  let last: { code: TagCoinMintErrorCode; message: string; revert?: MintRevert } | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (settings.signal?.aborted) fail("ABORTED", `The preparation was aborted before attempt ${attempt}.`);
    const block = await getBlock(client);
    const blockNumber = block.number;
    const report = (rest: Omit<TagCoinMintAttempt, "attempt" | "maxAttempts" | "blockNumber">) =>
      settings.onAttempt?.({ attempt, maxAttempts, blockNumber, ...rest });
    const context: SimulationContext = { blockNumber, ...overrides };

    let reverted: MintRevert;
    try {
      checkFresh(block, settings);
      const envelope = await source(context);
      const venue = await readVenue(client, envelope, context);
      checkVenue(venue, amountIn);

      const scope = seedScopeOf(envelope, venue);
      const key = JSON.stringify(scope, (_, value) => (typeof value === "bigint" ? value.toString() : value));
      let seedAttempts = 0;
      if (mined?.key !== key) {
        const found = await mineClankerV5SeedAsync(scope, startSeed, {
          maxAttempts: settings.maxSeedAttempts,
          ...(settings.signal ? { signal: settings.signal } : {}),
          ...(settings.onSeedProgress ? { onProgress: settings.onSeedProgress } : {}),
        });
        const coin = await confirmSeed(client, envelope, found, context);
        mined = { key, clientSeed: found.clientSeed, coin };
        seedAttempts = found.attempts;
      }
      const { clientSeed, coin } = mined;

      const value = venue.nativeLaunchFee + amountIn;
      const payer = envelope.payer(venue.etsToken);
      const balance = await balanceOf(client, payer, context);
      if (balance < value) {
        fail("INSUFFICIENT_BALANCE", `${payer} holds ${balance} wei. The mint's value is ${value} wei.`, {
          account: payer,
          balance,
          value,
        });
      }

      const terms: ClankerV5VenueData = {
        clientSeed,
        expectedCoin: coin,
        expectedPlatform: envelope.request.platform,
        expectedConfigVersion: venue.configVersion,
        expectedQuoteRevision: venue.quoteRevision,
        deadline: block.timestamp + settings.ttlSeconds,
        expectedNativeLaunchFee: venue.nativeLaunchFee,
        amountIn,
        minAmountOut: 0n,
      };
      const callFor = (minAmountOut: bigint) =>
        envelope.callFor(encodeClankerV5VenueData({ ...terms, minAmountOut }), value, payer);

      let quote: PreparedTerms["quote"] = null;
      let quoteRevert: MintRevert | undefined;
      if (amountIn > 0n) {
        const quoted = await quoteLaunchBuy(client, {
          callFor,
          coin,
          launcher: envelope.launcher,
          minter: envelope.request.minter,
          upperBound: venue.launchSupply,
          method: settings.quoteMethod,
          context,
        });
        if (quoted.ok) {
          const minAmountOut = (quoted.quote.amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
          if (minAmountOut < 2n) {
            fail(
              "QUOTE_TOO_SMALL",
              `The buy of ${amountIn} wei is quoted at ${quoted.quote.amountOut} coin units. The minimum output would be ${minAmountOut}.`,
              { amountIn, amountOut: quoted.quote.amountOut, minAmountOut },
            );
          }
          terms.minAmountOut = minAmountOut;
          quote = { ...quoted.quote, minAmountOut, slippageBps };
        } else {
          quoteRevert = quoted.revert;
        }
      }

      if (quoteRevert === undefined) {
        // The exact call, on the state of the newest block the node has now. A node that
        // answers with an older block than it served before is not followed back: the
        // simulation then runs at the read block. The block is checked against the clock
        // again, because the seed search and the quote took time.
        const newest = await getBlock(client);
        const simulationBlock = newest.number >= blockNumber ? newest : block;
        checkFresh(simulationBlock, settings);
        const simulatedCall = callFor(terms.minAmountOut);
        const simulated = await simulateMintCall(client, simulatedCall, {
          blockNumber: simulationBlock.number,
          ...overrides,
        });
        if (simulated.ok) {
          report({ outcome: "prepared" });
          const prepared: PreparedTerms = {
            venue: {
              id: venue.id,
              schemaVersion: venue.schemaVersion,
              launcher: envelope.launcher,
              factory: venue.factory,
            },
            terms,
            venueData: encodeClankerV5VenueData(terms),
            coin,
            value,
            deadline: terms.deadline,
            blockNumber,
            blockTimestamp: block.timestamp,
            simulatedAtBlock: simulationBlock.number,
            quote,
            seedAttempts,
            attempts: attempt,
          };
          return { prepared, envelope, simulatedCall };
        }
        reverted = simulated.revert;
      } else {
        reverted = quoteRevert;
      }
    } catch (error) {
      if (error instanceof TagCoinMintError) {
        report({ outcome: "stopped", action: "stop", code: error.code, message: error.message });
        throw error;
      }
      // The node kept answering that it does not have the attempt's block: read at a newer one.
      if (!isBlockUnavailable(error)) throw error;
      const message = `The node did not serve block ${blockNumber}.`;
      last = { code: "BLOCK_UNAVAILABLE", message };
      report({
        outcome: attempt === maxAttempts ? "stopped" : "retry",
        action: "refresh",
        code: "BLOCK_UNAVAILABLE",
        message,
      });
      continue;
    }

    const { action, code } = classifyMintRevert(reverted);
    const message = `The simulated mint reverted: ${describeMintRevert(reverted)}.`;
    if (action === "stop") {
      report({ outcome: "stopped", action, code, message, revert: reverted });
      throw new TagCoinMintError(code, message, {}, reverted);
    }
    if (action === "remine" && mined) {
      startSeed = nextClientSeed(mined.clientSeed);
      mined = undefined;
    }
    last = { code, message, revert: reverted };
    report({ outcome: attempt === maxAttempts ? "stopped" : "retry", action, code, message, revert: reverted });
  }

  throw new TagCoinMintError(
    "RETRIES_EXHAUSTED",
    `The mint was not prepared in ${maxAttempts} attempts. ${last?.message ?? ""}`.trim(),
    { maxAttempts, lastCode: last?.code },
    last?.revert,
  );
}

type VenueState = Awaited<ReturnType<typeof readVenue>>;

function seedScopeOf(envelope: Envelope, venue: VenueState): ClankerV5SeedScope {
  return {
    launcher: envelope.launcher,
    deployer: venue.deployer,
    initCodeHash: venue.initCodeHash,
    channel: envelope.request.channel,
    minter: envelope.request.minter,
    tagId: envelope.request.tagId,
  };
}

/** Venue dispatch, then every venue input, all at the attempt's block. */
async function readVenue(client: Client, envelope: Envelope, context: SimulationContext) {
  const launcher = envelope.launcher;
  const read = reader(client, context);

  const [id, schemaVersion] = await read<readonly [Hex, bigint]>(launcher, launcherAbi, "venue");
  if (id !== CLANKER_VENUE_ID || schemaVersion !== CLANKER_V5_VENUE_DATA_SCHEMA) {
    fail(
      "UNKNOWN_VENUE",
      `Launcher ${launcher} reports venue ${id}, schema ${schemaVersion}. This helper encodes venue ${CLANKER_VENUE_ID}, schema ${CLANKER_V5_VENUE_DATA_SCHEMA}.`,
      { launcher, id, schemaVersion },
    );
  }

  const [etsToken, factory, minimumBuyAmount, preview] = await Promise.all([
    read<Address>(launcher, launcherAbi, "etsToken"),
    read<Address>(launcher, launcherAbi, "factory"),
    read<bigint>(launcher, launcherAbi, "minimumBuyAmount"),
    read<readonly [Address, boolean, Address, Hex]>(launcher, launcherAbi, "previewLaunch", [
      envelope.request,
      toHex(0n, { size: 32 }),
    ]),
  ]);
  if (envelope.etsToken !== null && !isAddressEqual(etsToken, envelope.etsToken)) {
    fail("LAUNCHER_TOKEN_MISMATCH", `Launcher ${launcher} serves ETSToken ${etsToken}, not ${envelope.etsToken}.`, {
      launcher,
      launcherToken: etsToken,
      etsToken: envelope.etsToken,
    });
  }
  const [configVersion, quoteRevision, nativeLaunchFee, launchBuyAdapter, launchCreationEnabled, launchSupply] =
    await Promise.all([
      read<bigint>(factory, factoryAbi, "configVersion"),
      read<bigint>(factory, factoryAbi, "quoteRevision", [zeroAddress]),
      read<bigint>(factory, factoryAbi, "nativeLaunchFee"),
      read<Address>(factory, factoryAbi, "launchBuyAdapter"),
      read<boolean>(factory, factoryAbi, "launchCreationEnabled"),
      read<bigint>(factory, factoryAbi, "launchSupply"),
    ]);

  return {
    id,
    schemaVersion,
    launcher,
    etsToken,
    factory,
    minimumBuyAmount,
    deployer: preview[2],
    initCodeHash: preview[3],
    configVersion: BigInt(configVersion),
    quoteRevision: BigInt(quoteRevision),
    nativeLaunchFee,
    launchBuyAdapter,
    launchCreationEnabled,
    launchSupply,
  };
}

/** The states in which no retry helps. */
function checkVenue(venue: VenueState, amountIn: bigint) {
  if (!venue.launchCreationEnabled) {
    fail("VENUE_DISABLED", `Launch creation is disabled at the Clanker v5 factory ${venue.factory}.`, {
      factory: venue.factory,
    });
  }
  if (amountIn === 0n) return;
  if (isAddressEqual(venue.launchBuyAdapter, zeroAddress)) {
    fail("BUY_UNAVAILABLE", `The Clanker v5 factory ${venue.factory} has no launch buy adapter. A mint cannot buy.`, {
      factory: venue.factory,
    });
  }
  if (amountIn < venue.minimumBuyAmount) {
    fail(
      "BUY_BELOW_MINIMUM",
      `amountIn is ${amountIn} wei. The smallest launch buy is ${venue.minimumBuyAmount} wei.`,
      {
        amountIn,
        minimumBuyAmount: venue.minimumBuyAmount,
      },
    );
  }
}

/** The launcher must predict the mined address and report the suffix. Returns the address as the launcher gives it. */
async function confirmSeed(
  client: Client,
  envelope: Envelope,
  found: { clientSeed: Hex; coin: Address },
  context: SimulationContext,
): Promise<Address> {
  const [coin, hasVenueSuffix] = await reader(client, context)<readonly [Address, boolean, Address, Hex]>(
    envelope.launcher,
    launcherAbi,
    "previewLaunch",
    [envelope.request, found.clientSeed],
  );
  if (!isAddressEqual(coin, found.coin) || !hasVenueSuffix) {
    fail(
      "SEED_PREVIEW_MISMATCH",
      `For seed ${found.clientSeed} the launcher predicts ${coin} (venue suffix: ${hasVenueSuffix}). The address computed off-chain is ${found.coin}.`,
      { clientSeed: found.clientSeed, predicted: coin, computed: found.coin, hasVenueSuffix },
    );
  }
  return coin;
}

async function balanceOf(client: Client, account: Address, context: SimulationContext): Promise<bigint> {
  const overridden = context.stateOverride?.find((entry) => isAddressEqual(entry.address, account))?.balance;
  if (overridden !== undefined) return overridden;
  return withBlockLookupRetry(() =>
    getBalance(client, { address: account, ...(context.blockNumber ? { blockNumber: context.blockNumber } : {}) }),
  );
}

function validateTarget(target: TagCoinMintTarget): TagCoinMintTarget {
  return {
    etsToken: addressOf("etsToken", target.etsToken),
    channel: addressOf("channel", target.channel),
    minter: addressOf("minter", target.minter),
    tagId: uint256("tagId", target.tagId),
  };
}

/** What a mint through a channel reads from ETSToken and the channel, at the context's block. */
function channelSource(client: Client, target: TagCoinMintTarget): Source {
  const { etsToken, channel, tagId, minter } = target;
  return async (context) => {
    const read = reader(client, context);
    const [launcher, nonce, tag, exists, platform, tokenPaused, channelPaused] = await Promise.all([
      read<Address>(etsToken, tokenAbi, "tagCoinLauncher"),
      read<bigint>(etsToken, tokenAbi, "tagCoinLauncherNonce"),
      read<{ displayVersion: string; machineName: string; coinAddress: Address; creator: Address }>(
        etsToken,
        tokenAbi,
        "getTagById",
        [tagId],
      ),
      read<boolean>(etsToken, tokenAbi, "tagExistsById", [tagId]),
      read<Address>(etsToken, tokenAbi, "getPlatformAddress"),
      read<boolean>(etsToken, tokenAbi, "paused"),
      read<boolean>(channel, channelAbi, "paused"),
    ]);

    if (!exists) fail("TAG_NOT_FOUND", `ETSToken ${etsToken} has no tag with ID ${tagId}.`, { etsToken, tagId });
    if (!isAddressEqual(tag.coinAddress, zeroAddress)) {
      fail("TAG_HAS_COIN", `Tag ${tagId} has a coin: ${tag.coinAddress}.`, { tagId, coin: tag.coinAddress });
    }
    if (isAddressEqual(launcher, zeroAddress)) {
      fail("MINTING_DISABLED", `ETSToken ${etsToken} has no active tag coin launcher. Coin minting is off.`, {
        etsToken,
      });
    }
    if (tokenPaused) fail("PAUSED", `ETSToken ${etsToken} is paused.`, { paused: etsToken });
    if (channelPaused) fail("PAUSED", `Channel ${channel} is paused.`, { paused: channel });

    const activationNonce = BigInt(nonce);
    return {
      launcher,
      etsToken,
      activationNonce,
      payer: () => minter,
      request: {
        tagId,
        displayVersion: tag.displayVersion,
        machineName: tag.machineName,
        tagCreator: tag.creator,
        channel,
        minter,
        platform,
      },
      callFor: (venueData, value, payer) => ({
        account: payer,
        to: channel,
        value,
        data: encodeFunctionData({
          abi: channelAbi,
          functionName: "mintTagCoin",
          args: [tagId, { expectedLauncher: launcher, activationNonce, venueData }],
        }),
      }),
    };
  };
}

/**
 * Prepare a tag coin mint through a channel: `ETSChannel.mintTagCoin(tagId, mint)`.
 *
 * Reads ETSToken's active launcher and activation nonce, the tag, the platform address and
 * both pause flags, then the venue's state, all at one block. Picks the encoder by the
 * launcher's `venue()`. Mines a client seed, quotes the launch buy, encodes the venue data
 * and the mint envelope, and simulates the exact transaction from the minter on the
 * chain's own state. Retries by the classes `classifyMintRevert` names, up to `maxAttempts`.
 *
 * It sends nothing and holds no key. The caller sends `transaction` (or passes `tagId`,
 * `mint` and `value` to its own contract write) from `minter`.
 *
 * @throws TagCoinMintError with a `code`. Transport failures are thrown as they came.
 */
export async function prepareTagCoinMint(
  client: Client,
  parameters: PrepareTagCoinMintParameters,
): Promise<PreparedTagCoinMint> {
  const target = validateTarget(parameters);
  if ((parameters as { stateOverride?: unknown }).stateOverride !== undefined) {
    fail(
      "INVALID_INPUT",
      "prepareTagCoinMint takes no stateOverride: its result is for sending. Dry runs go through prepareClankerV5Launch.",
    );
  }
  const settings = validateOptions(parameters);
  const { prepared, envelope, simulatedCall } = await prepare(client, settings, channelSource(client, target));
  return {
    ...prepared,
    tagId: target.tagId,
    mint: {
      expectedLauncher: envelope.launcher,
      activationNonce: envelope.activationNonce ?? 0n,
      venueData: prepared.venueData,
    },
    transaction: simulatedCall,
  };
}

/**
 * What the coin address of a mint through a channel is derived from, read at the latest
 * block: the input of `mineClankerV5Seed`. For searching a seed away from the main thread
 * before `prepareTagCoinMint`, which then takes the seed found as `startSeed`.
 *
 * @throws TagCoinMintError as `prepareTagCoinMint` does for a mint that cannot be prepared.
 */
export async function readTagCoinSeedScope(client: Client, target: TagCoinMintTarget): Promise<ClankerV5SeedScope> {
  const validated = validateTarget(target);
  const block = await getBlock(client);
  const context = { blockNumber: block.number };
  const envelope = await channelSource(client, validated)(context);
  return seedScopeOf(envelope, await readVenue(client, envelope, context));
}

/**
 * Dry-run `ClankerV5Launcher.launch(request, venueData)` as called by the launcher's
 * ETSToken, without going through ETSToken: for a launcher that is not active on an
 * ETSToken, or not deployed (its code placed with `stateOverride`).
 *
 * The same reads, seed search, quote, encoding and retries as `prepareTagCoinMint`, for a
 * request the caller supplies. The simulated sender is the launcher's `etsToken()`; with a
 * non-zero value that address needs a balance, which on a live network means a
 * `stateOverride` entry for it. The result is not a transaction anyone can send.
 */
export async function prepareClankerV5Launch(
  client: Client,
  parameters: PrepareClankerV5LaunchParameters,
): Promise<ClankerV5LaunchDryRun> {
  const launcher = addressOf("launcher", parameters.launcher);
  if (typeof parameters.request !== "object" || parameters.request === null) {
    fail("INVALID_INPUT", "request is not an object.");
  }
  for (const name of ["displayVersion", "machineName"] as const) {
    if (typeof parameters.request[name] !== "string") fail("INVALID_INPUT", `request.${name} is not a string.`);
  }
  const request: TagCoinRequest = {
    tagId: uint256("request.tagId", parameters.request.tagId),
    displayVersion: parameters.request.displayVersion,
    machineName: parameters.request.machineName,
    tagCreator: addressOf("request.tagCreator", parameters.request.tagCreator),
    channel: addressOf("request.channel", parameters.request.channel),
    minter: addressOf("request.minter", parameters.request.minter),
    platform: addressOf("request.platform", parameters.request.platform),
  };
  if (parameters.stateOverride !== undefined && !Array.isArray(parameters.stateOverride)) {
    fail("INVALID_INPUT", "stateOverride is not an array.");
  }
  const settings = validateOptions(parameters, parameters.stateOverride);
  const source: Source = async () => {
    return {
      launcher,
      etsToken: null,
      activationNonce: null,
      payer: (launcherToken) => launcherToken,
      request,
      callFor: (venueData, value, payer) => ({
        account: payer,
        to: launcher,
        value,
        data: encodeFunctionData({ abi: launcherAbi, functionName: "launch", args: [request, venueData] }),
      }),
    };
  };
  const { prepared, simulatedCall } = await prepare(client, settings, source);
  return { ...prepared, dryRun: true, simulatedCall };
}
