import { describe, expect, it, vi } from "vitest";
import {
  type ContractRead,
  type ContractWrite,
  MINT_TTL_SECONDS,
  type MintDeps,
  MintFlowError,
  type MintProgress,
  type MintReceipt,
  buildMintDeps,
  functionCalls,
  isNotConfirmedYet,
  mintErrorMessage,
  mintSteps,
  runMint,
  tagInput,
} from "../lib/mint-plan";
import { ETSChannelABI, ETSTokenABI } from "../lib/vendor/contracts/abis";
import { type PreparedTagCoinMint, TagCoinMintError } from "../lib/vendor/contracts/tagCoinMint";

const CREATE_HASH = "0x1111111111111111111111111111111111111111111111111111111111111111";
const MINT_HASH = "0x2222222222222222222222222222222222222222222222222222222222222222";
const COIN = "0x57e60d6221d1b9c185021dd53e5027c1abd6cccc";
const RECEIPT_BLOCK = BigInt(73_207_900);

function prepared(tagId: bigint): PreparedTagCoinMint {
  return { tagId, coin: COIN, value: BigInt(0) } as unknown as PreparedTagCoinMint;
}

function receipt(status: MintReceipt["status"]): MintReceipt {
  return { status, blockNumber: RECEIPT_BLOCK };
}

/** viem's error when a receipt is not in by the timeout, as far as the form can tell it apart. */
function receiptTimeout(): Error {
  const err = new Error("Timed out while waiting for transaction to be confirmed.");
  err.name = "WaitForTransactionReceiptTimeoutError";
  return err;
}

/** Deps for a tag whose onchain ID reads as `ids` in turn (0: no tag). */
function deps(ids: bigint[], overrides: Partial<MintDeps> = {}) {
  const reads = [...ids];
  const progress: MintProgress[] = [];
  const base: MintDeps = {
    readTagId: vi.fn(async (_blockNumber?: bigint) => reads.shift() ?? BigInt(0)),
    createTag: vi.fn(async () => CREATE_HASH as `0x${string}`),
    waitForReceipt: vi.fn(async () => receipt("success")),
    prepare: vi.fn(async (tagId: bigint) => prepared(tagId)),
    sendMint: vi.fn(async () => MINT_HASH as `0x${string}`),
    onProgress: (p) => progress.push(p),
  };
  return { deps: { ...base, ...overrides }, progress };
}

describe("mintSteps and calls", () => {
  it("a tag nobody has used takes create then mint; an existing tag takes mint", () => {
    expect(mintSteps(BigInt(0))).toEqual(["create", "mint"]);
    expect(mintSteps(BigInt(8))).toEqual(["mint"]);
  });

  it("passes the tag with its # (getTagIdByString needs it)", () => {
    expect(tagInput("erc20")).toBe("#erc20");
  });

  it("names the calls for the About to call panel", () => {
    expect(functionCalls("erc20", false, null)).toEqual([
      'getOrCreateTagIds(["#erc20"])',
      "mintTagCoin(<new tag ID>, mint)",
    ]);
    expect(functionCalls("erc20", true, "8")).toEqual(["mintTagCoin(8, mint)"]);
    // Created by this form, its ID not read yet.
    expect(functionCalls("erc20", true, null)).toEqual(["mintTagCoin(<tag ID>, mint)"]);
  });
});

