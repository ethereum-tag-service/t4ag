import { describe, expect, it } from "vitest";
import { OG_TEXT_WIDTH, tagFontSize, tagWidthEm } from "../lib/og-card";
import { SITE_DESCRIPTION, SITE_IMAGE_PATH, pageMetadata, tagImagePath } from "../lib/site-metadata";
import { parseTagParam } from "../lib/tag-name";

describe("parseTagParam", () => {
  it("lowercases, decodes and drops a leading #", () => {
    expect(parseTagParam("Farcaster")).toBe("farcaster");
    expect(parseTagParam("%23Bitcoin")).toBe("bitcoin");
    expect(parseTagParam("base_2026")).toBe("base_2026");
  });

  it("rejects names the site does not serve", () => {
    expect(parseTagParam("a")).toBeNull();
    expect(parseTagParam("a".repeat(33))).toBeNull();
    expect(parseTagParam("has-dash")).toBeNull();
    expect(parseTagParam("has%20space")).toBeNull();
    expect(parseTagParam("%E0%A4%A")).toBeNull(); // malformed escape
  });
});

describe("tagFontSize", () => {
  it("uses the largest size for a short tag", () => {
    expect(tagFontSize("farcaster")).toBe(176);
    expect(tagFontSize("eth")).toBe(176);
  });

  it("keeps every tag on one line, whatever its letters", () => {
    for (const char of ["m", "w", "l", "a", "0", "_"]) {
      for (let length = 2; length <= 32; length++) {
        const tag = char.repeat(length);
        expect(tagWidthEm(tag) * tagFontSize(tag)).toBeLessThanOrEqual(OG_TEXT_WIDTH);
      }
    }
  });

  it("sizes by glyph width, not character count", () => {
    expect(tagFontSize("m".repeat(32))).toBeLessThan(tagFontSize("l".repeat(32)));
  });

  it("never grows as the tag gets longer", () => {
    for (let length = 3; length <= 32; length++) {
      expect(tagFontSize("a".repeat(length))).toBeLessThanOrEqual(tagFontSize("a".repeat(length - 1)));
    }
  });
});

describe("pageMetadata", () => {
  const meta = pageMetadata("#farcaster on t4.ag", "/tag/farcaster", tagImagePath("farcaster"));

  it("repeats title and description in the Open Graph and Twitter fields", () => {
    expect(meta.title).toBe("#farcaster on t4.ag");
    expect(meta.description).toBe(SITE_DESCRIPTION);
    expect(meta.openGraph).toMatchObject({
      title: "#farcaster on t4.ag",
      description: SITE_DESCRIPTION,
      siteName: "t4.ag",
      url: "/tag/farcaster",
    });
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", title: "#farcaster on t4.ag" });
  });

  it("names the page's own image, with the title as its alt text", () => {
    const image = { url: "/tag/farcaster/og", width: 1200, height: 630, alt: "#farcaster on t4.ag" };
    expect(meta.openGraph?.images).toMatchObject([image]);
    expect(meta.twitter?.images).toMatchObject([image]);
  });

  it("falls back to the site image", () => {
    expect(pageMetadata("What is t4.ag?", "/what").openGraph?.images).toMatchObject([{ url: SITE_IMAGE_PATH }]);
  });

  it("sets the canonical URL to the page path", () => {
    expect(meta.alternates?.canonical).toBe("/tag/farcaster");
  });
});
