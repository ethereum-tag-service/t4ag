/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/tag-coin-mint/clankerV5.ts
 *   commit: 5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b
 * Changes: relative imports without the ".js" suffix (Turbopack does not map .js to .ts).
 */
import {
  type Address,
  type Hex,
  decodeAbiParameters,
  encodeAbiParameters,
  hexToBytes,
  keccak256,
  size,
  stringToHex,
  toHex,
} from "viem";
import { TagCoinMintError } from "./errors";

/** `ClankerV5Launcher.VENUE_ID`: keccak256("clanker"). */
export const CLANKER_VENUE_ID = keccak256(stringToHex("clanker"));
/** `ClankerV5Launcher.VENUE_DATA_SCHEMA`. */
export const CLANKER_V5_VENUE_DATA_SCHEMA = 5n;
/** `ClankerV5Launcher.VENUE_DATA_LENGTH`: nine words. */
export const CLANKER_V5_VENUE_DATA_LENGTH = 288;
/** The last two bytes the Clanker v5 factory requires of a token address. */
export const CLANKER_V5_ADDRESS_SUFFIX = 0xcccc;
/**
 * Seeds `mineClankerV5Seed` tries before it gives up. One seed in 65,536 fits, so a search
 * needs 65,536 tries on average, and the chance that 4,194,304 tries find none is e^-64.
 */
export const DEFAULT_MAX_SEED_ATTEMPTS = 4_194_304;

/** IClankerV5Launcher.VenueData. `venueData` is `abi.encode` of this tuple. */
export const CLANKER_V5_VENUE_DATA_ABI = [
  {
    type: "tuple",
    components: [
      { name: "clientSeed", type: "bytes32" },
      { name: "expectedCoin", type: "address" },
      { name: "expectedPlatform", type: "address" },
      { name: "expectedConfigVersion", type: "uint64" },
      { name: "expectedQuoteRevision", type: "uint64" },
      { name: "deadline", type: "uint64" },
      { name: "expectedNativeLaunchFee", type: "uint256" },
      { name: "amountIn", type: "uint256" },
      { name: "minAmountOut", type: "uint256" },
    ],
  },
] as const;

export type ClankerV5VenueData = {
  clientSeed: Hex;
  expectedCoin: Address;
  expectedPlatform: Address;
  expectedConfigVersion: bigint;
  expectedQuoteRevision: bigint;
  deadline: bigint;
  expectedNativeLaunchFee: bigint;
  amountIn: bigint;
  minAmountOut: bigint;
};

/** `abi.encode(IClankerV5Launcher.VenueData)`: 288 bytes. */
export function encodeClankerV5VenueData(terms: ClankerV5VenueData): Hex {
  return encodeAbiParameters(CLANKER_V5_VENUE_DATA_ABI, [terms]);
}

/** The inverse of `encodeClankerV5VenueData`. Throws unless `venueData` is 288 bytes. */
export function decodeClankerV5VenueData(venueData: Hex): ClankerV5VenueData {
  if (size(venueData) !== CLANKER_V5_VENUE_DATA_LENGTH) {
    throw new TagCoinMintError(
      "INVALID_INPUT",
      `Clanker v5 venue data is ${CLANKER_V5_VENUE_DATA_LENGTH} bytes. Got ${size(venueData)}.`,
      { length: size(venueData) },
    );
  }
  const [terms] = decodeAbiParameters(CLANKER_V5_VENUE_DATA_ABI, venueData);
  return { ...terms };
}

/** What a coin's address is derived from, apart from the seed. */
export type ClankerV5SeedScope = {
  /** The ClankerV5Launcher: the factory scopes the salt by its caller. */
  launcher: Address;
  /** The factory's token deployer (`previewLaunch`'s `deployer`). */
  deployer: Address;
  /** keccak256 of the token's init code (`previewLaunch`'s `initCodeHash`). */
  initCodeHash: Hex;
  channel: Address;
  minter: Address;
  tagId: bigint;
};

function word(value: Hex | bigint): Uint8Array {
  const bytes = hexToBytes(typeof value === "bigint" ? toHex(value, { size: 32 }) : value);
  const out = new Uint8Array(32);
  out.set(bytes, 32 - bytes.length);
  return out;
}

/** The three preimages of the address derivation, with the seed's 32 bytes at `inner[96..128]`. */
function preimages(scope: ClankerV5SeedScope, seed: Hex) {
  if (size(seed) !== 32) {
    throw new TagCoinMintError("INVALID_INPUT", `A client seed is 32 bytes. Got ${size(seed)}.`, { seed });
  }
  if (size(scope.initCodeHash) !== 32) {
    throw new TagCoinMintError("INVALID_INPUT", `An init code hash is 32 bytes. Got ${size(scope.initCodeHash)}.`);
  }
  // creatorSalt = keccak256(abi.encode(channel, minter, tagId, clientSeed))
  const inner = new Uint8Array(128);
  inner.set(word(scope.channel), 0);
  inner.set(word(scope.minter), 32);
  inner.set(word(scope.tagId), 64);
  inner.set(hexToBytes(seed), 96);
  // scopedSalt = keccak256(abi.encode(launcher, creatorSalt))
  const outer = new Uint8Array(64);
  outer.set(word(scope.launcher), 0);
  // coin = keccak256(0xff ++ deployer ++ scopedSalt ++ initCodeHash)[12:]
  const create2 = new Uint8Array(85);
  create2[0] = 0xff;
  create2.set(hexToBytes(scope.deployer), 1);
  create2.set(hexToBytes(scope.initCodeHash), 53);
  return { inner, outer, create2 };
}

