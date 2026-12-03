import { Footer } from "@/components/footer";
import { Providers } from "@/components/providers";
import { SiteNav } from "@/components/site-nav";
import { TagDetail } from "@/components/tag-detail";
import Link from "next/link";
import { notFound } from "next/navigation";

function isValidTagName(normalized: string): boolean {
  return normalized.length >= 2 && normalized.length <= 32 && /^[a-z0-9_]+$/.test(normalized);
}

export default async function TagDetailPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const normalized = decodeURIComponent(name).toLowerCase().replace(/^#/, "").trim();

  if (!isValidTagName(normalized)) {
    notFound();
  }

  return (
    <Providers>
      <div className="flex min-h-screen flex-col">
        <SiteNav />

        <main className="flex flex-1 flex-col items-center px-6 pb-20 pt-12 sm:pt-16">
          <div className="w-full max-w-2xl space-y-10">
            <TagDetail tagName={normalized} />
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
