import { Footer } from "@/components/footer";
import { MintTagForm } from "@/components/mint-tag-form";
import { Providers } from "@/components/providers";
import { SiteNav } from "@/components/site-nav";
import Link from "next/link";
import { notFound } from "next/navigation";

function isValidTagName(name: string): boolean {
  return name.length >= 2 && name.length <= 32 && /^[a-z0-9_]+$/.test(name);
}

export default async function MintPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const normalized = decodeURIComponent(name).toLowerCase().replace(/^#/, "").trim();

  if (!isValidTagName(normalized)) {
    notFound();
  }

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
