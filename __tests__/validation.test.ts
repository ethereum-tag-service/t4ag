import { describe, expect, it } from "vitest";
import { isValidTagName, normalizeTagInput } from "../hooks/use-tag-search";

describe("normalizeTagInput", () => {
  it("lowercases input", () => {
    expect(normalizeTagInput("MyTag")).toBe("mytag");
  });

  it("strips leading #", () => {
    expect(normalizeTagInput("#hello")).toBe("hello");
  });

  it("trims whitespace", () => {
    expect(normalizeTagInput("  hello  ")).toBe("hello");
  });

  it("handles # + uppercase together", () => {
    expect(normalizeTagInput("#MyTag")).toBe("mytag");
  });

  it("trims whitespace then strips #", () => {
    expect(normalizeTagInput("  #MyTag  ")).toBe("mytag");
  });

  it("returns empty for empty input", () => {
    expect(normalizeTagInput("")).toBe("");
  });

  it("only strips first #", () => {
    expect(normalizeTagInput("##double")).toBe("#double");
  });
});

describe("isValidTagName", () => {
  it("accepts valid lowercase tag", () => {
    expect(isValidTagName("hello")).toBe(true);
  });

  it("accepts numbers and underscores", () => {
    expect(isValidTagName("web3_dev")).toBe(true);
    expect(isValidTagName("123")).toBe(true);
  });

  it("rejects too short (< 2 chars)", () => {
    expect(isValidTagName("a")).toBe(false);
  });

  it("rejects empty", () => {
    expect(isValidTagName("")).toBe(false);
  });

  it("rejects too long (> 32 chars)", () => {
    expect(isValidTagName("a".repeat(33))).toBe(false);
  });

  it("accepts exactly 32 chars", () => {
    expect(isValidTagName("a".repeat(32))).toBe(true);
  });

  it("accepts exactly 2 chars", () => {
    expect(isValidTagName("ab")).toBe(true);
  });

  it("rejects uppercase letters", () => {
    expect(isValidTagName("Hello")).toBe(false);
  });

  it("rejects spaces", () => {
    expect(isValidTagName("hello world")).toBe(false);
  });

  it("rejects special characters", () => {
    expect(isValidTagName("hello!")).toBe(false);
    expect(isValidTagName("tag@me")).toBe(false);
    expect(isValidTagName("tag-name")).toBe(false);
  });

  it("rejects # prefix (should be stripped before validation)", () => {
    expect(isValidTagName("#hello")).toBe(false);
  });
});
