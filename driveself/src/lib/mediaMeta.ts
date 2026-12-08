import type { MediaType } from '../types';

export function inferType(file: File): MediaType {
  const m = (file.type || '').toLowerCase();
  const n = (file.name || '').toLowerCase();
  if (m.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|m4v|ogv|3gp|ts)$/.test(n)) return 'video';
  if (m.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|avif|heic|heif|bmp|svg|tiff?)$/.test(n)) return 'photo';
  return 'file';
}

export function cleanTitle(filename: string): string {
  return (
    filename
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'Untitled Media'
  );
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[i]}`;
}

export function formatDuration(sec: number): string {
  if (!sec || !isFinite(sec) || sec <= 0) return '0:00';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function formatRelativeDate(iso: string): string {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function extractMediaMetadata(
  file: File,
  type: MediaType,
): Promise<{ previewUrl: string | null; thumbDataUrl: string | null; width: number; height: number; duration: number }> {
  return new Promise((resolve) => {
    if (type === 'photo') {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let thumbDataUrl: string | null = null;
        try {
          const maxW = 640;
          const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth));
          const cw = Math.max(1, Math.round(img.naturalWidth * scale));
          const ch = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, cw, ch);
            thumbDataUrl = canvas.toDataURL('image/jpeg', 0.82);
          }
        } catch {
          thumbDataUrl = null;
        }
        resolve({ previewUrl: url, thumbDataUrl, width: img.naturalWidth, height: img.naturalHeight, duration: 0 });
      };
      img.onerror = () => resolve({ previewUrl: url, thumbDataUrl: null, width: 0, height: 0, duration: 0 });
      img.src = url;
      return;
    }

    if (type === 'video') {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      let settled = false;
      const done = (w = 0, h = 0, dur = 0, thumb: string | null = null) => {
        if (settled) return;
        settled = true;
        resolve({ previewUrl: url, thumbDataUrl: thumb, width: w, height: h, duration: Math.round(dur) });
      };
      const timer = setTimeout(() => done(video.videoWidth || 0, video.videoHeight || 0, video.duration || 0, null), 4000);
      video.onloadedmetadata = () => {
        const target = video.duration > 0.6 ? Math.min(1.0, video.duration * 0.25) : 0;
        try {
          video.currentTime = target;
        } catch {
          clearTimeout(timer);
          done(video.videoWidth, video.videoHeight, video.duration, null);
        }
      };
      video.onseeked = () => {
        clearTimeout(timer);
        let thumb: string | null = null;
        try {
          const maxW = 640;
          const vw = video.videoWidth || 640;
          const vh = video.videoHeight || 360;
          const scale = Math.min(1, maxW / Math.max(1, vw));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(vw * scale));
          canvas.height = Math.max(1, Math.round(vh * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            thumb = canvas.toDataURL('image/jpeg', 0.84);
          }
        } catch {
          thumb = null;
        }
        done(video.videoWidth, video.videoHeight, video.duration, thumb);
      };
      video.onerror = () => {
        clearTimeout(timer);
        done(0, 0, 0, null);
      };
      video.src = url;
      return;
    }

    resolve({ previewUrl: null, thumbDataUrl: null, width: 0, height: 0, duration: 0 });
  });
}

// Recursive folder + file DataTransfer extractor
export async function collectDroppedFiles(dt: DataTransfer): Promise<File[]> {
  const out: File[] = [];
  const items = Array.from(dt.items || []);
  const entries = items
    .map((it) => (typeof (it as any).webkitGetAsEntry === 'function' ? (it as any).webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length === 0) {
    return Array.from(dt.files || []);
  }

  async function walk(entry: any): Promise<void> {
    if (entry.isFile) {
      await new Promise<void>((res) => {
        entry.file(
          (f: File) => {
            out.push(f);
            res();
          },
          () => res(),
        );
      });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      await new Promise<void>((res) => {
        const readBatch = () => {
          reader.readEntries(
            async (batch: any[]) => {
              if (!batch || batch.length === 0) return res();
              for (const child of batch) await walk(child);
              readBatch();
            },
            () => res(),
          );
        };
        readBatch();
      });
    }
  }

  for (const e of entries) await walk(e);
  return out;
}
