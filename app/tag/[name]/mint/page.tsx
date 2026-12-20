import { Footer } from "@/components/footer";
import { MintTagForm } from "@/components/mint-tag-form";
import { Providers } from "@/components/providers";
import { SiteNav } from "@/components/site-nav";
import { pageMetadata, tagImagePath } from "@/lib/site-metadata";
import { parseTagParam } from "@/lib/tag-name";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

type Props = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tagName = parseTagParam((await params).name);
  return tagName ? pageMetadata(`Mint #${tagName} on t4.ag`, `/tag/${tagName}/mint`, tagImagePath(tagName)) : {};
}

export default async function MintPage({ params }: Props) {
  const normalized = parseTagParam((await params).name);
  if (!normalized) notFound();

  return (
    <Providers>
      <div className="flex min-h-screen flex-col">
        <SiteNav />

        <main className="flex flex-1 flex-col items-center px-6 pb-20 pt-10 sm:pt-16">
          <div className="w-full max-w-xl space-y-6">
            <MintTagForm tagName={normalized} />
            <Link
              href="/"
              className="inline-block text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              &larr; Back to search
            </Link>
          </div>
        </main>

        <Footer />
      </div>
    </Providers>
  );
}
