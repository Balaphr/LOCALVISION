/**
 * DriveSelf Express Server — Subpath Isolated for https://balasoftware.in/driveself
 * - Dual-mounts at BASE_PATH (/driveself) + root (/) for sandbox preview
 * - Set SUBPATH_ONLY=true in production (127.0.0.1:3046) so root site stays untouched
 * - Unrestricted 4 MB binary chunked uploads + single-shot multipart + external API key upload
 * - HTTP 206 Partial Content Range streaming (local disk & authenticated cloud storage proxy)
 * - AES-256-GCM encrypted manual Storage API Key vault (8 providers)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import {
  createStore,
  hashApiKey,
  hashPassword,
  verifyPassword,
} from './store.js';
import {
  deleteFileFromCloud,
  getSafeStorageConfig,
  mergeAndEncryptStorageConfig,
  proxyCloudStream,
  testStorageConnection,
  uploadFileToCloud,
} from './cloud_storage.js';
import { getDeployTemplates } from './deploy_templates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, 'data');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3001);
const BASE_PATH = ('/' + (process.env.BASE_PATH || '/driveself').replace(/^\/+|\/+$/g, '')).replace(/^\/$/, '');
const SUBPATH_ONLY = String(process.env.SUBPATH_ONLY || 'false').toLowerCase() === 'true';

const store = createStore(DATA_DIR);

// In-memory auth sessions (token -> { userId, email, role, name, exp })
const sessions = new Map();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// In-memory chunked upload tracker
const activeUploads = new Map();

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'file')).replace(/[\0<>:"/\\|?*\x00-\x1f]/g, '_');
  const trimmed = base.trim().slice(0, 180);
  return trimmed || 'untitled';
}

function safeExt(filename, mimeType = '') {
  const ext = path.extname(filename || '').toLowerCase().replace(/[^.a-z0-9]/g, '');
  if (ext && ext.length <= 10) return ext;
  const map = {
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'video/x-matroska': '.mkv',
    'video/ogg': '.ogv',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/avif': '.avif',
    'image/svg+xml': '.svg',
  };
  return map[mimeType] || '';
}

function inferMediaType(mimeType = '', filename = '') {
  const m = String(mimeType).toLowerCase();
  const ext = path.extname(filename || '').toLowerCase();
  if (m.startsWith('video/') || ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v', '.ogv', '.3gp', '.ts'].includes(ext)) {
    return 'video';
  }
  if (m.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.heic', '.heif', '.bmp', '.svg', '.tiff', '.raw', '.dng', '.cr2', '.nef', '.arw'].includes(ext)) {
    return 'photo';
  }
  return 'file';
}

function getAuthSession(req) {
  const hdr = req.headers.authorization || '';
  const bearer = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
  const token = bearer || req.headers['x-driveself-token'] || req.query.token || '';
  if (!token || !sessions.has(token)) return null;
  const s = sessions.get(token);
  if (Date.now() > s.exp) {
    sessions.delete(token);
    return null;
  }
  return s;
}

function requireAuthIfEnabled(req, res, next) {
  const st = store.getState();
  if (!st.settings.requireLogin) return next();
  const sess = getAuthSession(req);
  if (!sess) return res.status(401).json({ error: 'Authentication required' });
  req.user = sess;
  return next();
}

function verifyExternalApiKey(req) {
  const raw =
    req.headers['x-driveself-key'] ||
    (String(req.headers.authorization || '').startsWith('Bearer ds_live_')
      ? String(req.headers.authorization).slice(7).trim()
      : '');
  if (!raw || typeof raw !== 'string') return null;
  const hash = hashApiKey(raw.trim());
  const st = store.getState();
  const found = st.apiKeys.find((k) => k.hash === hash && !k.revoked);
  if (!found) return null;
  found.lastUsedAt = new Date().toISOString();
  found.usageCount = (found.usageCount || 0) + 1;
  store.save();
  return found;
}

function saveBase64Thumb(mediaId, dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const ext = match[1] === 'png' ? '.png' : match[1] === 'webp' ? '.webp' : '.jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > 8 * 1024 * 1024) return null;
  const thumbName = `thumb_${mediaId}${ext}`;
  fs.writeFileSync(path.join(store.thumbsDir, thumbName), buf);
  return thumbName;
}

function safeTitleFromFilename(name) {
  return sanitizeFilename(name)
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Untitled Media';
}

async function syncMediaItemToCloud(item) {
  const st = store.getState();
  const cfg = st.storage;
  if (!cfg || cfg.provider === 'local' || !cfg.enabled) {
    item.cloud = { provider: 'local', status: 'local', key: null, url: null, error: null, syncedAt: null };
    store.save();
    return item.cloud;
  }
  const localPath = path.join(store.mediaDir, item.storedName);
  if (!fs.existsSync(localPath)) {
    throw new Error('Local source file not found for sync');
  }
  item.cloud = { ...(item.cloud || {}), provider: cfg.provider, status: 'syncing', error: null };
  store.save();

  try {
    const result = await uploadFileToCloud({
      rawConfig: cfg,
      dataDir: store.dataDir,
      localPath,
      storedName: item.storedName,
      originalName: item.originalName,
      mimeType: item.mimeType,
    });
    item.cloud = {
      provider: result.provider,
      status: 'synced',
      key: result.key,
      resourceType: result.resourceType || undefined,
      url: result.url || null,
      error: null,
      syncedAt: result.syncedAt || new Date().toISOString(),
    };
    if (cfg.syncMode === 'cloud_only') {
      try {
        fs.unlinkSync(localPath);
        item.localAvailable = false;
      } catch {
        // keep localAvailable true if unlink fails
      }
    }
    store.addAudit('cloud.sync', `Synced "${item.title}" → ${cfg.provider.toUpperCase()} (${result.key})`);
    store.save();
    return item.cloud;
  } catch (err) {
    item.cloud = {
      ...(item.cloud || {}),
      provider: cfg.provider,
      status: 'error',
      error: err?.message || String(err),
    };
    store.addAudit('cloud.sync_error', `Sync failed for "${item.title}": ${item.cloud.error}`);
    store.save();
    throw err;
  }
}

function triggerAutoSyncIfConfigured(item) {
  const cfg = store.getState().storage;
  if (!cfg || cfg.provider === 'local' || !cfg.enabled) return;
  if (cfg.syncMode === 'manual' || !cfg.autoSyncOnUpload) return;
  syncMediaItemToCloud(item).catch(() => {
    // recorded on item.cloud.error and audit log
  });
}

function computeStats() {
  const st = store.getState();
  const active = st.media.filter((m) => !m.trashedAt);
  const trashed = st.media.filter((m) => Boolean(m.trashedAt));
  const videos = active.filter((m) => m.type === 'video');
  const photos = active.filter((m) => m.type === 'photo');
  const files = active.filter((m) => m.type === 'file');
  const featured = active.filter((m) => m.featured);
  const favorites = active.filter((m) => m.favorite);
  const synced = active.filter((m) => m.cloud?.status === 'synced');

  const totalBytes = active.reduce((s, m) => s + (m.size || 0), 0);
  const videoBytes = videos.reduce((s, m) => s + (m.size || 0), 0);
  const photoBytes = photos.reduce((s, m) => s + (m.size || 0), 0);
  const trashBytes = trashed.reduce((s, m) => s + (m.size || 0), 0);
  const totalViews = active.reduce((s, m) => s + (m.views || 0), 0);

  return {
    totalItems: active.length,
    videoCount: videos.length,
    photoCount: photos.length,
    fileCount: files.length,
    featuredCount: featured.length,
    favoriteCount: favorites.length,
    trashCount: trashed.length,
    albumCount: st.albums.length,
    syncedCount: synced.length,
    totalBytes,
    videoBytes,
    photoBytes,
    trashBytes,
    totalViews,
    quotaBytes: st.settings.storageQuotaBytes || 100 * 1024 * 1024 * 1024,
  };
}

function serveFileWithRange(filePath, mimeType, req, res, downloadName = null) {
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Media file missing on disk' });
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  if (downloadName) {
    const clean = sanitizeFilename(downloadName);
    res.setHeader('Content-Disposition', `attachment; filename="${clean}"`);
  }

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).end();
    }
    let start = m[1] ? parseInt(m[1], 10) : 0;
    let end = m[2] ? parseInt(m[2], 10) : fileSize - 1;
    if (!m[1] && m[2]) {
      const suffix = parseInt(m[2], 10);
      start = Math.max(0, fileSize - suffix);
      end = fileSize - 1;
    }
    if (isNaN(start) || isNaN(end) || start < 0 || end >= fileSize || start > end) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).end();
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => res.end());
    return stream.pipe(res);
  }

  res.status(200);
  res.setHeader('Content-Length', String(fileSize));
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.end());
  return stream.pipe(res);
}

// Unrestricted multer disk upload for single-shot and external API uploads
const singleUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, store.mediaDir),
    filename: (_req, file, cb) => {
      const id = `ds-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
      const ext = safeExt(file.originalname, file.mimetype);
      cb(null, `${id}${ext}`);
    },
  }),
});

function buildApiRouter() {
  const r = express.Router();
  r.use(express.json({ limit: '16mb' }));

  // Health probe
  r.get('/health', (_req, res) => {
    const st = store.getState();
    res.json({
      ok: true,
      service: 'driveself',
      brand: st.settings.brandName,
      basePath: BASE_PATH,
      subpathOnly: SUBPATH_ONLY,
      storageProvider: st.storage.provider,
      storageConnected: Boolean(st.storage.connected),
      items: st.media.filter((m) => !m.trashedAt).length,
      uptimeSec: Math.round(process.uptime()),
      now: new Date().toISOString(),
    });
  });

  // Bootstrap payload
  r.get('/bootstrap', (req, res) => {
    const st = store.getState();
    const sess = getAuthSession(req);
    const locked = Boolean(st.settings.requireLogin && !sess);
    res.json({
      locked,
      user: sess ? { id: sess.userId, name: sess.name, email: sess.email, role: sess.role } : null,
      settings: st.settings,
      basePath: BASE_PATH,
      storage: locked ? { provider: st.storage.provider, connected: st.storage.connected } : getSafeStorageConfig(st.storage, store.dataDir),
      albums: locked ? [] : st.albums,
      media: locked ? [] : st.media,
      stats: locked ? null : computeStats(),
      apiKeys: locked
        ? []
        : st.apiKeys.map(({ hash, ...rest }) => rest),
      audit: locked ? [] : st.audit.slice(0, 60),
    });
  });

  // Auth routes
  r.post('/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    const st = store.getState();
    const u = st.users.find((x) => x.email.toLowerCase() === String(email || '').trim().toLowerCase());
    if (!u || !verifyPassword(String(password || ''), u.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { userId: u.id, email: u.email, role: u.role, name: u.name, exp: Date.now() + SESSION_TTL_MS });
    store.addAudit('auth.login', `Signed in as ${u.email}`, u.email);
    store.save();
    return res.json({ token, user: { id: u.id, name: u.name, email: u.email, role: u.role } });
  });

  r.post('/auth/logout', (req, res) => {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  r.post('/auth/password', requireAuthIfEnabled, (req, res) => {
    const { email, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const st = store.getState();
    const targetEmail = (email || req.user?.email || 'admin@balasoftware.in').toLowerCase();
    const u = st.users.find((x) => x.email.toLowerCase() === targetEmail);
    if (!u) return res.status(404).json({ error: 'User not found' });
    u.passwordHash = hashPassword(String(newPassword));
    store.addAudit('auth.password', `Password updated for ${u.email}`);
    store.save();
    res.json({ ok: true });
  });

  // External developer API upload (authenticated via X-DriveSelf-Key)
  r.post('/external/upload', (req, res, next) => {
    const keyRec = verifyExternalApiKey(req);
    if (!keyRec) {
      return res.status(401).json({ error: 'Invalid or missing X-DriveSelf-Key header' });
    }
    req.apiKeyRecord = keyRec;
    return next();
  }, singleUpload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Missing multipart "file" field' });
    const st = store.getState();
    const id = path.parse(req.file.filename).name;
    const type = inferMediaType(req.file.mimetype, req.file.originalname);
    const featured = String(req.body.featured || 'false').toLowerCase() === 'true';
    const item = {
      id,
      title: String(req.body.title || safeTitleFromFilename(req.file.originalname)).slice(0, 120),
      description: String(req.body.description || '').slice(0, 600),
      type,
      mimeType: req.file.mimetype || 'application/octet-stream',
      storedName: req.file.filename,
      originalName: sanitizeFilename(req.file.originalname),
      thumbName: type === 'photo' ? req.file.filename : null,
      thumbAvailable: type === 'photo',
      width: Number(req.body.width) || 0,
      height: Number(req.body.height) || 0,
      duration: Number(req.body.duration) || 0,
      size: req.file.size,
      albumId: req.body.albumId || (type === 'video' ? 'alb-cinema' : 'alb-studio'),
      featured,
      featuredOrder: featured ? 0 : 99,
      favorite: false,
      tags: String(req.body.tags || '')
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 12),
      camera: String(req.body.camera || 'External API Upload').slice(0, 80),
      location: String(req.body.location || '').slice(0, 80),
      views: 0,
      localAvailable: true,
      trashedAt: null,
      uploadedBy: `key:${req.apiKeyRecord.name}`,
      createdAt: new Date().toISOString(),
      cloud: { provider: 'local', status: 'local', key: null, url: null, error: null, syncedAt: null },
    };
    st.media.unshift(item);
    store.addAudit('api.upload', `Uploaded "${item.title}" via API key "${req.apiKeyRecord.name}"`, item.uploadedBy);
    store.save();
    triggerAutoSyncIfConfigured(item);
    res.status(201).json({ ok: true, item, streamPath: `${BASE_PATH}/api/media/${item.id}/stream` });
  });

  // Media listing
  r.get('/media', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const { type, albumId, featured, favorite, trash, q, sort } = req.query;
    const wantTrash = trash === 'true' || trash === '1';
    let list = st.media.filter((m) => (wantTrash ? Boolean(m.trashedAt) : !m.trashedAt));

    if (type && type !== 'all') list = list.filter((m) => m.type === type);
    if (albumId && albumId !== 'all') list = list.filter((m) => m.albumId === albumId);
    if (featured === 'true') list = list.filter((m) => m.featured);
    if (favorite === 'true') list = list.filter((m) => m.favorite);
    if (q && String(q).trim()) {
      const needle = String(q).trim().toLowerCase();
      list = list.filter(
        (m) =>
          (m.title || '').toLowerCase().includes(needle) ||
          (m.description || '').toLowerCase().includes(needle) ||
          (m.originalName || '').toLowerCase().includes(needle) ||
          (m.location || '').toLowerCase().includes(needle) ||
          (m.camera || '').toLowerCase().includes(needle) ||
          (m.tags || []).some((t) => t.toLowerCase().includes(needle)),
      );
    }

    switch (sort) {
      case 'oldest':
        list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        break;
      case 'largest':
        list.sort((a, b) => (b.size || 0) - (a.size || 0));
        break;
      case 'name':
        list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        break;
      case 'popular':
        list.sort((a, b) => (b.views || 0) - (a.views || 0));
        break;
      case 'featured':
        list.sort((a, b) => (a.featuredOrder ?? 99) - (b.featuredOrder ?? 99));
        break;
      default:
        list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        break;
    }

    res.json({ items: list, stats: computeStats() });
  });

  // Unrestricted 4 MB binary chunked uploads
  r.post('/uploads/init', requireAuthIfEnabled, (req, res) => {
    const {
      filename,
      mimeType,
      size,
      totalChunks,
      title,
      description,
      albumId,
      featured,
      favorite,
      tags,
      width,
      height,
      duration,
      camera,
      location,
    } = req.body || {};

    if (!filename) return res.status(400).json({ error: 'filename is required' });
    const cleanName = sanitizeFilename(filename);
    if (cleanName.includes('..')) return res.status(400).json({ error: 'Invalid filename' });

    const uploadId = crypto.randomUUID();
    const tmpDir = path.join(store.chunksDir, uploadId);
    fs.mkdirSync(tmpDir, { recursive: true });

    activeUploads.set(uploadId, {
      uploadId,
      tmpDir,
      originalName: cleanName,
      mimeType: String(mimeType || 'application/octet-stream'),
      expectedSize: Number(size) || 0,
      totalChunks: Math.max(1, Number(totalChunks) || 1),
      receivedChunks: new Set(),
      meta: {
        title: title ? String(title).trim().slice(0, 120) : safeTitleFromFilename(cleanName),
        description: String(description || '').trim().slice(0, 600),
        albumId: albumId || '',
        featured: Boolean(featured),
        favorite: Boolean(favorite),
        tags: Array.isArray(tags)
          ? tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 12)
          : String(tags || '')
              .split(',')
              .map((t) => t.trim().toLowerCase())
              .filter(Boolean)
              .slice(0, 12),
        width: Number(width) || 0,
        height: Number(height) || 0,
        duration: Number(duration) || 0,
        camera: String(camera || '').trim().slice(0, 80),
        location: String(location || '').trim().slice(0, 80),
      },
      createdAt: Date.now(),
    });

    res.json({ uploadId, chunkSize: 4 * 1024 * 1024 });
  });

  r.put(
    '/uploads/:uploadId/chunk/:index',
    requireAuthIfEnabled,
    express.raw({ type: '*/*', limit: '64mb' }),
    (req, res) => {
      const up = activeUploads.get(req.params.uploadId);
      if (!up) return res.status(404).json({ error: 'Upload session not found' });
      const idx = Number(req.params.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= up.totalChunks) {
        return res.status(400).json({ error: 'Invalid chunk index' });
      }
      const chunkPath = path.join(up.tmpDir, `chunk_${String(idx).padStart(6, '0')}`);
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      fs.writeFileSync(chunkPath, buf);
      up.receivedChunks.add(idx);
      res.json({ ok: true, index: idx, bytes: buf.length, received: up.receivedChunks.size, total: up.totalChunks });
    },
  );

  r.post('/uploads/:uploadId/complete', requireAuthIfEnabled, async (req, res) => {
    const up = activeUploads.get(req.params.uploadId);
    if (!up) return res.status(404).json({ error: 'Upload session not found' });
    if (up.receivedChunks.size < up.totalChunks) {
      return res.status(400).json({
        error: `Missing chunks: received ${up.receivedChunks.size} of ${up.totalChunks}`,
      });
    }

    const mediaId = `ds-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const ext = safeExt(up.originalName, up.mimeType);
    const storedName = `${mediaId}${ext}`;
    const finalPath = path.join(store.mediaDir, storedName);

    try {
      const out = fs.createWriteStream(finalPath);
      for (let i = 0; i < up.totalChunks; i++) {
        const cp = path.join(up.tmpDir, `chunk_${String(i).padStart(6, '0')}`);
        const data = fs.readFileSync(cp);
        if (!out.write(data)) {
          await new Promise((resolve) => out.once('drain', resolve));
        }
      }
      await new Promise((resolve, reject) => {
        out.end(() => resolve());
        out.on('error', reject);
      });
    } finally {
      try {
        fs.rmSync(up.tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup
      }
      activeUploads.delete(up.uploadId);
    }

    const stat = fs.statSync(finalPath);
    const type = inferMediaType(up.mimeType, up.originalName);
    const override = req.body || {};

    let thumbName = null;
    if (override.thumbDataUrl) {
      thumbName = saveBase64Thumb(mediaId, override.thumbDataUrl);
    } else if (type === 'photo') {
      thumbName = storedName;
    }

    const st = store.getState();
    const isFeatured = override.featured !== undefined ? Boolean(override.featured) : up.meta.featured;
    const item = {
      id: mediaId,
      title: override.title ? String(override.title).trim().slice(0, 120) : up.meta.title,
      description: override.description !== undefined ? String(override.description).trim().slice(0, 600) : up.meta.description,
      type,
      mimeType: up.mimeType,
      storedName,
      originalName: up.originalName,
      thumbName,
      thumbAvailable: Boolean(thumbName),
      width: Number(override.width) || up.meta.width || 0,
      height: Number(override.height) || up.meta.height || 0,
      duration: Number(override.duration) || up.meta.duration || 0,
      size: stat.size,
      albumId: override.albumId || up.meta.albumId || (type === 'video' ? 'alb-cinema' : 'alb-travel'),
      featured: isFeatured,
      featuredOrder: isFeatured ? 0 : 99,
      favorite: up.meta.favorite,
      tags: up.meta.tags,
      camera: up.meta.camera || (type === 'video' ? 'Uploaded Video' : 'Uploaded Photo'),
      location: up.meta.location || 'DriveSelf Vault',
      views: 0,
      localAvailable: true,
      trashedAt: null,
      uploadedBy: req.user?.email || 'admin@balasoftware.in',
      createdAt: new Date().toISOString(),
      cloud: { provider: 'local', status: 'local', key: null, url: null, error: null, syncedAt: null },
    };

    st.media.unshift(item);
    store.addAudit('media.upload', `Uploaded ${type} "${item.title}" (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
    store.save();

    // Auto-sync asynchronously if cloud API is connected
    triggerAutoSyncIfConfigured(item);

    res.status(201).json({ ok: true, item, stats: computeStats() });
  });

  r.delete('/uploads/:uploadId', requireAuthIfEnabled, (req, res) => {
    const up = activeUploads.get(req.params.uploadId);
    if (up) {
      try {
        fs.rmSync(up.tmpDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      activeUploads.delete(req.params.uploadId);
    }
    res.json({ ok: true });
  });

  // Single-shot multipart upload convenience route
  r.post('/media/upload', requireAuthIfEnabled, singleUpload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file provided' });
    const st = store.getState();
    const id = path.parse(req.file.filename).name;
    const type = inferMediaType(req.file.mimetype, req.file.originalname);
    const featured = String(req.body.featured || 'false') === 'true';
    let thumbName = null;
    if (req.body.thumbDataUrl) thumbName = saveBase64Thumb(id, req.body.thumbDataUrl);
    else if (type === 'photo') thumbName = req.file.filename;

    const item = {
      id,
      title: String(req.body.title || safeTitleFromFilename(req.file.originalname)).slice(0, 120),
      description: String(req.body.description || '').slice(0, 600),
      type,
      mimeType: req.file.mimetype || 'application/octet-stream',
      storedName: req.file.filename,
      originalName: sanitizeFilename(req.file.originalname),
      thumbName,
      thumbAvailable: Boolean(thumbName),
      width: Number(req.body.width) || 0,
      height: Number(req.body.height) || 0,
      duration: Number(req.body.duration) || 0,
      size: req.file.size,
      albumId: req.body.albumId || (type === 'video' ? 'alb-cinema' : 'alb-travel'),
      featured,
      featuredOrder: featured ? 0 : 99,
      favorite: false,
      tags: String(req.body.tags || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
      camera: String(req.body.camera || '').slice(0, 80),
      location: String(req.body.location || '').slice(0, 80),
      views: 0,
      localAvailable: true,
      trashedAt: null,
      uploadedBy: req.user?.email || 'admin@balasoftware.in',
      createdAt: new Date().toISOString(),
      cloud: { provider: 'local', status: 'local', key: null, url: null, error: null, syncedAt: null },
    };
    st.media.unshift(item);
    store.addAudit('media.upload', `Uploaded "${item.title}"`);
    store.save();
    triggerAutoSyncIfConfigured(item);
    res.status(201).json({ ok: true, item, stats: computeStats() });
  });

  // Stream media with full HTTP 206 Partial Content Range support (local OR cloud proxy)
  r.get('/media/:id/stream', requireAuthIfEnabled, async (req, res) => {
    const st = store.getState();
    const item = st.media.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });

    const localPath = path.join(store.mediaDir, item.storedName);
    if (item.localAvailable && fs.existsSync(localPath)) {
      return serveFileWithRange(localPath, item.mimeType, req, res);
    }
    if (item.cloud && item.cloud.status === 'synced') {
      try {
        const handled = await proxyCloudStream({
          rawConfig: st.storage,
          dataDir: store.dataDir,
          cloud: item.cloud,
          req,
          res,
          fallbackMime: item.mimeType,
        });
        if (handled) return;
      } catch (err) {
        return res.status(502).json({ error: `Cloud proxy failed: ${err?.message || err}` });
      }
    }
    return res.status(404).json({ error: 'Media binary unavailable locally or in cloud' });
  });

  // Poster thumbnail
  r.get('/media/:id/thumb', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const item = st.media.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).end();
    if (item.thumbName) {
      const tp = path.join(store.thumbsDir, item.thumbName);
      if (fs.existsSync(tp)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.sendFile(tp);
      }
      const mp = path.join(store.mediaDir, item.thumbName);
      if (fs.existsSync(mp)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.sendFile(mp);
      }
    }
    if (item.type === 'photo') {
      const lp = path.join(store.mediaDir, item.storedName);
      if (fs.existsSync(lp)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.sendFile(lp);
      }
    }
    return res.status(404).end();
  });

  // Download attachment
  r.get('/media/:id/download', requireAuthIfEnabled, async (req, res) => {
    const st = store.getState();
    const item = st.media.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });
    const localPath = path.join(store.mediaDir, item.storedName);
    if (item.localAvailable && fs.existsSync(localPath)) {
      return serveFileWithRange(localPath, item.mimeType, req, res, item.originalName || item.storedName);
    }
    if (item.cloud?.status === 'synced') {
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(item.originalName || item.storedName)}"`);
      const handled = await proxyCloudStream({
        rawConfig: st.storage,
        dataDir: store.dataDir,
        cloud: item.cloud,
        req,
        res,
        fallbackMime: item.mimeType,
      });
      if (handled) return;
    }
    res.status(404).json({ error: 'File unavailable' });
  });

  // Update media metadata / pin to featured / favorite / album
  r.patch('/media/:id', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const item = st.media.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });

    const { title, description, featured, favorite, albumId, tags, camera, location, featuredOrder } = req.body || {};
    if (typeof title === 'string' && title.trim()) item.title = title.trim().slice(0, 120);
    if (typeof description === 'string') item.description = description.trim().slice(0, 600);
    if (typeof featured === 'boolean') {
      item.featured = featured;
      if (featured && (item.featuredOrder ?? 99) >= 50) item.featuredOrder = 0;
      store.addAudit('media.featured', `${featured ? 'Pinned' : 'Unpinned'} "${item.title}" ${featured ? 'to' : 'from'} Featured Hero`);
    }
    if (typeof featuredOrder === 'number') item.featuredOrder = featuredOrder;
    if (typeof favorite === 'boolean') item.favorite = favorite;
    if (typeof albumId === 'string') item.albumId = albumId;
    if (Array.isArray(tags)) item.tags = tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 16);
    if (typeof camera === 'string') item.camera = camera.trim().slice(0, 80);
    if (typeof location === 'string') item.location = location.trim().slice(0, 80);

    store.save();
    res.json({ ok: true, item, stats: computeStats() });
  });

  // Increment play / view count
  r.post('/media/:id/view', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const item = st.media.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });
    item.views = (item.views || 0) + 1;
    store.save();
    res.json({ ok: true, views: item.views });
  });

  // Manual sync single media item to connected cloud storage
  r.post('/media/:id/sync', requireAuthIfEnabled, async (req, res) => {
    const st = store.getState();
    const item = st.media.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });
    if (st.storage.provider === 'local') {
      return res.status(400).json({ error: 'Connect a cloud storage API key in Settings → API Integration first.' });
    }
    try {
      const cloud = await syncMediaItemToCloud(item);
      res.json({ ok: true, item, cloud, stats: computeStats() });
    } catch (err) {
      res.status(502).json({ ok: false, error: err?.message || String(err), item });
    }
  });

  // Soft-delete to trash OR permanent delete (+ remote cloud delete)
  r.delete('/media/:id', requireAuthIfEnabled, async (req, res) => {
    const st = store.getState();
    const idx = st.media.findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Media not found' });
    const item = st.media[idx];
    const permanent = req.query.permanent === 'true' || Boolean(item.trashedAt);

    if (!permanent) {
      item.trashedAt = new Date().toISOString();
      store.addAudit('media.trash', `Moved "${item.title}" to Trash`);
      store.save();
      return res.json({ ok: true, trashed: true, item, stats: computeStats() });
    }

    // Permanent delete (keep seed files untouched if referenced by another item)
    st.media.splice(idx, 1);
    const sharedFile = st.media.some((m) => m.storedName === item.storedName);
    if (!sharedFile && item.storedName) {
      try {
        fs.unlinkSync(path.join(store.mediaDir, item.storedName));
      } catch {
        // ignore
      }
    }
    if (item.thumbName && item.thumbName.startsWith('thumb_')) {
      try {
        fs.unlinkSync(path.join(store.thumbsDir, item.thumbName));
      } catch {
        // ignore
      }
    }
    if (item.cloud?.status === 'synced') {
      await deleteFileFromCloud({ rawConfig: st.storage, dataDir: store.dataDir, cloud: item.cloud });
    }
    store.addAudit('media.delete', `Permanently deleted "${item.title}"`);
    store.save();
    res.json({ ok: true, deleted: true, stats: computeStats() });
  });

  r.post('/media/:id/restore', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const item = st.media.find((m) => m.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });
    item.trashedAt = null;
    store.addAudit('media.restore', `Restored "${item.title}" from Trash`);
    store.save();
    res.json({ ok: true, item, stats: computeStats() });
  });

  r.post('/trash/empty', requireAuthIfEnabled, async (_req, res) => {
    const st = store.getState();
    const trashed = st.media.filter((m) => Boolean(m.trashedAt));
    st.media = st.media.filter((m) => !m.trashedAt);
    for (const item of trashed) {
      const shared = st.media.some((m) => m.storedName === item.storedName);
      if (!shared && item.storedName) {
        try { fs.unlinkSync(path.join(store.mediaDir, item.storedName)); } catch {}
      }
      if (item.thumbName?.startsWith('thumb_')) {
        try { fs.unlinkSync(path.join(store.thumbsDir, item.thumbName)); } catch {}
      }
      if (item.cloud?.status === 'synced') {
        await deleteFileFromCloud({ rawConfig: st.storage, dataDir: store.dataDir, cloud: item.cloud });
      }
    }
    store.addAudit('trash.empty', `Emptied Trash (${trashed.length} item${trashed.length === 1 ? '' : 's'})`);
    store.save();
    res.json({ ok: true, removed: trashed.length, stats: computeStats() });
  });

  // Albums CRUD
  r.get('/albums', requireAuthIfEnabled, (_req, res) => {
    res.json({ albums: store.getState().albums });
  });

  r.post('/albums', requireAuthIfEnabled, (req, res) => {
    const { name, description, color, icon } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Album name is required' });
    const alb = {
      id: `alb-${crypto.randomBytes(4).toString('hex')}`,
      name: String(name).trim().slice(0, 60),
      description: String(description || '').trim().slice(0, 200),
      color: String(color || '#e8c167').slice(0, 24),
      icon: String(icon || 'folder').slice(0, 24),
      createdAt: new Date().toISOString(),
    };
    store.getState().albums.push(alb);
    store.addAudit('album.create', `Created album "${alb.name}"`);
    store.save();
    res.status(201).json({ ok: true, album: alb });
  });

  r.delete('/albums/:id', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const idx = st.albums.findIndex((a) => a.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Album not found' });
    const [removed] = st.albums.splice(idx, 1);
    for (const m of st.media) {
      if (m.albumId === removed.id) m.albumId = '';
    }
    store.addAudit('album.delete', `Removed album "${removed.name}"`);
    store.save();
    res.json({ ok: true });
  });

  // Settings
  r.get('/settings', requireAuthIfEnabled, (_req, res) => {
    res.json({ settings: store.getState().settings });
  });

  r.put('/settings', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const inc = req.body || {};
    const allowed = [
      'brandName',
      'tagline',
      'company',
      'domain',
      'accent',
      'theme',
      'animationLevel',
      'autoPlayOnScroll',
      'heroAutoAdvanceSec',
      'heroMutedDefault',
      'showParticles',
      'showSpotlight',
      'showPreloader',
      'defaultView',
      'language',
      'requireLogin',
      'storageQuotaBytes',
    ];
    for (const k of allowed) {
      if (inc[k] !== undefined) st.settings[k] = inc[k];
    }
    store.addAudit('settings.update', `Updated workspace settings (${Object.keys(inc).join(', ')})`);
    store.save();
    res.json({ ok: true, settings: st.settings });
  });

  // -------------------------------------------------------------------------
  // Settings → API Integration (Encrypted Manual Storage API Key Vault)
  // -------------------------------------------------------------------------
  r.get('/storage/config', requireAuthIfEnabled, (_req, res) => {
    const st = store.getState();
    res.json({ storage: getSafeStorageConfig(st.storage, store.dataDir) });
  });

  r.put('/storage/config', requireAuthIfEnabled, async (req, res) => {
    const st = store.getState();
    const { testOnSave = false, ...incoming } = req.body || {};
    const merged = mergeAndEncryptStorageConfig(st.storage, incoming, store.dataDir);
    let testResult = null;
    if (testOnSave || merged.provider === 'local') {
      testResult = await testStorageConnection(merged, store.dataDir);
      merged.lastTestedAt = testResult.testedAt;
      merged.lastTestOk = testResult.ok;
      merged.lastTestMessage = testResult.message;
      merged.lastTestLatencyMs = testResult.latencyMs;
      merged.connected = testResult.ok;
    } else {
      merged.connected = true;
      merged.lastTestMessage = `Saved (${merged.provider.toUpperCase()}) — click Test Connection to verify live credentials.`;
    }
    st.storage = merged;
    store.addAudit(
      'storage.connect',
      `Saved ${merged.provider.toUpperCase()} storage config (${merged.label || merged.preset}) — mode: ${merged.syncMode}, vault: AES-256-GCM`,
    );
    store.save();
    res.json({
      ok: true,
      storage: getSafeStorageConfig(st.storage, store.dataDir),
      testResult,
    });
  });

  r.post('/storage/test', requireAuthIfEnabled, async (req, res) => {
    const st = store.getState();
    const incoming = req.body && Object.keys(req.body).length > 0 ? req.body : {};
    const candidate = mergeAndEncryptStorageConfig(st.storage, incoming, store.dataDir);
    const result = await testStorageConnection(candidate, store.dataDir);
    // If testing currently selected saved provider with no unsaved error change, record result
    if (incoming.persistResult !== false && candidate.provider === st.storage.provider) {
      st.storage.lastTestedAt = result.testedAt;
      st.storage.lastTestOk = result.ok;
      st.storage.lastTestMessage = result.message;
      st.storage.lastTestLatencyMs = result.latencyMs;
      st.storage.connected = result.ok;
      store.addAudit('storage.test', `Tested ${candidate.provider.toUpperCase()}: ${result.ok ? 'CONNECTED' : 'FAILED'} (${result.latencyMs}ms)`);
      store.save();
    }
    res.json({ ok: result.ok, result, storage: getSafeStorageConfig(st.storage, store.dataDir) });
  });

  r.post('/storage/disconnect', requireAuthIfEnabled, (_req, res) => {
    const st = store.getState();
    st.storage.provider = 'local';
    st.storage.preset = 'local';
    st.storage.label = 'Local VPS Disk';
    st.storage.connected = true;
    st.storage.lastTestOk = true;
    st.storage.lastTestMessage = 'Switched back to Local VPS Disk (saved cloud keys stay encrypted).';
    store.addAudit('storage.disconnect', 'Switched active storage back to Local VPS Disk');
    store.save();
    res.json({ ok: true, storage: getSafeStorageConfig(st.storage, store.dataDir) });
  });

  r.post('/storage/sync-all', requireAuthIfEnabled, async (_req, res) => {
    const st = store.getState();
    if (st.storage.provider === 'local') {
      return res.status(400).json({ error: 'Connect a cloud storage API provider first.' });
    }
    const pending = st.media.filter(
      (m) => !m.trashedAt && m.localAvailable && (m.cloud?.provider !== st.storage.provider || m.cloud?.status !== 'synced'),
    );
    let synced = 0;
    let failed = 0;
    const errors = [];
    for (const item of pending) {
      try {
        await syncMediaItemToCloud(item);
        synced++;
      } catch (err) {
        failed++;
        errors.push({ id: item.id, title: item.title, error: err?.message || String(err) });
      }
    }
    res.json({ ok: failed === 0, total: pending.length, synced, failed, errors, stats: computeStats() });
  });

  // Developer Upload API Keys (ds_live_...)
  r.get('/keys', requireAuthIfEnabled, (_req, res) => {
    res.json({ keys: store.getState().apiKeys.map(({ hash, ...rest }) => rest) });
  });

  r.post('/keys', requireAuthIfEnabled, (req, res) => {
    const name = String(req.body?.name || 'Upload Key').trim().slice(0, 60);
    const rawKey = `ds_live_${crypto.randomBytes(24).toString('hex')}`;
    const rec = {
      id: `key-${crypto.randomBytes(4).toString('hex')}`,
      name,
      prefix: `${rawKey.slice(0, 14)}••••${rawKey.slice(-4)}`,
      hash: hashApiKey(rawKey),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      usageCount: 0,
      revoked: false,
    };
    store.getState().apiKeys.unshift(rec);
    store.addAudit('apikey.create', `Generated DriveSelf Upload API Key "${name}"`);
    store.save();
    const { hash, ...safe } = rec;
    res.status(201).json({ ok: true, key: safe, rawKey });
  });

  r.delete('/keys/:id', requireAuthIfEnabled, (req, res) => {
    const st = store.getState();
    const idx = st.apiKeys.findIndex((k) => k.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'API key not found' });
    const [removed] = st.apiKeys.splice(idx, 1);
    store.addAudit('apikey.revoke', `Revoked API key "${removed.name}"`);
    store.save();
    res.json({ ok: true });
  });

  // Stats, Audit & Deploy Templates
  r.get('/stats', requireAuthIfEnabled, (_req, res) => {
    res.json({ stats: computeStats() });
  });

  r.get('/audit', requireAuthIfEnabled, (_req, res) => {
    res.json({ audit: store.getState().audit.slice(0, 100) });
  });

  r.get('/deploy/templates', requireAuthIfEnabled, (_req, res) => {
    res.json({ basePath: BASE_PATH, port: 3046, templates: getDeployTemplates() });
  });

  return r;
}

function buildApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // Preview-friendly permissive CORS + no iframe-blocking headers
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,Range,X-DriveSelf-Key,X-DriveSelf-Token');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range,Accept-Ranges,Content-Length');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  const apiRouter = buildApiRouter();

  function mountBundle(prefix) {
    app.use(`${prefix}/api`, apiRouter);
    if (fs.existsSync(DIST_DIR)) {
      app.use(
        prefix || '/',
        express.static(DIST_DIR, {
          index: 'index.html',
          etag: true,
          maxAge: '1h',
          setHeaders(res, filePath) {
            if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get(`${prefix}/*`, (req, res, next) => {
        if (req.path.startsWith(`${prefix}/api`)) return next();
        const idxFile = path.join(DIST_DIR, 'index.html');
        if (fs.existsSync(idxFile)) {
          res.setHeader('Cache-Control', 'no-cache');
          return res.sendFile(idxFile);
        }
        return next();
      });
    }
  }

  // Primary isolated subpath mount: /driveself
  if (BASE_PATH) {
    app.get(BASE_PATH, (req, res, next) => {
      if (req.path !== BASE_PATH) return next();
      const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      res.redirect(301, `${BASE_PATH}/${qs}`);
    });
    mountBundle(BASE_PATH);
  }

  // Dual-mount at root for instant sandbox preview (disabled in prod with SUBPATH_ONLY=true)
  if (!SUBPATH_ONLY) {
    mountBundle('');
  } else {
    app.use((req, res) => {
      res.status(404).json({ error: `Not found. DriveSelf is isolated strictly under ${BASE_PATH}/` });
    });
  }

  return app;
}

const app = buildApp();
const server = app.listen(PORT, HOST, () => {
  console.log(`[DriveSelf] Server listening on http://${HOST}:${PORT}${BASE_PATH}/`);
  if (!SUBPATH_ONLY) {
    console.log(`[DriveSelf] Root preview dual-mount active on http://${HOST}:${PORT}/`);
  } else {
    console.log(`[DriveSelf] SUBPATH_ONLY=true — root / untouched on the dedicated DriveSelf origin`);
  }
  console.log(`[DriveSelf] Data directory: ${DATA_DIR} (${store.getState().media.length} media items)`);
});

server.requestTimeout = 0;
server.headersTimeout = 120000;
