import { describe, expect, it, vi } from "vitest";
import {
  type MintDeps,
  MintFlowError,
  type MintProgress,
  functionCalls,
  mintErrorMessage,
  mintSteps,
  runMint,
  tagInput,
} from "../lib/mint-plan";
import { type PreparedTagCoinMint, TagCoinMintError } from "../lib/vendor/contracts/tagCoinMint";

const CREATE_HASH = "0x1111111111111111111111111111111111111111111111111111111111111111";
const MINT_HASH = "0x2222222222222222222222222222222222222222222222222222222222222222";
const COIN = "0x57e60d6221d1b9c185021dd53e5027c1abd6cccc";

function prepared(tagId: bigint): PreparedTagCoinMint {
  return { tagId, coin: COIN, value: BigInt(0) } as unknown as PreparedTagCoinMint;
}

/** Deps for a tag whose onchain ID reads as `ids` in turn (0: no tag). */
function deps(ids: bigint[], overrides: Partial<MintDeps> = {}) {
  const reads = [...ids];
  const progress: MintProgress[] = [];
  const base: MintDeps = {
    readTagId: vi.fn(async () => reads.shift() ?? BigInt(0)),
    createTag: vi.fn(async () => CREATE_HASH as `0x${string}`),
    waitForReceipt: vi.fn(async () => "success" as const),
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
    expect(functionCalls("erc20", null)).toEqual(['getOrCreateTagIds(["#erc20"])', "mintTagCoin(<new tag ID>, mint)"]);
    expect(functionCalls("erc20", "8")).toEqual(["mintTagCoin(8, mint)"]);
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
    const { deps: d } = deps([BigInt(0)], { waitForReceipt: vi.fn(async () => "reverted" as const) });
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
    const receipts = ["success", "reverted"] as const;
    let call = 0;
    const { deps: d } = deps([BigInt(0), BigInt(9)], { waitForReceipt: vi.fn(async () => receipts[call++]) });
    await expect(runMint(d)).rejects.toMatchObject({ step: "mint", createHash: CREATE_HASH, tagId: BigInt(9) });
  });

  it("a failure on an existing tag created nothing", async () => {
    const { deps: d } = deps([BigInt(8)], { sendMint: vi.fn(async () => Promise.reject(new Error("x"))) });
    const err = await runMint(d).catch((e) => e);
    expect(err).toMatchObject({ step: "mint", createHash: null, tagId: BigInt(8), tagCreated: false });
  });
});

describe("mintErrorMessage", () => {
  const flow = (step: "create" | "prepare" | "mint", cause: unknown) => new MintFlowError(step, cause, null, null);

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