describe("runMint", () => {
  it("existing tag: one transaction, prepared for the onchain ID", async () => {
    const { deps: d, progress } = deps([BigInt(8)]);
    const result = await runMint(d);

    expect(d.createTag).not.toHaveBeenCalled();
    expect(d.prepare).toHaveBeenCalledWith(BigInt(8));
    expect(d.sendMint).toHaveBeenCalledWith(prepared(BigInt(8)));
    expect(result).toEqual({ tagId: BigInt(8), createHash: null, mintHash: MINT_HASH, coin: COIN });
    expect(progress.map((p) => [p.step, p.stepNumber, p.stepCount])).toEqual([
      ["prepare", 1, 1],
      ["mint", 1, 1],
      ["mint", 1, 1],
    ]);
  });

  it("new tag: creates it, reads the new ID from chain, then mints it as step 2 of 2", async () => {
    const { deps: d, progress } = deps([BigInt(0), BigInt(9)]);
    const result = await runMint(d);

    expect(d.createTag).toHaveBeenCalledTimes(1);
    expect(d.waitForReceipt).toHaveBeenNthCalledWith(1, CREATE_HASH);
    // The first read is at the latest block, the second at the creation's receipt block.
    expect(d.readTagId).toHaveBeenNthCalledWith(1);
    expect(d.readTagId).toHaveBeenNthCalledWith(2, RECEIPT_BLOCK);
    expect(d.prepare).toHaveBeenCalledWith(BigInt(9));
    expect(result).toMatchObject({ tagId: BigInt(9), createHash: CREATE_HASH, mintHash: MINT_HASH });
    expect(progress).toEqual([
      { step: "create", stepNumber: 1, stepCount: 2, waiting: "wallet" },
      { step: "create", stepNumber: 1, stepCount: 2, waiting: "chain", hash: CREATE_HASH },
      { step: "prepare", stepNumber: 2, stepCount: 2 },
      { step: "mint", stepNumber: 2, stepCount: 2, waiting: "wallet" },
      { step: "mint", stepNumber: 2, stepCount: 2, waiting: "chain", hash: MINT_HASH },
    ]);
  });

  it("a reverted creation stops before any preparation", async () => {
    const { deps: d } = deps([BigInt(0)], { waitForReceipt: vi.fn(async () => receipt("reverted")) });
    const err = await runMint(d).catch((e) => e);

    expect(err).toBeInstanceOf(MintFlowError);
    expect(err).toMatchObject({ step: "create", createHash: CREATE_HASH, tagId: null, tagCreated: false });
    expect(d.prepare).not.toHaveBeenCalled();
  });

  it("a preparation that stops keeps the creation hash, so a retry mints only", async () => {
    const stop = new TagCoinMintError("PAUSED", "Channel 0x7a is paused.");
    const { deps: d } = deps([BigInt(0), BigInt(9)], { prepare: vi.fn(async () => Promise.reject(stop)) });
    const err = await runMint(d).catch((e) => e);
    expect(err).toMatchObject({ step: "prepare", createHash: CREATE_HASH, tagId: BigInt(9), cause: stop });
    expect(err.tagCreated).toBe(true);

    // Retry: the chain now has the tag, so no second creation.
    const retry = deps([BigInt(9)]);
    await runMint(retry.deps);
    expect(retry.deps.createTag).not.toHaveBeenCalled();
  });

  it("a reverted mint is a mint-step failure", async () => {
    const receipts = [receipt("success"), receipt("reverted")];
    let call = 0;
    const { deps: d } = deps([BigInt(0), BigInt(9)], { waitForReceipt: vi.fn(async () => receipts[call++]) });
    await expect(runMint(d)).rejects.toMatchObject({ step: "mint", createHash: CREATE_HASH, tagId: BigInt(9) });
  });

  it("a creation that confirmed but whose ID read throws is a post-create failure: tag created, ID unknown", async () => {
    const reads = vi
      .fn<(blockNumber?: bigint) => Promise<bigint>>()
      .mockResolvedValueOnce(BigInt(0))
      .mockRejectedValueOnce(new Error("header not found"));
    const { deps: d } = deps([], { readTagId: reads });
    const err = await runMint(d).catch((e) => e);

    expect(err).toMatchObject({ step: "create", createHash: CREATE_HASH, tagCreated: true, tagId: null });
    expect(d.prepare).not.toHaveBeenCalled();
    expect(mintErrorMessage(err, "erc20")).toBe(
      "The transaction that creates #erc20 confirmed. Its tag ID could not be read yet (header not found).",
    );
  });

  it("a creation that confirmed but whose ID reads 0 is a post-create failure too", async () => {
    const { deps: d } = deps([BigInt(0), BigInt(0)]);
    const err = await runMint(d).catch((e) => e);

    expect(err).toMatchObject({ step: "create", tagCreated: true, tagId: null });
    expect(mintErrorMessage(err, "erc20")).toBe(
      "The transaction that creates #erc20 confirmed. Its tag ID could not be read yet (The tag ID read as 0.).",
    );
  });

  it("a creation receipt that times out is not confirmed yet, not a failure", async () => {
    const { deps: d } = deps([BigInt(0)], { waitForReceipt: vi.fn(async () => Promise.reject(receiptTimeout())) });
    const err = await runMint(d).catch((e) => e);

    expect(err).toMatchObject({ step: "create", createHash: CREATE_HASH, tagCreated: false });
    expect(isNotConfirmedYet(err)).toBe(true);
    expect(mintErrorMessage(err, "erc20")).toBe(
      "The transaction that creates #erc20 is not confirmed yet. Check it before trying again.",
    );
  });

  it("a mint receipt that times out is not confirmed yet, not a failure", async () => {
    const timeouts = [receipt("success")];
    const { deps: d } = deps([BigInt(0), BigInt(9)], {
      waitForReceipt: vi.fn(async () => {
        const next = timeouts.shift();
        if (next) return next;
        throw receiptTimeout();
      }),
    });
    const err = await runMint(d).catch((e) => e);

    expect(err).toMatchObject({ step: "mint", tagCreated: true, tagId: BigInt(9) });
    expect(isNotConfirmedYet(err)).toBe(true);
    const message = mintErrorMessage(err, "erc20");
    expect(message).toBe("The mint transaction is not confirmed yet. Check it before trying again.");
    expect(message).not.toMatch(/failed|not created/);
  });

  it("a wallet rejection of the creation: nothing sent, nothing created", async () => {
    const rejected = { name: "UserRejectedRequestError", code: 4001 };
    const { deps: d } = deps([BigInt(0)], { createTag: vi.fn(async () => Promise.reject(rejected)) });
    const err = await runMint(d).catch((e) => e);

    expect(err).toMatchObject({ step: "create", createHash: null, tagCreated: false, tagId: null });
    expect(isNotConfirmedYet(err)).toBe(false);
    expect(mintErrorMessage(err, "erc20")).toBe("The request was rejected in the wallet.");
    expect(d.waitForReceipt).not.toHaveBeenCalled();
  });

  it("a failure on an existing tag created nothing", async () => {
    const { deps: d } = deps([BigInt(8)], { sendMint: vi.fn(async () => Promise.reject(new Error("x"))) });
    const err = await runMint(d).catch((e) => e);
    expect(err).toMatchObject({ step: "mint", createHash: null, tagId: BigInt(8), tagCreated: false });
  });
});

