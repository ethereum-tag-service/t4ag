/**
 * Page metadata for link previews (Open Graph, Twitter card). The images are
 * drawn by the `og` routes (see `lib/og-card.tsx`).
 */

import type { Metadata } from "next";

export const SITE_NAME = "t4.ag";
export const SITE_TITLE = "t4.ag — Mint a coin for any hashtag";
export const SITE_DESCRIPTION =
  "A hashtag registrar, built on ETS. Mint a TAG coin for any hashtag. One coin per hashtag.";

/**
 * Origin that absolute preview URLs are built on. `NEXT_PUBLIC_SITE_URL` wins;
 * a Vercel preview uses its own deployment URL so its images resolve; otherwise
 * the Base Sepolia production site (`t4.ag` redirects there).
 */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "https://sepolia.t4.ag");

/** Path of the link-preview image for pages that are not about one tag (`app/og/route.tsx`). */
export const SITE_IMAGE_PATH = "/og";

/** Path of a tag's link-preview image (`app/tag/[name]/og/route.tsx`). */
export function tagImagePath(tagName: string): string {
  return `/tag/${tagName}/og`;
}

/**
 * Title, description, canonical URL and the Open Graph / Twitter fields for one
 * page, image included. Next replaces a parent's `openGraph` whole, image and
 * all, so each page states every field.
 */
export function pageMetadata(
  title: string,
  path: string,
  imagePath: string = SITE_IMAGE_PATH,
  description: string = SITE_DESCRIPTION,
): Metadata {
  const image = { url: imagePath, width: 1200, height: 630, alt: title, type: "image/png" };
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_NAME, title, description, url: path, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
