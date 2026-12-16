import { Toaster } from "@/components/ui/sonner";
import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Figtree, JetBrains_Mono, Spectral } from "next/font/google";
import Script from "next/script";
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
  title: "t4.ag — Mint a coin for any hashtag",
  description:
    "Mint a TAG coin for any hashtag. One coin per hashtag; the minter earns a share of every swap. Powered by ETS.",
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
      <body
        className={`${figtree.variable} ${spectral.variable} ${jetbrainsMono.variable} font-sans antialiased bg-background text-foreground min-h-screen`}
      >
        {children}
        <Toaster />
        <Analytics />
        {process.env.VERCEL_ENV === "production" && (
          <Script id="ets-analytics">{`
            if (location.hostname === "sepolia.t4.ag" || location.hostname === "t4.ag") {
              const id = "G-Q5H2FK7PK9";
              window.dataLayer = window.dataLayer || [];
              window.gtag = function () { window.dataLayer.push(arguments); };
              window.gtag("js", new Date());
              window.gtag("config", id, { surface: "t4ag", env: "production" });
              const loader = document.createElement("script");
              loader.async = true;
              loader.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
              document.head.appendChild(loader);
            }
          `}</Script>
        )}
      </body>
    </html>
  );
}
