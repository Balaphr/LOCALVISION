import { useEffect } from "react";

export interface RealtimeMessage { type: string; [key: string]: unknown; }

interface Options {
  /** Realtime is only useful inside an authenticated workspace. */
  enabled?: boolean;
  /** Give up after this many failed connections instead of retrying forever. */
  maxAttempts?: number;
}

const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/**
 * Keeps one WebSocket open and reconnects with exponential backoff.
 *
 * A flat retry interval burns CPU, battery and console noise forever when the
 * socket endpoint is unavailable (a common local-development case). Backoff
 * caps the cost, and `maxAttempts` stops the loop entirely so a dead endpoint
 * cannot keep the page busy for the whole session.
 */
export function useRealtime(onMessage: (message: RealtimeMessage) => void, { enabled = true, maxAttempts = 10 }: Options = {}): void {
  useEffect(() => {
    if (!enabled) return;
    let socket: WebSocket | null = null;
    let timer: number | undefined;
    let attempts = 0;
    let active = true;
    let closedByClient = false;

    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const url = `${protocol}://${window.location.host}/api/ws`;

    const schedule = () => {
      if (!active) return;
      const delay = Math.min(BASE_DELAY_MS * 2 ** attempts, MAX_DELAY_MS);
      attempts += 1;
      if (attempts > maxAttempts) return;
      timer = window.setTimeout(connect, delay);
    };

    const connect = () => {
      if (!active) return;
      socket = new WebSocket(url);
      socket.onmessage = event => {
        try {
          onMessage(JSON.parse(event.data) as RealtimeMessage);
        } catch {
          /* Ignore malformed frames. */
        }
      };
      socket.onerror = () => {
        // onclose always follows; let it own the reconnect decision.
      };
      socket.onclose = () => {
        if (active && !closedByClient) schedule();
      };
    };

    connect();
    return () => {
      active = false;
      closedByClient = true;
      if (timer !== undefined) window.clearTimeout(timer);
      socket?.close();
    };
  }, [onMessage, enabled, maxAttempts]);
}