describe("buildMintDeps", () => {
  const TOKEN = "0x36E4aCD306017406728FE0a8298075e7E7Ce0Db8";
  const CHANNEL = "0x7ABCA07955C81165A2e2b6f95c5a5396d1c06693";
  const MINTER = "0x00000000000000000000000000000000000000aa";

  function environment() {
    const reads: ContractRead[] = [];
    const writes: ContractWrite[] = [];
    const prepareMint = vi.fn(async () => prepared(BigInt(9)));
    const signal = new AbortController().signal;
    const onSeedProgress = vi.fn();
    const d = buildMintDeps({
      chainId: 84532,
      etsToken: TOKEN,
      channel: CHANNEL,
      minter: MINTER,
      tagName: "erc20",
      readContract: async (call) => {
        reads.push(call);
        return BigInt(9);
      },
      waitForReceipt: async () => receipt("success"),
      writeContract: async (call) => {
        writes.push(call);
        return MINT_HASH;
      },
      prepareMint,
      signal,
      onSeedProgress,
      onProgress: () => {},
    });
    return { d, reads, writes, prepareMint, signal, onSeedProgress };
  }

  it("reads the tag ID from ETSToken with its #, at the latest block or the given one", async () => {
    const { d, reads } = environment();
    await d.readTagId();
    await d.readTagId(RECEIPT_BLOCK);
    expect(reads).toEqual([
      { address: TOKEN, abi: ETSTokenABI, functionName: "getTagIdByString", args: ["#erc20"] },
      {
        address: TOKEN,
        abi: ETSTokenABI,
        functionName: "getTagIdByString",
        args: ["#erc20"],
        blockNumber: RECEIPT_BLOCK,
      },
    ]);
  });

  it("creates the tag on the channel from the pinned minter, with no value", async () => {
    const { d, writes } = environment();
    await d.createTag();
    expect(writes).toEqual([
      {
        chainId: 84532,
        account: MINTER,
        address: CHANNEL,
        abi: ETSChannelABI,
        functionName: "getOrCreateTagIds",
        args: [["#erc20"]],
      },
    ]);
  });

  it("prepares for the channel, tag and minter with the mint TTL", async () => {
    const { d, prepareMint, signal, onSeedProgress } = environment();
    await d.prepare(BigInt(9));
    expect(prepareMint).toHaveBeenCalledWith({
      etsToken: TOKEN,
      channel: CHANNEL,
      tagId: BigInt(9),
      minter: MINTER,
      ttlSeconds: MINT_TTL_SECONDS,
      signal,
      onSeedProgress,
    });
  });

  it("mints the prepared tag ID and terms on the channel from the pinned minter, with the prepared value", async () => {
    const { d, writes } = environment();
    const mint = { expectedLauncher: "0xafe5C1Ed207d75179b61284aBa693036749Ce53B", activationNonce: BigInt(1) };
    const ready = { tagId: BigInt(9), mint, value: BigInt(7), coin: COIN } as unknown as PreparedTagCoinMint;
    await d.sendMint(ready);
    expect(writes).toEqual([
      {
        chainId: 84532,
        account: MINTER,
        address: CHANNEL,
        abi: ETSChannelABI,
        functionName: "mintTagCoin",
        args: [BigInt(9), mint],
        value: BigInt(7),
      },
    ]);
  });
});

