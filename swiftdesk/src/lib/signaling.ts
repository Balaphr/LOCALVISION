import { wsEndpointUrl } from './basePath';

export type SignalMessage = Record<string, any> & { type: string };
type Listener = (msg: SignalMessage) => void;
type StatusListener = (status: 'connecting' | 'online' | 'offline', rttMs: number | null) => void;

export class SignalingClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<StatusListener>();
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private registrationPayload: SignalMessage | null = null;
  private destroyed = false;
  public status: 'connecting' | 'online' | 'offline' = 'offline';
  public rttMs: number | null = null;

  public connect(reg: {
    deskId: string;
    alias?: string;
    name: string;
    os: string;
    osLabel: string;
  }) {
    this.registrationPayload = {
      type: 'register',
      role: 'browser',
      monitors: 1,
      ...reg,
    };
    this.destroyed = false;
    this.openSocket();
  }

  public updateRegistration(patch: { alias?: string; deskId?: string; name?: string }) {
    if (!this.registrationPayload) return;
    this.registrationPayload = { ...this.registrationPayload, ...patch };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send(this.registrationPayload);
    }
  }

  private openSocket() {
    if (this.destroyed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.setStatus('connecting', this.rttMs);
    const url = wsEndpointUrl();

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.registrationPayload) {
          ws.send(JSON.stringify(this.registrationPayload));
        }
        this.setStatus('online', this.rttMs ?? 8);
        this.startPing();
      };

      ws.onmessage = (evt) => {
        try {
          const msg: SignalMessage = JSON.parse(evt.data);
          if (msg.type === 'pong' && typeof msg.ts === 'number') {
            const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
            this.rttMs = rtt;
            this.setStatus('online', rtt);
            return;
          }
          for (const fn of this.listeners) fn(msg);
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        this.stopPing();
        this.ws = null;
        if (!this.destroyed) {
          this.setStatus('offline', null);
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // close event will follow
      };
    } catch {
      this.setStatus('offline', null);
      this.scheduleReconnect();
    }
  }

  private startPing() {
    this.stopPing();
    const doPing = () => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      }
    };
    doPing();
    this.pingTimer = window.setInterval(doPing, 4000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      this.openSocket();
    }, 2200);
  }

  private setStatus(status: 'connecting' | 'online' | 'offline', rttMs: number | null) {
    this.status = status;
    this.rttMs = rttMs;
    for (const fn of this.statusListeners) fn(status, rttMs);
  }

  public send(msg: SignalMessage): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  public onMessage(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  public onStatus(fn: StatusListener): () => void {
    this.statusListeners.add(fn);
    fn(this.status, this.rttMs);
    return () => this.statusListeners.delete(fn);
  }

  public disconnect() {
    this.destroyed = true;
    this.stopPing();
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }
}

export const signaling = new SignalingClient();