function addressHash(buffers: ReturnType<typeof preimages>): Uint8Array {
  buffers.outer.set(keccak256(buffers.inner, "bytes"), 32);
  buffers.create2.set(keccak256(buffers.outer, "bytes"), 21);
  return keccak256(buffers.create2, "bytes");
}

/** The coin address ClankerV5Launcher deploys for `clientSeed`, computed without a call. Lower case. */
export function predictClankerV5Coin(scope: ClankerV5SeedScope, clientSeed: Hex): Address {
  return toHex(addressHash(preimages(scope, clientSeed)).slice(12, 32));
}

/** True when `coin` ends in the two bytes the Clanker v5 factory requires. */
export function hasClankerV5Suffix(coin: Address): boolean {
  return coin.toLowerCase().endsWith(CLANKER_V5_ADDRESS_SUFFIX.toString(16));
}

/** `seed + 1` as a 256-bit number, wrapping at the top. The seed after `seed` in a search. */
export function nextClientSeed(seed: Hex): Hex {
  if (size(seed) !== 32) {
    throw new TagCoinMintError("INVALID_INPUT", `A client seed is 32 bytes. Got ${size(seed)}.`, { seed });
  }
  const bytes = hexToBytes(seed);
  increment(bytes, 0);
  return toHex(bytes);
}

/** Adds one to the 32-byte big-endian number at `offset`. */
function increment(bytes: Uint8Array, offset: number) {
  for (let index = offset + 31; index >= offset; index -= 1) {
    if (bytes[index] === 0xff) {
      bytes[index] = 0;
    } else {
      bytes[index] += 1;
      return;
    }
  }
}

/**
 * Find a client seed whose coin address ends in 0xcccc.
 *
 * Pure and synchronous: no call, no randomness. It tries `startSeed`, `startSeed + 1`, and
 * so on, so the same scope and start seed always give the same result. One seed in 65,536
 * fits; each try is three keccak256 hashes.
 *
 * @throws TagCoinMintError `SEED_EXHAUSTED` when `maxAttempts` seeds were tried without a fit.
 */
export function mineClankerV5Seed(
  scope: ClankerV5SeedScope,
  startSeed: Hex,
  maxAttempts: number = DEFAULT_MAX_SEED_ATTEMPTS,
): MinedClankerV5Seed {
  const buffers = preimages(scope, startSeed);
  const found = searchSeeds(buffers, 0, maxAttempts);
  if (found) return found;
  throw exhausted(startSeed, maxAttempts);
}

export type MinedClankerV5Seed = { clientSeed: Hex; coin: Address; attempts: number };

/** Tries up to `count` seeds from the one in `buffers`, which it leaves at the next seed to try. */
function searchSeeds(buffers: ReturnType<typeof preimages>, tried: number, count: number): MinedClankerV5Seed | null {
  for (let index = 1; index <= count; index += 1) {
    const hash = addressHash(buffers);
    if (hash[30] === 0xcc && hash[31] === 0xcc) {
      return {
        clientSeed: toHex(buffers.inner.slice(96, 128)),
        coin: toHex(hash.slice(12, 32)),
        attempts: tried + index,
      };
    }
    increment(buffers.inner, 96);
  }
  return null;
}

function exhausted(startSeed: Hex, maxAttempts: number) {
  return new TagCoinMintError(
    "SEED_EXHAUSTED",
    `No client seed gave a coin address ending in 0xcccc in ${maxAttempts} tries from ${startSeed}.`,
    { startSeed, maxAttempts },
  );
}

/** Seeds `mineClankerV5SeedAsync` tries between two yields, unless told otherwise. */
export const DEFAULT_SEED_CHUNK_SIZE = 512;

/** The part of an `AbortSignal` the search reads. */
export type AbortSignalLike = { readonly aborted: boolean };

export type SeedSearchOptions = {
  /** Seeds the search may try. Default 4,194,304. */
  maxAttempts?: number;
  /** Seeds tried between two yields to the event loop. Default 512. */
  chunkSize?: number;
  /** Aborting it ends the search with `ABORTED` at the next yield. */
  signal?: AbortSignalLike;
  /** Called after every chunk that found nothing, with the number of seeds tried so far. */
  onProgress?: (attempts: number) => void;
};

/**
 * `mineClankerV5Seed` in chunks: the same seeds in the same order and the same result, with
 * a yield to the event loop (a zero-delay timer) after every `chunkSize` seeds, so timers,
 * input and rendering run in between. The thread still does the hashing: a chunk of 512
 * seeds holds it for the time 1,536 keccak256 hashes take.
 *
 * @throws TagCoinMintError `SEED_EXHAUSTED` after `maxAttempts` seeds, `ABORTED` when `signal` is aborted.
 */
export async function mineClankerV5SeedAsync(
  scope: ClankerV5SeedScope,
  startSeed: Hex,
  options: SeedSearchOptions = {},
): Promise<MinedClankerV5Seed> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_SEED_ATTEMPTS;
  const chunkSize = options.chunkSize ?? DEFAULT_SEED_CHUNK_SIZE;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) {
    throw new TagCoinMintError("INVALID_INPUT", `chunkSize is not a positive whole number: ${chunkSize}.`);
  }
  const buffers = preimages(scope, startSeed);
  let tried = 0;
  while (tried < maxAttempts) {
    if (options.signal?.aborted) {
      throw new TagCoinMintError("ABORTED", `The seed search was aborted after ${tried} tries.`, { attempts: tried });
    }
    const count = Math.min(chunkSize, maxAttempts - tried);
    const found = searchSeeds(buffers, tried, count);
    if (found) return found;
    tried += count;
    options.onProgress?.(tried);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw exhausted(startSeed, maxAttempts);
}