describe("mintErrorMessage", () => {
  const flow = (step: "create" | "prepare" | "mint", cause: unknown) =>
    new MintFlowError(step, cause, { createHash: null, tagCreated: false, tagId: null });

  it("states the stop reason of a preparation by code", () => {
    expect(mintErrorMessage(flow("prepare", new TagCoinMintError("TAG_HAS_COIN", "x")), "erc20")).toBe(
      "#erc20 has a coin.",
    );
    expect(mintErrorMessage(flow("prepare", new TagCoinMintError("PAUSED", "x")), "erc20")).toBe(
      "ETS or the t4.ag channel is paused. Minting is unavailable.",
    );
    expect(mintErrorMessage(flow("prepare", new TagCoinMintError("CLOCK_SKEW", "x")), "erc20")).toMatch(/clock/);
    expect(mintErrorMessage(flow("prepare", new TagCoinMintError("SEED_EXHAUSTED", "No seed.")), "erc20")).toBe(
      "The mint could not be prepared. No seed.",
    );
  });

  it("is silent for an aborted preparation (the form unmounted)", () => {
    expect(mintErrorMessage(flow("prepare", new TagCoinMintError("ABORTED", "x")), "erc20")).toBeNull();
  });

  it("names a wallet rejection, at any depth of cause", () => {
    const rejected = { name: "ContractFunctionExecutionError", cause: { name: "UserRejectedRequestError" } };
    expect(mintErrorMessage(flow("mint", rejected), "erc20")).toBe("The request was rejected in the wallet.");
    expect(mintErrorMessage(flow("create", { code: 4001 }), "erc20")).toBe("The request was rejected in the wallet.");
  });

  it("a failed mint transaction says a retry prepares it anew", () => {
    expect(mintErrorMessage(flow("mint", new Error("The mint transaction reverted.")), "erc20")).toBe(
      "The mint transaction failed. The mint transaction reverted. Try again to prepare it anew.",
    );
  });

  it("a failed creation says the tag was not created", () => {
    expect(mintErrorMessage(flow("create", new Error("reverted")), "erc20")).toBe("#erc20 was not created. reverted");
  });
});
