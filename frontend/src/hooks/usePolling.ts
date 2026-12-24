import { useEffect, useRef } from "react";

/**
 * Runs `callback` immediately, then again every `intervalMs`.
 *
 * Two guards keep background work off the critical path:
 *  - a hidden tab never fires a poll (no network, no re-render while the user
 *    is elsewhere), and
 *  - a slow response cannot pile up overlapping requests.
 */
export function usePolling(callback: () => void | Promise<void>, intervalMs: number, deps: readonly unknown[] = []): void {
  const latest = useRef(callback);

  useEffect(() => {
    latest.current = callback;
  });

  useEffect(() => {
    let timer: number | undefined;
    let running = false;
    let cancelled = false;

    const tick = async () => {
      if (cancelled || running) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      running = true;
      try {
        await latest.current();
      } catch {
        /* Pages surface their own errors; one failure must not kill the loop. */
      } finally {
        running = false;
      }
      if (!cancelled) timer = window.setTimeout(tick, intervalMs);
    };

    void tick();
    const onVisibility = () => {
      if (!cancelled && document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, ...deps]);
}
