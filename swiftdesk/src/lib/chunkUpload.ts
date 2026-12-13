import { apiUrl } from './basePath';
import { getAuthToken } from './api';
import type { RemoteFileEntry } from '../types';

export interface UploadProgressInfo {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSec: number;
  etaSec: number;
}

const SINGLE_SHOT_THRESHOLD = 1024 * 1024; // <= 1 MB sent in 1 fast request
const DEFAULT_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB binary chunks for large files

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getAuthToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra || {}),
  };
}

/**
 * Streams ANY file (unrestricted size, type, or extension) to the remote desk folder.
 * Uses 1-shot multipart for <= 1 MB files, and raw binary 4 MB chunked streaming for larger files
 * so UI never lags, RAM stays tiny, and huge transfers pass cleanly through Nginx reverse proxies.
 */
export async function uploadFileSmart(opts: {
  deskId: string;
  file: File;
  relativePath: string;
  signal?: AbortSignal;
  onProgress?: (info: UploadProgressInfo) => void;
}): Promise<RemoteFileEntry> {
  const { deskId, file, relativePath, signal, onProgress } = opts;
  const totalBytes = file.size;
  const startedAt = performance.now();

  const report = (loaded: number) => {
    if (!onProgress) return;
    const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
    const bytesPerSec = loaded / elapsedSec;
    const remaining = Math.max(0, totalBytes - loaded);
    const etaSec = bytesPerSec > 0 ? Math.ceil(remaining / bytesPerSec) : 0;
    const percent = totalBytes === 0 ? 100 : Math.min(100, Math.round((loaded / totalBytes) * 100));
    onProgress({ loadedBytes: loaded, totalBytes, percent, bytesPerSec, etaSec });
  };

  report(0);

  // Small files (including 0-byte files): instant single XHR upload with progress
  if (totalBytes <= SINGLE_SHOT_THRESHOLD) {
    return new Promise<RemoteFileEntry>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const url = apiUrl(`/api/remote-fs/${encodeURIComponent(deskId)}/upload`);
      xhr.open('POST', url, true);
      const token = getAuthToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      const onAbort = () => xhr.abort();
      if (signal) {
        if (signal.aborted) {
          xhr.abort();
          return reject(new Error('Transfer cancelled'));
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) report(evt.loaded);
      };
      xhr.onload = () => {
        signal?.removeEventListener('abort', onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          report(totalBytes);
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            resolve({ name: file.name, path: relativePath, isDir: false, size: totalBytes, modifiedAt: Date.now() });
          }
        } else {
          let msg = `Upload failed (${xhr.status})`;
          try {
            msg = JSON.parse(xhr.responseText)?.error || msg;
          } catch {
            // ignore
          }
          reject(new Error(msg));
        }
      };
      xhr.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Network error during upload'));
      };
      xhr.onabort = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Transfer cancelled'));
      };

      const fd = new FormData();
      fd.append('relativePath', relativePath);
      fd.append('file', file, file.name);
      xhr.send(fd);
    });
  }

  // Larger files (> 1 MB): zero-lag raw binary chunked streaming
  const initRes = await fetch(apiUrl(`/api/remote-fs/${encodeURIComponent(deskId)}/upload-init`), {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ relativePath, name: file.name, size: totalBytes }),
    signal,
  });
  if (!initRes.ok) {
    const err = await initRes.json().catch(() => ({}));
    throw new Error(err.error || `Upload init failed (${initRes.status})`);
  }
  const { uploadId, chunkSize: srvChunk } = await initRes.json();
  const chunkSize = Number(srvChunk) || DEFAULT_CHUNK_SIZE;

  try {
    let offset = 0;
    while (offset < totalBytes) {
      if (signal?.aborted) throw new Error('Transfer cancelled');
      const end = Math.min(totalBytes, offset + chunkSize);
      const slice = file.slice(offset, end);

      const chunkRes = await fetch(
        apiUrl(`/api/remote-fs/${encodeURIComponent(deskId)}/upload-chunk/${encodeURIComponent(uploadId)}?offset=${offset}`),
        {
          method: 'PUT',
          headers: authHeaders({ 'Content-Type': 'application/octet-stream' }),
          body: slice,
          signal,
        }
      );
      if (!chunkRes.ok) {
        const err = await chunkRes.json().catch(() => ({}));
        throw new Error(err.error || `Chunk error at ${offset} (${chunkRes.status})`);
      }

      offset = end;
      report(offset);

      // Yield briefly to event loop so 60 FPS remote canvas & mouse never hitch!
      await new Promise((r) => setTimeout(r, 0));
    }

    const doneRes = await fetch(
      apiUrl(`/api/remote-fs/${encodeURIComponent(deskId)}/upload-complete/${encodeURIComponent(uploadId)}`),
      {
        method: 'POST',
        headers: authHeaders(),
        signal,
      }
    );
    if (!doneRes.ok) {
      const err = await doneRes.json().catch(() => ({}));
      throw new Error(err.error || `Finalize failed (${doneRes.status})`);
    }
    report(totalBytes);
    return doneRes.json();
  } catch (err) {
    // Abort server temp file cleanly
    fetch(
      apiUrl(`/api/remote-fs/${encodeURIComponent(deskId)}/upload-abort/${encodeURIComponent(uploadId)}`),
      { method: 'DELETE', headers: authHeaders() }
    ).catch(() => {});
    throw err;
  }
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}
