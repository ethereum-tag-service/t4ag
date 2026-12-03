"use client";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { normalizeTagInput, useTagSearch } from "@/hooks/use-tag-search";
import { TAG_STATE_LABEL, tagState } from "@/lib/tag-copy";
import type { TagState } from "@/lib/tag-copy";
import type { TagDetail, TagSummary } from "@/lib/types";
import { Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type SearchStatus = "empty" | "too-short" | "invalid" | "loading" | TagState | "error";

type ClickableRow = {
  id: string;
  tagName: string;
  status: TagState;
};

const LISTBOX_ID = "search-typeahead-listbox";

function isClickableStatus(status: SearchStatus): status is TagState {
  return status === "new" || status === "created" || status === "in-use" || status === "minted";
}

function deriveStatus(
  normalized: string,
  exactMatch: TagDetail | null,
  isLoading: boolean,
  error: string | null,
): SearchStatus {
  if (!normalized) return "empty";
  if (normalized.length < 2) return "too-short";
  if (/[^a-z0-9_]/.test(normalized)) return "invalid";
  if (error) return "error";
  if (isLoading) return "loading";
  return tagState(exactMatch);
}

const STATE_BADGE_CLASS: Record<TagState, string> = {
  new: "bg-primary/10 text-primary border-primary/20",
  created: "bg-muted text-muted-foreground border-border",
  "in-use": "bg-warning/10 text-warning border-warning/20",
  minted: "bg-success/10 text-success border-success/20",
};

/** `errorText`: the search hook's error (`searchErrorText`), shown for status "error". */
function StatusBadge({ status, errorText }: { status: SearchStatus; errorText?: string | null }) {
  switch (status) {
    case "too-short":
      return <span className="text-xs text-muted-foreground">2+ characters</span>;
    case "invalid":
      return <span className="text-xs text-destructive">Use a–z, 0–9, _</span>;
    case "loading":
      return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
    case "error":
      return (
        <span className="max-w-[60%] text-right text-xs text-destructive">{errorText ?? "Search unavailable"}</span>
      );
    case "new":
    case "created":
    case "in-use":
    case "minted":
      return (
        <Badge variant="secondary" className={STATE_BADGE_CLASS[status]}>
          {TAG_STATE_LABEL[status]}
        </Badge>
      );
    default:
      return null;
  }
}

export function SearchTypeahead() {
  const [inputValue, setInputValue] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const normalized = normalizeTagInput(inputValue);
  const isNumericId = /^\d+$/.test(normalized);
  const { exactMatch, results, isLoading, error } = useTagSearch(inputValue);
  const status = deriveStatus(normalized, exactMatch, isLoading, error);
  const showDropdown = isFocused && inputValue.length > 0;
  // For numeric ID input, use the matched tag's machineName for routing
  const resolvedName = isNumericId && exactMatch ? exactMatch.machineName : normalized;

  // Prefix-match results excluding the exact input
  const otherResults = useMemo(
    () => results.filter((tag: TagSummary) => tag.machineName !== normalized),
    [results, normalized],
  );

  // Ordered list of rows the user can arrow through.
  // Primary row is included only when the status is clickable (new, in use, or minted).
  const clickableRows = useMemo<ClickableRow[]>(() => {
    const rows: ClickableRow[] = [];
    if (isClickableStatus(status)) {
      rows.push({
        id: "typeahead-row-primary",
        tagName: resolvedName,
        status,
      });
    }
    for (const tag of otherResults) {
      rows.push({
        id: `typeahead-row-${tag.id}`,
        tagName: tag.machineName,
        status: tagState(tag),
      });
    }
    return rows;
  }, [status, resolvedName, otherResults]);

  // Reset highlight to the top only when the actual row content changes.
  // Depending on `clickableRows` directly re-ran on every render because useMemo
  // produces a new array identity on each keystroke, resetting arrow-key position
  // mid-navigation. A stable content signature avoids the churn.
  const rowSignature = clickableRows.map((r) => r.id).join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: rowSignature is the stable derivative of clickableRows
  useEffect(() => {
    setHighlightedIndex(0);
  }, [rowSignature]);

  const handleRowClick = useCallback(
    (tagName: string, tagStatus: TagState) => {
      // No coin yet (new or in use) → straight to the mint form.
      if (tagStatus === "minted") {
        router.push(`/tag/${tagName}`);
      } else {
        router.push(`/tag/${tagName}/mint`);
      }
    },
    [router],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (clickableRows.length === 0) return;
      e.preventDefault();
      setHighlightedIndex((i) => Math.min(i + 1, clickableRows.length - 1));
    } else if (e.key === "ArrowUp") {
      if (clickableRows.length === 0) return;
      e.preventDefault();
      setHighlightedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      const row = clickableRows[highlightedIndex];
      if (row) {
        e.preventDefault();
        handleRowClick(row.tagName, row.status);
      }
    } else if (e.key === "Escape") {
      setIsFocused(false);
      inputRef.current?.blur();
    }
  };

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsFocused(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Global "/" shortcut — focus search from anywhere on the page
  useEffect(() => {
    function handleGlobalKeydown(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (isEditable) return;
      e.preventDefault();
      inputRef.current?.focus();
    }
    document.addEventListener("keydown", handleGlobalKeydown);
    return () => document.removeEventListener("keydown", handleGlobalKeydown);
  }, []);

  const activeDescendantId = showDropdown && clickableRows[highlightedIndex]?.id;

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Search input — # prefix intensifies on focus; combobox semantics for the listbox below */}
      <div className="relative">
        <Input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={LISTBOX_ID}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendantId || undefined}
          placeholder="bitcoin, ethereum, your tag..."
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onFocus={() => setIsFocused(true)}
          onKeyDown={handleKeyDown}
          className="peer h-16 rounded-xl border-border bg-background pl-12 pr-14 text-2xl md:text-2xl font-display font-normal placeholder:font-sans placeholder:text-base placeholder:text-muted-foreground/50 transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-primary/15 focus-visible:border-primary"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 font-display text-2xl font-normal leading-none text-primary/65 transition-colors duration-200 peer-focus:text-primary"
        >
          #
        </span>
        {!isFocused && !inputValue && (
          <kbd
            aria-hidden
            className="pointer-events-none absolute right-4 top-1/2 hidden h-6 -translate-y-1/2 items-center rounded border border-border/60 bg-muted/40 px-1.5 font-mono text-xs text-muted-foreground sm:inline-flex"
          >
            /
          </kbd>
        )}
        {inputValue && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setInputValue("");
              inputRef.current?.focus();
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Typeahead dropdown — subtle entrance */}
      {showDropdown && (
        <div
          id={LISTBOX_ID}
          role="listbox"
          tabIndex={-1}
          className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-border bg-background shadow-lg motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-150"
        >
          {/* Primary row — the exact input (or resolved tag for numeric ID).
              Only clickable (and indexable) when status is new / in use / minted. */}
          <TypeaheadRow
            id="typeahead-row-primary"
            tagName={isNumericId && exactMatch ? exactMatch.machineName : normalized}
            status={status}
            errorText={error}
            isClickable={isClickableStatus(status)}
            isHighlighted={isClickableStatus(status) && clickableRows[highlightedIndex]?.id === "typeahead-row-primary"}
            onClick={() => {
              if (isClickableStatus(status)) {
                handleRowClick(resolvedName, status);
              }
            }}
            onMouseEnter={() => {
              if (isClickableStatus(status)) {
                const idx = clickableRows.findIndex((r) => r.id === "typeahead-row-primary");
                if (idx >= 0) setHighlightedIndex(idx);
              }
            }}
          />

          {/* Partial matches from subgraph */}
          {otherResults.map((tag: TagSummary) => {
            const tagStatus = tagState(tag);
            const rowId = `typeahead-row-${tag.id}`;
            return (
              <TypeaheadRow
                key={tag.id}
                id={rowId}
                tagName={tag.machineName}
                status={tagStatus}
                isClickable
                isHighlighted={clickableRows[highlightedIndex]?.id === rowId}
                onClick={() => handleRowClick(tag.machineName, tagStatus)}
                onMouseEnter={() => {
                  const idx = clickableRows.findIndex((r) => r.id === rowId);
                  if (idx >= 0) setHighlightedIndex(idx);
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function TypeaheadRow({
  id,
  tagName,
  status,
  isClickable,
  isHighlighted,
  onClick,
  onMouseEnter,
  errorText,
}: {
  id: string;
  tagName: string;
  status: SearchStatus;
  errorText?: string | null;
  isClickable: boolean;
  isHighlighted: boolean;
  onClick: () => void;
  onMouseEnter?: () => void;
}) {
  const bgClass = isClickable ? (isHighlighted ? "bg-muted" : "") : "";
  const handleKeyDown = isClickable
    ? (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }
    : undefined;
  return (
    <div
      id={id}
      role={isClickable ? "option" : undefined}
      aria-selected={isClickable ? isHighlighted : undefined}
      tabIndex={isClickable ? 0 : undefined}
      className={`flex items-center justify-between gap-4 px-4 py-3 transition-colors ${bgClass} ${
        isClickable ? "cursor-pointer" : ""
      }`}
      onClick={isClickable ? onClick : undefined}
      onKeyDown={handleKeyDown}
      onMouseEnter={onMouseEnter}
    >
      <span className="min-w-0 break-all font-display text-lg font-semibold">#{tagName}</span>
      <StatusBadge status={status} errorText={errorText} />
    </div>
  );
}
