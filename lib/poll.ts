/** The part of `document` polling needs: whether the page is hidden, and when that changes. */
interface VisibilitySource {
  readonly hidden: boolean;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

/**
 * Run `load` now and every `intervalMs` (0: once), only while the page is
 * visible. A hidden tab sends nothing. When it becomes visible again, `load`
 * runs at once if it has not run yet or its last run is `intervalMs` or more
 * ago, and the interval restarts. The data endpoint's rate limits are per
 * client, so a background tab must not spend them.
 *
 * Returns a function that stops polling.
 */
export function startPolling(
  load: () => void,
  intervalMs: number,
  doc: VisibilitySource | undefined = typeof document === "undefined" ? undefined : document,
): () => void {
  let lastRun: number | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const run = () => {
    lastRun = Date.now();
    load();
  };

  const stopTimer = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  const resume = () => {
    const due = lastRun === null || (intervalMs > 0 && Date.now() - lastRun >= intervalMs);
    if (due) run();
    stopTimer();
    if (intervalMs > 0) timer = setInterval(run, intervalMs);
  };

  const onVisibilityChange = () => {
    if (doc?.hidden) stopTimer();
    else resume();
  };

  if (!doc?.hidden) resume();
  doc?.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    stopTimer();
    doc?.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
