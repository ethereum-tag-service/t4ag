import { describe, expect, it } from "vitest";
import { isTagMinted } from "../lib/types";

describe("isTagMinted", () => {
  it("returns true for TOKENIZED", () => {
    expect(isTagMinted({ status: "TOKENIZED" })).toBe(true);
  });

  it("returns false for REGISTERED", () => {
    expect(isTagMinted({ status: "REGISTERED" })).toBe(false);
  });
});
