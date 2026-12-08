/**
 * Subpath-aware API helper for https://balasoftware.com/driveself
 * Works seamlessly both at /driveself/ (production Nginx) and / (sandbox preview)
 */
const TOKEN_KEY = 'driveself_auth_token';

export function detectBasePath(): string {
  if (typeof window === 'undefined') return '';
  const p = window.location.pathname || '/';
  if (p === '/driveself' || p.startsWith('/driveself/')) {
    return '/driveself';
  }
  return '';
}

export function getAuthToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function apiUrl(path: string): string {
  const base = detectBasePath();
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${base}/api${clean}`;
}

export function mediaStreamUrl(id: string): string {
  const token = getAuthToken();
  const q = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${apiUrl(`/media/${encodeURIComponent(id)}/stream`)}${q}`;
}

export function mediaThumbUrl(id: string): string {
  const token = getAuthToken();
  const q = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${apiUrl(`/media/${encodeURIComponent(id)}/thumb`)}${q}`;
}

export function mediaDownloadUrl(id: string): string {
  const token = getAuthToken();
  const q = token ? `?token=${encodeURIComponent(token)}` : '';
  return `${apiUrl(`/media/${encodeURIComponent(id)}/download`)}${q}`;
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(apiUrl(path), { ...init, headers });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(json?.error || json?.message || `Request failed (${res.status})`);
  }
  return json as T;
}

export const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB binary chunks (unlimited file size!)

export async function uploadFileChunked(opts: {
  file: File;
  title: string;
  description?: string;
  albumId?: string;
  featured?: boolean;
  tags?: string;
  camera?: string;
  location?: string;
  width?: number;
  height?: number;
  duration?: number;
  thumbDataUrl?: string | null;
  onProgress?: (pct: number, speedBps: number) => void;
}) {
  const { file } = opts;
  const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
  const init = await apiFetch<{ uploadId: string }>('/uploads/init', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      totalChunks,
      title: opts.title,
      description: opts.description || '',
      albumId: opts.albumId || '',
      featured: Boolean(opts.featured),
      tags: opts.tags || '',
      camera: opts.camera || '',
      location: opts.location || '',
      width: opts.width || 0,
      height: opts.height || 0,
      duration: opts.duration || 0,
    }),
  });

  const startedAt = performance.now();
  let uploadedBytes = 0;
  const token = getAuthToken();

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(file.size, start + CHUNK_SIZE);
    const slice = file.slice(start, end);
    const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(apiUrl(`/uploads/${init.uploadId}/chunk/${i}`), {
      method: 'PUT',
      headers,
      body: slice,
    });
    if (!res.ok) {
      throw new Error(`Chunk ${i + 1}/${totalChunks} failed (HTTP ${res.status})`);
    }
    uploadedBytes += slice.size;
    const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
    const pct = Math.min(97, Math.round((uploadedBytes / Math.max(1, file.size)) * 97));
    opts.onProgress?.(pct, uploadedBytes / elapsedSec);
  }

  const done = await apiFetch('/uploads/' + init.uploadId + '/complete', {
    method: 'POST',
    body: JSON.stringify({
      title: opts.title,
      description: opts.description || '',
      albumId: opts.albumId || '',
      featured: Boolean(opts.featured),
      width: opts.width || 0,
      height: opts.height || 0,
      duration: opts.duration || 0,
      thumbDataUrl: opts.thumbDataUrl || null,
    }),
  });
  opts.onProgress?.(100, file.size / Math.max(0.05, (performance.now() - startedAt) / 1000));
  return done;
}
