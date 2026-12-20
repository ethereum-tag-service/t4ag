import { OG_CACHE_CONTROL, OG_SIZE, TagCard, ogFonts } from "@/lib/og-card";
import { parseTagParam } from "@/lib/tag-name";
import { ImageResponse } from "next/og";

/** Link-preview image for a tag page and its mint page (`tagImagePath`): the hashtag, from the URL alone. */
export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const tagName = parseTagParam((await params).name);
  if (!tagName) return new Response("Not found", { status: 404 });
  return new ImageResponse(<TagCard tagName={tagName} />, {
    ...OG_SIZE,
    fonts: await ogFonts(),
    headers: { "Cache-Control": OG_CACHE_CONTROL },
  });
}
