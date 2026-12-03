import { describe, expect, it } from "vitest";
import { CHAIN_ID, DEPLOYMENT_ENV, EXPLORER_URL, SUBGRAPH_URL } from "../lib/config";

describe("config", () => {
  it("locks chain to Base Sepolia (84532)", () => {
    expect(CHAIN_ID).toBe(84532);
  });

  it("deployment env is baseSepolia", () => {
    expect(DEPLOYMENT_ENV).toBe("baseSepolia");
  });

  it("explorer URL defaults to sepolia basescan", () => {
    expect(EXPLORER_URL).toContain("sepolia.basescan.org");
  });

  it("explorer URL has no trailing slash", () => {
    expect(EXPLORER_URL.endsWith("/")).toBe(false);
  });

  it("subgraph URL defaults to the public data endpoint for Base Sepolia", () => {
    expect(SUBGRAPH_URL).toBe("https://sepolia.data.ets.xyz/graphql");
  });
});
