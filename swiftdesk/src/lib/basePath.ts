import type { AppSettings } from '../types';

/**
 * Automatically detects if SwiftDesk is mounted under '/swiftdesk'
 * (e.g. https://balasoftware.in/swiftdesk/) or at root '/'.
 * Zero collision with any existing app running on '/'.
 */
export function getBasePath(): string {
  if (typeof window === 'undefined') return '';
  const path = window.location.pathname;
  if (path === '/swiftdesk' || path.startsWith('/swiftdesk/')) {
    return '/swiftdesk';
  }
  return '';
}

export function apiUrl(endpoint: string): string {
  const clean = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${getBasePath()}${clean}`;
}

// Direct-to-origin relay (see server getWsPublicUrl): on the public
// balasoftware.in host the Worker (swiftdesk-proxy) cannot fetch-proxy a
// WebSocket Upgrade (error 1101), so signaling goes straight to the Tunnel
// hostname desk-origin.balasoftware.in which ingresses /swiftdesk/ws → :3045.
const WS_DIRECT_HOSTS = new Set(['balasoftware.in', 'www.balasoftware.in']);

export function wsEndpointUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (WS_DIRECT_HOSTS.has(window.location.hostname)) {
    return `${proto}//desk-origin.balasoftware.in${getBasePath()}/ws`;
  }
  return `${proto}//${window.location.host}${getBasePath()}/ws`;
}

export function appBaseUrl(): string {
  const base = getBasePath();
  return `${window.location.origin}${base}/`;
}

export function buildIceServers(settings: AppSettings): RTCIceServer[] {
  const list: RTCIceServer[] = [];
  const stuns =
    settings.stunServers?.length > 0
      ? settings.stunServers
      : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];
  for (const s of stuns) {
    const trimmed = s.trim();
    if (trimmed) list.push({ urls: trimmed });
  }
  if (settings.turnEnabled && settings.turnUrl?.trim()) {
    const urls = settings.turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      const turnEntry: RTCIceServer = { urls };
      if (settings.turnUsername?.trim()) turnEntry.username = settings.turnUsername.trim();
      if (settings.turnCredential?.trim()) turnEntry.credential = settings.turnCredential.trim();
      list.push(turnEntry);
    }
  }
  return list;
}
