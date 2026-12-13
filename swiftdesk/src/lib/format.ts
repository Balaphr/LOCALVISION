export function formatDeskId(raw: string): string {
  const digits = String(raw || '').replace(/\s+/g, '');
  if (/^\d{9}$/.test(digits)) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return raw;
}

export function normalizeDeskId(raw: string): string {
  return String(raw || '').replace(/\s+/g, '').replace(/-/g, '').trim().toLowerCase();
}

export function generateRandomDeskId(): string {
  const n = Math.floor(100000000 + Math.random() * 899999999);
  return String(n);
}

export function getOrCreateLocalDeskId(): string {
  const KEY = 'swiftdesk_local_id';
  // Allow ?newpeer=1 so "Open 2nd Peer Tab" gets a distinct 9-digit Desk ID!
  const params = new URLSearchParams(window.location.search);
  if (params.get('newpeer') === '1') {
    const ssKey = 'swiftdesk_tab_peer_id';
    let id = sessionStorage.getItem(ssKey);
    if (!id || !/^\d{9}$/.test(id)) {
      id = generateRandomDeskId();
      sessionStorage.setItem(ssKey, id);
    }
    return id;
  }
  let id = localStorage.getItem(KEY);
  if (!id || !/^\d{9}$/.test(id)) {
    id = generateRandomDeskId();
    localStorage.setItem(KEY, id);
  }
  return id;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeTime(ts: number | null | undefined): string {
  if (!ts) return 'Never';
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 86_400_000 * 7) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function detectBrowserOs(): { os: string; osLabel: string; name: string } {
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return { os: 'windows', osLabel: 'Windows · Browser', name: 'Windows Web Desk' };
  if (/Mac OS X|Macintosh/i.test(ua)) return { os: 'macos', osLabel: 'macOS · Browser', name: 'macOS Web Desk' };
  if (/Android/i.test(ua)) return { os: 'linux', osLabel: 'Android · Browser', name: 'Android Web Desk' };
  if (/iPhone|iPad/i.test(ua)) return { os: 'macos', osLabel: 'iOS · Browser', name: 'iOS Web Desk' };
  if (/Linux/i.test(ua)) return { os: 'linux', osLabel: 'Linux · Browser', name: 'Linux Web Desk' };
  return { os: 'browser', osLabel: 'Web Browser', name: 'Web Desk' };
}
