import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ETSChannelABI, ETSTokenABI } from "../lib/vendor/contracts/abis";
import { getContractAddresses } from "../lib/vendor/contracts/deployments";

const ROOT = join(__dirname, "..");

describe("vendored ETS v2 (baseSepolia-v2)", () => {
  it("points at the v2 deployment", () => {
    const addresses = getContractAddresses("baseSepolia");
    expect(addresses?.token).toBe("0x36E4aCD306017406728FE0a8298075e7E7Ce0Db8");
    expect(addresses?.accessControls).toBe("0xF331143603Bd1c8D1aefb55C6Bab02e7274BA815");
  });

  it("has the v2 mint calls and not the removed ones", () => {
    const fns = (abi: unknown) =>
      (abi as { type: string; name: string; inputs: unknown[] }[])
        .filter((e) => e.type === "function")
        .map((e) => `${e.name}/${e.inputs.length}`);
    expect(fns(ETSChannelABI)).toContain("mintTagCoin/2");
    expect(fns(ETSChannelABI)).toContain("getOrCreateTagIds/1");
    expect(fns(ETSChannelABI)).not.toContain("createAndMintTagCoin/1");
    expect(fns(ETSTokenABI)).toContain("getTagIdByString/1");
    expect(fns(ETSTokenABI)).not.toContain("getRewardSlots/0");
  });
});

function sources(dir: string, ext: string[]): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path, ext);
    return ext.some((e) => entry.name.endsWith(e)) ? [path] : [];
  });
}

describe("copy on ETS v2", () => {
  // On v2 the coin's creator share of the trade tax goes to the ETS platform; creator,
  // minter and channel earn none of it. Clanker's own fee is not ETS's, so no surface may
  // say all of the tax goes to ETS. The Base Sepolia venue has no initial buy.
  const FALSE_CLAIMS =
    /(minter|creator|channel) earns|share of (every swap|the trading fee|trading fees)|keep earning|pays you|initial buy|DevBuy|all of (it|the tax)/i;
  const files = [...sources("app", [".tsx"]), ...sources("components", [".tsx"]), "FAQ.md", "README.md"];

  it.each(files)("%s claims no earnings for creator, minter or channel, and not all of the tax for ETS", (file) => {
    expect(readFileSync(join(ROOT, file), "utf8")).not.toMatch(FALSE_CLAIMS);
  });

  it("the guard catches the overclaim", () => {
    expect("Each trade pays a tax. All of it goes to the ETS platform.").toMatch(FALSE_CLAIMS);
    expect("Each trade pays a tax. The coin's creator share goes to the ETS platform.").not.toMatch(FALSE_CLAIMS);
  });
});
