"use client";

import { useInUseTags, useRecentMints } from "@/hooks/use-recent-mints";
import { taggingRecordCount } from "@/lib/tag-copy";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

const LIST_LIMIT = 6;

function formatRelativeTime(unixSeconds: string): string {
  const ts = Number(unixSeconds);
  if (!ts || ts === 0) return "";
  const seconds = Math.floor(Date.now() / 1000 - ts);
  if (seconds < 60) return "<1m ago";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

function truncateAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

interface TagListRow {
  id: string;
  machineName: string;
  displayVersion: string;
  meta: ReactNode;
}

/** One home list: eyebrow heading, loading / error / empty states, two-column rows. */
function TagListSection({
  title,
  rows,
  isLoading,
  error,
  errorLabel,
  emptyText,
  live = false,
}: {
  title: string;
  rows: TagListRow[];
  isLoading: boolean;
  error: string | null;
  errorLabel: string;
  emptyText: string;
  live?: boolean;
}) {
  // A failed refresh keeps the rows already shown; the error shows only when there are none.
  const hasRows = rows.length > 0;
  return (
    <section className="space-y-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{title}</h2>
        {live && !error && hasRows && (
          <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/80">
            <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-success motion-safe:animate-pulse" />
            Live from ETS
          </span>
        )}
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading...
        </div>
      )}

      {error && !hasRows && (
        <p className="text-sm text-muted-foreground">
          Could not load {errorLabel}: {error}
        </p>
      )}

      {!isLoading && !error && !hasRows && <p className="text-sm text-muted-foreground">{emptyText}</p>}

      {hasRows && (
        <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`/tag/${row.machineName}`}
                className="group block rounded-sm border-b border-border/50 py-2 transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <span className="block font-display text-lg font-normal text-foreground transition-colors group-hover:text-primary">
                  {row.displayVersion}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">{row.meta}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "In use, no coin yet": REGISTERED tags, most recently used first. */
function InUseTags() {
  const { tags, isLoading, error } = useInUseTags(LIST_LIMIT);
  const rows = tags.map((tag) => ({
    id: tag.id,
    machineName: tag.machineName,
    displayVersion: tag.displayVersion,
    meta: (
      <>
        {taggingRecordCount(tag.tagAppliedInTaggingRecord)} · created via {tag.channel.name} · used{" "}
        {formatRelativeTime(tag.lastUsedAt)}
      </>
    ),
  }));
  return (
    <TagListSection
      title="In use, no coin yet"
      rows={rows}
      isLoading={isLoading}
      error={error}
      errorLabel="tags in use"
      emptyText="No tags in use without a coin."
      live
    />
  );
}

/** "Recently minted": tokenized tags, newest mint first. */
function RecentMints() {
  const { tags, isLoading, error } = useRecentMints(LIST_LIMIT);
  const rows = tags.map((tag) => ({
    id: tag.id,
    machineName: tag.machineName,
    displayVersion: tag.displayVersion,
    meta: (
      <>
        {tag.minter ? <>minted by {truncateAddress(tag.minter)} · </> : "minted "}
        {formatRelativeTime(tag.mintedAt)}
      </>
    ),
  }));
  return (
    <TagListSection
      title="Recently minted"
      rows={rows}
      isLoading={isLoading}
      error={error}
      errorLabel="recent mints"
      emptyText="No tags minted."
    />
  );
}

export function HomeTagLists() {
  return (
    <div className="space-y-16">
      <InUseTags />
      <RecentMints />
    </div>
  );
}
