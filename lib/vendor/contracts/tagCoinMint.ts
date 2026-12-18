/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/tagCoinMint.ts
 *   commit: 5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b
 * Changes: relative imports without the ".js" suffix (Turbopack does not map .js
 * to .ts). Nothing else below this header. Imported in t4.ag as
 * "@/lib/vendor/contracts/tagCoinMint" in place of the package entry point.
 */
/**
 * @ethereum-tag-service/contracts/tag-coin-mint
 *
 * Prepares a tag coin mint through the active tag coin launcher: reads the venue's state
 * at one block, mines the client seed, quotes the launch buy, encodes the venue data and
 * the mint envelope, simulates the exact transaction and retries on stale terms.
 * It sends nothing and holds no key.
 *
 * Usage:
 *   import { prepareTagCoinMint } from "@ethereum-tag-service/contracts/tag-coin-mint";
 *   const prepared = await prepareTagCoinMint(publicClient, { etsToken, channel, tagId, minter, ttlSeconds: 600 });
 *   await walletClient.sendTransaction(prepared.transaction);
 */

// biome-ignore lint/performance/noBarrelFile: the package entry point for ./tag-coin-mint
export {
  CLANKER_V5_ADDRESS_SUFFIX,
  CLANKER_V5_VENUE_DATA_ABI,
  CLANKER_V5_VENUE_DATA_LENGTH,
  CLANKER_V5_VENUE_DATA_SCHEMA,
  CLANKER_VENUE_ID,
  type AbortSignalLike,
  type ClankerV5SeedScope,
  type ClankerV5VenueData,
  DEFAULT_MAX_SEED_ATTEMPTS,
  DEFAULT_SEED_CHUNK_SIZE,
  type MinedClankerV5Seed,
  type SeedSearchOptions,
  decodeClankerV5VenueData,
  encodeClankerV5VenueData,
  hasClankerV5Suffix,
  mineClankerV5Seed,
  mineClankerV5SeedAsync,
  nextClientSeed,
  predictClankerV5Coin,
} from "./tag-coin-mint/clankerV5";
export {
  type MintRevert,
  type MintRevertAction,
  TAG_COIN_MINT_ERROR_ABI,
  TagCoinMintError,
  type TagCoinMintErrorCode,
  classifyMintRevert,
  decodeMintRevert,
  describeMintRevert,
  isSlippageRevert,
} from "./tag-coin-mint/errors";
export {
  type ClankerV5LaunchDryRun,
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_MAX_BLOCK_AGE_SECONDS,
  MAX_ATTEMPTS_LIMIT,
  MAX_SEED_ATTEMPTS_LIMIT,
  MAX_TTL_SECONDS,
  MIN_TTL_SECONDS,
  type PrepareClankerV5LaunchParameters,
  type PrepareTagCoinMintParameters,
  type PreparedTagCoinMint,
  type PreparedTerms,
  type TagCoinMintAttempt,
  type TagCoinMintEnvelope,
  type TagCoinMintOptions,
  type TagCoinMintTarget,
  type TagCoinRequest,
  prepareClankerV5Launch,
  prepareTagCoinMint,
  readTagCoinSeedScope,
} from "./tag-coin-mint/prepare";
export {
  BISECT_QUOTE_PRECISION,
  type LaunchBuyQuote,
  type MintCall,
  type MintSimulation,
  type QuoteMethod,
  type SimulationContext,
  simulateMintCall,
} from "./tag-coin-mint/simulate";
