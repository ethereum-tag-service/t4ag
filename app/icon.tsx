import { IconMark, ogFonts } from "@/lib/og-card";
import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** Favicon: the ochre # mark. */
export default async function Icon() {
  return new ImageResponse(<IconMark size={size.width} />, { ...size, fonts: await ogFonts() });
}
