"use client";

export default function AppError({
  error,
  reset,
}: { error: globalThis.Error & { digest?: string }; reset: () => void }) {
  console.error("[t4ag] Unhandled error boundary:", error);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <h2 className="text-lg font-semibold">Something went wrong</h2>
      <p className="text-sm text-muted-foreground">{error.message}</p>
      {error.digest && <p className="text-xs text-muted-foreground">Error ID: {error.digest}</p>}
      <button type="button" onClick={reset} className="rounded-md border px-4 py-2 text-sm hover:bg-muted">
        Try again
      </button>
    </div>
  );
}
