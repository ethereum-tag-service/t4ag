/**
 * Artwork for link previews (the `og` routes) and the icon, drawn
 * with `next/og`. Server-only: reads the font files in `assets/fonts/`.
 *
 * `next/og` lays out with flexbox only, takes inline styles and sRGB colours,
 * and needs `display: flex` on every element with more than one child.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CHAIN } from "./config";

export const OG_SIZE = { width: 1200, height: 630 } as const;

/**
 * Caching for the card images: an hour in a browser, a day at the CDN. The
 * artwork depends only on the URL, but a year-long immutable cache (the
 * `next/og` default) would pin an old design after a redesign.
 */
export const OG_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

/** The light palette of `app/globals.css` (oklch) as sRGB hex. */
export const OG_COLORS = {
  background: "#fcfaf8",
  foreground: "#16100b",
  primary: "#ab5400",
  mutedForeground: "#645c55",
  border: "#ddd6cf",
} as const;

const DISPLAY = "Spectral";
const SANS = "Figtree";

/** Fonts for `ImageResponse`: the site's display serif and its sans. */
export async function ogFonts() {
  const dir = join(process.cwd(), "assets/fonts");
  const [spectral, figtree] = await Promise.all([
    readFile(join(dir, "Spectral-SemiBold.ttf")),
    readFile(join(dir, "Figtree-Medium.ttf")),
  ]);
  return [
    { name: DISPLAY, data: spectral, weight: 600 as const, style: "normal" as const },
    { name: SANS, data: figtree, weight: 500 as const, style: "normal" as const },
  ];
}

/** Width of the card's text column: the 1200 px image less 72 px padding each side. */
export const OG_TEXT_WIDTH = OG_SIZE.width - 2 * 72;

/** Largest `#tag` size; short tags use it. */
const TAG_FONT_SIZE_MAX = 176;

/**
 * Advance width, in em, of each character a tag name can hold (plus `#`) in
 * `Spectral-SemiBold.ttf`, read from the font's `hmtx` table. Re-measure if the
 * font file changes.
 */
const DISPLAY_ADVANCE_EM: Record<string, number> = {
  "#": 0.536,
  _: 0.5,
  "0": 0.536,
  "1": 0.536,
  "2": 0.536,
  "3": 0.536,
  "4": 0.536,
  "5": 0.536,
  "6": 0.536,
  "7": 0.536,
  "8": 0.536,
  "9": 0.536,
  a: 0.504,
  b: 0.573,
  c: 0.482,
  d: 0.573,
  e: 0.491,
  f: 0.359,
  g: 0.543,
  h: 0.603,
  i: 0.325,
  j: 0.324,
  k: 0.584,
  l: 0.313,
  m: 0.884,
  n: 0.603,
  o: 0.544,
  p: 0.58,
  q: 0.571,
  r: 0.413,
  s: 0.435,
  t: 0.373,
  u: 0.578,
  v: 0.478,
  w: 0.738,
  x: 0.527,
  y: 0.478,
  z: 0.494,
};
/** Widest glyph, for a character missing from the table. */
const DISPLAY_ADVANCE_EM_MAX = 0.884;

/** Width of `#tag` in em, in the display font. */
export function tagWidthEm(tagName: string): number {
  let width = DISPLAY_ADVANCE_EM["#"];
  for (const char of tagName) width += DISPLAY_ADVANCE_EM[char] ?? DISPLAY_ADVANCE_EM_MAX;
  return width;
}

/**
 * Font size for `#tag` on the card: as large as fits the text column on one
 * line, up to the maximum. Sized from the glyph widths, not the character
 * count: 32 m's are nearly three times as wide as 32 l's.
 */
export function tagFontSize(tagName: string): number {
  return Math.min(TAG_FONT_SIZE_MAX, Math.floor(OG_TEXT_WIDTH / tagWidthEm(tagName)));
}

/** Shared frame: wordmark and network above, the one-per-hashtag line below. */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        background: OG_COLORS.background,
        color: OG_COLORS.foreground,
        fontFamily: SANS,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 44, lineHeight: 1 }}>t4.ag</div>
        <div
          style={{
            display: "flex",
            fontSize: 22,
            color: OG_COLORS.mutedForeground,
            border: `1.5px solid ${OG_COLORS.border}`,
            borderRadius: 8,
            padding: "8px 16px",
          }}
        >
          {CHAIN.name}
        </div>
      </div>
      {children}
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ height: 2, width: "100%", background: OG_COLORS.border, marginBottom: 26 }} />
        <div
          style={{ display: "flex", justifyContent: "space-between", fontSize: 28, color: OG_COLORS.mutedForeground }}
        >
          <div>One coin per hashtag.</div>
          <div>Powered by ETS</div>
        </div>
      </div>
    </div>
  );
}

const HEADLINE = { fontFamily: DISPLAY, fontWeight: 600, lineHeight: 1.04, letterSpacing: -2 } as const;

/** Card for `/tag/[name]` and its mint page: the hashtag, from the URL alone (no subgraph query). */
export function TagCard({ tagName }: { tagName: string }) {
  return (
    <Frame>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 24, letterSpacing: 4, color: OG_COLORS.primary, marginBottom: 14 }}>TAG COIN</div>
        <div style={{ ...HEADLINE, display: "flex", fontSize: tagFontSize(tagName) }}>
          <span style={{ color: OG_COLORS.primary }}>#</span>
          <span>{tagName}</span>
        </div>
      </div>
    </Frame>
  );
}

/** Card for every other page. */
export function SiteCard() {
  return (
    <Frame>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 112 }}>
        <div style={HEADLINE}>Mint a coin for</div>
        <div style={{ ...HEADLINE, display: "flex" }}>
          <span style={{ marginRight: 28 }}>any</span>
          <span style={{ color: OG_COLORS.primary }}>#</span>
          <span>hashtag</span>
        </div>
      </div>
    </Frame>
  );
}

/** Square icon: the ochre `#` of the cards on the page background. */
export function IconMark({ size }: { size: number }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: OG_COLORS.primary,
        color: OG_COLORS.background,
        fontFamily: DISPLAY,
        fontWeight: 600,
        fontSize: Math.round(size * 0.78),
        lineHeight: 1,
        borderRadius: Math.round(size * 0.19),
      }}
    >
      #
    </div>
  );
}
