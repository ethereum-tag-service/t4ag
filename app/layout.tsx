import { Toaster } from "@/components/ui/sonner";
import { SITE_TITLE, SITE_URL, pageMetadata } from "@/lib/site-metadata";
import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Figtree, JetBrains_Mono, Spectral } from "next/font/google";
import "./globals.css";

const figtree = Figtree({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans-family",
  display: "swap",
});

const spectral = Spectral({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-display-family",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono-family",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  ...pageMetadata(SITE_TITLE, "/"),
};

export const viewport: Viewport = {
  themeColor: "#fbf9f5",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <GoogleTag />
      </head>
      <body
        className={`${figtree.variable} ${spectral.variable} ${jetbrainsMono.variable} font-sans antialiased bg-background text-foreground min-h-screen`}
      >
        {children}
        <Toaster />
        <Analytics />
      </body>
    </html>
  );
}

const GA_ID = "G-Q5H2FK7PK9";

const GA_CONFIG = `window["ga-disable-${GA_ID}"] = !["sepolia.t4.ag", "t4.ag"].includes(location.hostname);
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag("js", new Date());
gtag("config", "${GA_ID}", { surface: "t4ag", env: "production" });`;

/**
 * GA4, production builds only; `ga-disable` turns it off on any other hostname (the project's *.vercel.app URLs).
 * Plain script tags, not next/script: Search Console verifies the site by finding this snippet in the <head> of the
 * served HTML, and next/script adds it from JavaScript after the page loads.
 */
function GoogleTag() {
  if (process.env.VERCEL_ENV !== "production") return null;
  return (
    <>
      <script async src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} />
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: fixed text, no user input */}
      <script id="ets-analytics" dangerouslySetInnerHTML={{ __html: GA_CONFIG }} />
    </>
  );
}
