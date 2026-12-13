import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  RECORDINGS_DIR,
  TEMP_UPLOADS_DIR,
  DEMO_MACHINES,
  DEFAULT_PERMISSION_PROFILES,
  ensureDirs,
  loadStore,
  saveStore,
  addAuditLog,
  hashPassword,
  verifyPassword,
  normalizeDeskId,
  sanitizeUnattendedConfig,
  sanitizeUser,
  getSafeRemoteDir,
  safeFileName,
  resolveSafeRemotePath,
  getUserFromToken,
  createAuthSession,
  revokeAuthSession,
} from './store.js';
import {
  sanitizeStorageConfig,
  mergeStoragePatch,
  testStorageConnection,
  uploadRecordingToCloud,
  fetchCloudRecordingResponse,
  deleteCloudRecording,
} from './cloud_storage.js';
import { Readable } from 'stream';
import { generatePythonAgent } from './agent_template.js';
import { agentSource, agentRequirements, buildInstaller, buildManifest, readInstaller } from './agent_assets.js';
import {
  NGINX_SWIFTDESK_CONF,
  APACHE_SWIFTDESK_CONF,
  PM2_ECOSYSTEM_CJS,
  generateCoturnConf,
} from './deploy_templates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const BASE_PATH = (process.env.BASE_PATH || '/swiftdesk').replace(/\/+$/, '') || '/swiftdesk';
const SUBPATH_ONLY = process.env.SUBPATH_ONLY === 'true';

ensureDirs();
loadStore();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.use((req, res, next) => {
  res.removeHeader('X-Frame-Options');
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '15mb' }));

const recStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDirs();
    cb(null, RECORDINGS_DIR);
  },
  filename: (_req, file, cb) => {
    const id = crypto.randomUUID();
    const ext = path.extname(file.originalname || '.webm') || '.webm';
    cb(null, `${id}${ext.replace(/[^a-zA-Z0-9.]/g, '')}`);
  },
});
const uploadRecording = multer({
  storage: recStorage,
  // No restrictive size cap — streams directly to disk
  limits: { fileSize: 4 * 1024 * 1024 * 1024 },
});

// Unrestricted streaming disk storage for remote file transfers (all extensions / MIME types)
const remoteFsDiskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDirs();
    cb(null, TEMP_UPLOADS_DIR);
  },
  filename: (_req, _file, cb) => {
    cb(null, `up_${crypto.randomUUID()}.part`);
  },
});
const remoteFsUpload = multer({
  storage: remoteFsDiskStorage,
});

// Active resumable chunked uploads registry: uploadId -> { deskId, relPath, totalSize, tempPath, receivedBytes, createdAt }
const activeChunkUploads = new Map();

// Clean up stale abandoned partial uploads older than 6 hours
setInterval(() => {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [id, info] of activeChunkUploads.entries()) {
    if (info.createdAt < cutoff) {
      try {
        if (fs.existsSync(info.tempPath)) fs.unlinkSync(info.tempPath);
      } catch {
        // ignore
      }
      activeChunkUploads.delete(id);
    }
  }
}, 30 * 60 * 1000).unref();

// Non-blocking background recording sync to configured cloud API
async function triggerCloudSyncForRecording(recId, actor = 'system') {
  const store = loadStore();
  const rec = store.recordings.find((r) => r.id === recId);
  if (!rec) return null;
  const storageCfg = store.recordingStorage;
  if (!storageCfg || !storageCfg.enabled || storageCfg.provider === 'local' || storageCfg.mode === 'local') {
    return rec;
  }
  const localPath = path.join(RECORDINGS_DIR, rec.filename);
  if (!fs.existsSync(localPath)) return rec;

  rec.storageStatus = 'uploading';
  rec.storageError = '';
  saveStore(store);

  try {
    const result = await uploadRecordingToCloud(storageCfg, rec, localPath);
    const freshStore = loadStore();
    const target = freshStore.recordings.find((r) => r.id === recId);
    if (!target) return null;
    if (result.uploaded) {
      target.storageProvider = result.provider;
      target.storageStatus = 'synced';
      target.cloudKey = result.cloudKey || '';
      target.cloudUrl = result.cloudUrl || '';
      target.cloudSyncedAt = Date.now();
      target.storageError = '';
      if (storageCfg.mode === 'cloud_only' && fs.existsSync(localPath)) {
        try {
          fs.unlinkSync(localPath);
          target.localAvailable = false;
        } catch {
          target.localAvailable = true;
        }
      } else {
        target.localAvailable = fs.existsSync(localPath);
      }
      saveStore(freshStore);
      addAuditLog({
        event: 'recording_cloud_synced',
        actorId: actor,
        targetId: target.remoteId,
        targetName: target.remoteName,
        detail: `Uploaded recording "${target.title}" to ${result.provider.toUpperCase()} (${storageCfg.mode === 'cloud_only' ? 'cloud-only, local freed' : 'hybrid backup'})`,
      });
    }
    return target;
  } catch (err) {
    const freshStore = loadStore();
    const target = freshStore.recordings.find((r) => r.id === recId);
    if (target) {
      target.storageStatus = 'error';
      target.storageError = err.message || 'Cloud upload failed';
      target.localAvailable = fs.existsSync(localPath);
      saveStore(freshStore);
      addAuditLog({
        event: 'recording_cloud_error',
        actorId: actor,
        targetId: target.remoteId,
        targetName: target.remoteName,
        status: 'warn',
        detail: `Cloud upload failed (kept safe locally): ${target.storageError}`,
      });
    }
    return target;
  }
}

function hydrateRecording(r) {
  const localExists = fs.existsSync(path.join(RECORDINGS_DIR, r.filename));
  return {
    ...r,
    storageProvider: r.storageProvider || 'local',
    storageStatus: r.storageStatus || (r.cloudKey ? 'synced' : 'local'),
    localAvailable: localExists,
  };
}

// Live WebSocket peers registry
const peers = new Map();

function getPublicPeersList() {
  const store = loadStore();
  const list = [];
  for (const [, p] of peers.entries()) {
    const uCfg = store.unattendedConfigs[p.deskId];
    const hasUnattended = p.role === 'agent' ? true : Boolean(uCfg?.enabled);
    const requiresPassword =
      p.role === 'agent'
        ? Boolean(p.agentPasswordHash)
        : Boolean(uCfg?.enabled && uCfg?.passwordHash);
    list.push({
      id: p.deskId,
      alias: p.alias || uCfg?.alias || '',
      name: p.name || `Desk ${p.deskId}`,
      os: p.os || 'browser',
      osLabel: p.osLabel || 'Web Browser',
      role: p.role || 'browser',
      monitors: p.monitors || 1,
      online: true,
      unattendedEnabled: hasUnattended,
      requiresPassword,
      connectedAt: p.connectedAt,
    });
  }
  return list;
}

function resolvePeerByTarget(rawTarget) {
  const norm = normalizeDeskId(rawTarget);
  if (!norm) return null;
  if (peers.has(norm)) return peers.get(norm);
  const store = loadStore();
  for (const [, p] of peers.entries()) {
    const alias = normalizeDeskId(p.alias || store.unattendedConfigs[p.deskId]?.alias || '');
    if (alias && alias === norm) return p;
  }
  return null;
}

function resolveDemoByTarget(rawTarget) {
  const norm = normalizeDeskId(rawTarget);
  return DEMO_MACHINES.find(
    (m) =>
      normalizeDeskId(m.id) === norm ||
      normalizeDeskId(m.alias) === norm ||
      normalizeDeskId(m.name) === norm ||
      (norm === 'demo' && m.id === '901442810')
  );
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastPresence() {
  const list = getPublicPeersList();
  const payload = JSON.stringify({
    type: 'presence-update',
    onlineCount: list.length,
    peers: list,
  });
  for (const [, p] of peers.entries()) {
    if (p.ws.readyState === 1 && p.role === 'browser') {
      p.ws.send(payload);
    }
  }
}

function extractBearer(req) {
  const h = req.headers.authorization || '';
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return null;
}

function getHttpPublicBase(req, mountPrefix = '') {
  const override = String(process.env.PUBLIC_HTTP_URL || '').trim().replace(/\/+$/, '');
  if (override) return `${override}${mountPrefix}`;
  const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}${mountPrefix}`;
}

function getWsPublicUrl(req, mountPrefix = '') {
  // Env override (e.g. PUBLIC_WS_URL=wss://desk-origin.balasoftware.in/swiftdesk/ws)
  // lets the relay bypass the Cloudflare Worker, which cannot proxy WS upgrades.
  const override = String(process.env.PUBLIC_WS_URL || '').trim().replace(/\/+$/, '');
  if (override) return override;
  const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'wss' : 'ws';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}${mountPrefix}/ws`;
}

// Optional auth gate middleware when admin turns ON settings.requireLogin
function enforceAuthIfRequired(req, res, next) {
  const store = loadStore();
  const token = extractBearer(req);
  const user = getUserFromToken(token);
  req.user = user;
  req.authToken = token;
  if (store.settings.requireLogin && !user) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  next();
}

// ---------------------------------------------------------------------------
// SUBPATH-AGNOSTIC ROUTER (mounted at /swiftdesk AND optionally at /)
// ---------------------------------------------------------------------------
function createSwiftDeskRouter(mountPrefix) {
  const router = express.Router();

  // Health check (always public)
  router.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'SwiftDesk Relay & API · Bala Software',
      mountPath: mountPrefix || '/',
      uptimeSec: Math.round(process.uptime()),
      onlinePeers: peers.size,
      timestamp: Date.now(),
    });
  });

  // ---- Auth / User Accounts ----
  router.post('/api/auth/login', (req, res) => {
    const store = loadStore();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const user = store.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      addAuditLog({
        event: 'auth_login',
        actorId: email || 'unknown',
        targetId: 'account',
        targetName: email || 'unknown',
        status: 'denied',
        detail: 'Invalid email or password',
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    user.lastLoginAt = Date.now();
    saveStore(store);
    const token = createAuthSession(user.id);
    addAuditLog({
      event: 'auth_login',
      actorId: user.email,
      targetId: user.id,
      targetName: user.name,
      status: 'ok',
      detail: `Signed in as ${user.role}`,
    });
    res.json({ token, user: sanitizeUser(user) });
  });

  router.post('/api/auth/register', (req, res) => {
    const store = loadStore();
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (store.users.some((u) => u.email.toLowerCase() === email)) {
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }
    const newUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      name,
      email,
      role: store.users.length === 0 ? 'admin' : 'operator',
      passwordHash: hashPassword(password),
      createdAt: Date.now(),
      lastLoginAt: Date.now(),
    };
    store.users.push(newUser);
    saveStore(store);
    const token = createAuthSession(newUser.id);
    addAuditLog({
      event: 'auth_register',
      actorId: newUser.email,
      targetId: newUser.id,
      targetName: newUser.name,
      status: 'ok',
      detail: `New ${newUser.role} account created`,
    });
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  router.post('/api/auth/logout', (req, res) => {
    revokeAuthSession(extractBearer(req));
    res.json({ ok: true });
  });

  router.post('/api/auth/password', (req, res) => {
    const user = getUserFromToken(extractBearer(req));
    if (!user) return res.status(401).json({ error: 'Sign in first to change your password.' });
    const { currentPassword, newPassword } = req.body || {};
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    const store = loadStore();
    const record = store.users.find((u) => u.id === user.id);
    record.passwordHash = hashPassword(newPassword);
    saveStore(store);
    addAuditLog({
      event: 'auth_password_changed',
      actorId: user.email,
      targetId: user.id,
      targetName: user.name,
      status: 'ok',
      detail: 'Account password rotated (scrypt)',
    });
    res.json({ ok: true });
  });

  router.get('/api/auth/users', (req, res) => {
    const user = getUserFromToken(extractBearer(req));
    if (!user || user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin sign-in required.' });
    }
    res.json(loadStore().users.map(sanitizeUser));
  });

  router.delete('/api/auth/users/:id', (req, res) => {
    const user = getUserFromToken(extractBearer(req));
    if (!user || user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin sign-in required.' });
    }
    if (req.params.id === user.id) {
      return res.status(400).json({ error: 'You cannot delete your own active admin account.' });
    }
    const store = loadStore();
    const idx = store.users.findIndex((u) => u.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'User not found.' });
    store.users.splice(idx, 1);
    store.authSessions = store.authSessions.filter((s) => s.userId !== req.params.id);
    saveStore(store);
    res.json({ deleted: true });
  });

  // Bootstrap (always returns branding/theme/lang + authRequired flag)
  router.get('/api/bootstrap', (req, res) => {
    const store = loadStore();
    const user = getUserFromToken(extractBearer(req));
    const deskId = normalizeDeskId(req.query.deskId || '');

    if (store.settings.requireLogin && !user) {
      return res.json({
        authRequired: true,
        user: null,
        devices: [],
        demoMachines: [],
        recordings: [],
        settings: store.settings,
        permissionProfiles: DEFAULT_PERMISSION_PROFILES,
        auditLogs: [],
        unattendedConfig: null,
        onlinePeers: [],
        relayWsUrl: getWsPublicUrl(req, mountPrefix),
        basePath: mountPrefix || '/',
      });
    }

    const onlinePeers = getPublicPeersList();
    const onlineIds = new Set(onlinePeers.map((p) => p.id));

    const devices = store.devices.map((d) => ({
      ...d,
      online: Boolean(d.isDemo || onlineIds.has(d.id)),
    }));

    const validRecordings = store.recordings
      .filter(
        (r) =>
          fs.existsSync(path.join(RECORDINGS_DIR, r.filename)) ||
          Boolean(r.cloudKey && r.storageStatus === 'synced')
      )
      .map(hydrateRecording);
    if (validRecordings.length !== store.recordings.length) {
      store.recordings = store.recordings.filter(
        (r) =>
          fs.existsSync(path.join(RECORDINGS_DIR, r.filename)) ||
          Boolean(r.cloudKey && r.storageStatus === 'synced')
      );
      saveStore(store);
    }

    res.json({
      authRequired: false,
      user: sanitizeUser(user),
      devices,
      demoMachines: DEMO_MACHINES.map((m) => ({ ...m, online: true })),
      recordings: validRecordings,
      recordingStorage: sanitizeStorageConfig(store.recordingStorage),
      settings: store.settings,
      permissionProfiles: DEFAULT_PERMISSION_PROFILES,
      auditLogs: store.auditLogs.slice(0, 80),
      unattendedConfig: deskId
        ? sanitizeUnattendedConfig(store.unattendedConfigs[deskId], deskId)
        : null,
      onlinePeers,
      relayWsUrl: getWsPublicUrl(req, mountPrefix),
      basePath: mountPrefix || '/',
    });
  });

  // Lookup
  router.get('/api/lookup/:target', enforceAuthIfRequired, (req, res) => {
    const target = req.params.target;
    const demo = resolveDemoByTarget(target);
    if (demo) {
      const store = loadStore();
      const uCfg = store.unattendedConfigs[demo.id];
      return res.json({
        found: true,
        kind: 'demo',
        online: true,
        id: demo.id,
        alias: demo.alias,
        name: demo.name,
        os: demo.os,
        osLabel: demo.osLabel,
        monitors: demo.monitors,
        requiresPassword: Boolean(uCfg?.passwordHash),
        passwordHint: demo.passwordHint || '',
        autoPrivacy: Boolean(uCfg?.autoPrivacy || demo.defaultPrivacy),
        machine: demo,
      });
    }

    const peer = resolvePeerByTarget(target);
    if (peer) {
      const store = loadStore();
      const uCfg = store.unattendedConfigs[peer.deskId];
      return res.json({
        found: true,
        kind: peer.role === 'agent' ? 'agent' : 'peer',
        online: true,
        id: peer.deskId,
        alias: peer.alias || uCfg?.alias || '',
        name: peer.name,
        os: peer.os,
        osLabel: peer.osLabel,
        monitors: peer.monitors || 1,
        unattendedEnabled: peer.role === 'agent' ? true : Boolean(uCfg?.enabled),
        requiresPassword:
          peer.role === 'agent'
            ? Boolean(peer.agentPasswordHash)
            : Boolean(uCfg?.enabled && uCfg?.passwordHash),
      });
    }

    const store = loadStore();
    const norm = normalizeDeskId(target);
    const saved = store.devices.find(
      (d) => normalizeDeskId(d.id) === norm || normalizeDeskId(d.alias) === norm
    );
    if (saved) {
      return res.json({
        found: true,
        kind: 'saved_offline',
        online: false,
        id: saved.id,
        alias: saved.alias,
        name: saved.name,
        os: saved.os,
        osLabel: saved.osLabel,
      });
    }

    return res.json({ found: false, online: false, target });
  });

  // Devices
  router.get('/api/devices', enforceAuthIfRequired, (_req, res) => {
    const store = loadStore();
    const onlineIds = new Set(Array.from(peers.keys()));
    res.json(
      store.devices.map((d) => ({
        ...d,
        online: Boolean(d.isDemo || onlineIds.has(d.id)),
      }))
    );
  });

  router.post('/api/devices', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const {
      id,
      alias = '',
      name,
      os = 'windows',
      osLabel = 'Desktop OS',
      tags = [],
      notes = '',
      favorite = false,
    } = req.body || {};
    const cleanId = normalizeDeskId(id);
    if (!cleanId || cleanId.length < 4) {
      return res.status(400).json({ error: 'Valid Desk ID (at least 4 chars/digits) is required.' });
    }
    const existing = store.devices.find((d) => d.id === cleanId);
    if (existing) {
      existing.name = name?.trim() || existing.name;
      existing.alias = alias?.trim() || existing.alias;
      existing.os = os || existing.os;
      existing.osLabel = osLabel || existing.osLabel;
      existing.tags = Array.isArray(tags) ? tags : existing.tags;
      existing.notes = notes ?? existing.notes;
      existing.favorite = Boolean(favorite);
      saveStore(store);
      return res.json(existing);
    }
    const device = {
      id: cleanId,
      alias: alias.trim(),
      name: (name || `Desk ${cleanId}`).trim(),
      os,
      osLabel,
      tags: Array.isArray(tags) ? tags.filter(Boolean) : [],
      favorite: Boolean(favorite),
      isDemo: false,
      unattendedEnabled: false,
      requiresPassword: false,
      lastConnected: null,
      lastDurationSec: 0,
      notes: notes || '',
      createdAt: Date.now(),
    };
    store.devices.unshift(device);
    saveStore(store);
    addAuditLog({
      event: 'device_added',
      actorId: req.user?.email || 'local',
      targetId: device.id,
      targetName: device.name,
      detail: `Added "${device.name}" to Address Book`,
    });
    res.status(201).json(device);
  });

  router.patch('/api/devices/:id', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const cleanId = normalizeDeskId(req.params.id);
    const device = store.devices.find((d) => d.id === cleanId);
    if (!device) return res.status(404).json({ error: 'Device not found' });
    const allowed = [
      'name',
      'alias',
      'os',
      'osLabel',
      'tags',
      'favorite',
      'notes',
      'lastConnected',
      'lastDurationSec',
      'unattendedEnabled',
    ];
    for (const key of allowed) {
      if (req.body[key] !== undefined) device[key] = req.body[key];
    }
    saveStore(store);
    res.json(device);
  });

  router.delete('/api/devices/:id', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const cleanId = normalizeDeskId(req.params.id);
    const idx = store.devices.findIndex((d) => d.id === cleanId);
    if (idx === -1) return res.status(404).json({ error: 'Device not found' });
    const [removed] = store.devices.splice(idx, 1);
    saveStore(store);
    addAuditLog({
      event: 'device_removed',
      actorId: req.user?.email || 'local',
      targetId: removed.id,
      targetName: removed.name,
      detail: `Removed "${removed.name}" from Address Book`,
    });
    res.json({ deleted: true, id: cleanId });
  });

  router.post('/api/devices/:id/touch', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const cleanId = normalizeDeskId(req.params.id);
    const { name, alias, os, osLabel, durationSec } = req.body || {};
    let device = store.devices.find((d) => d.id === cleanId);
    if (!device) {
      device = {
        id: cleanId,
        alias: alias || '',
        name: name || `Desk ${cleanId}`,
        os: os || 'browser',
        osLabel: osLabel || 'Remote Peer',
        tags: ['Recent'],
        favorite: false,
        isDemo: DEMO_MACHINES.some((m) => m.id === cleanId),
        unattendedEnabled: false,
        requiresPassword: false,
        lastConnected: Date.now(),
        lastDurationSec: Number(durationSec || 0),
        notes: '',
        createdAt: Date.now(),
      };
      store.devices.unshift(device);
    } else {
      device.lastConnected = Date.now();
      if (durationSec !== undefined) device.lastDurationSec = Number(durationSec);
    }
    saveStore(store);
    res.json(device);
  });

  // Unattended (/verify MUST precede /:deskId!)
  router.post('/api/unattended/verify', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const { targetId, password, callerId } = req.body || {};
    const norm = normalizeDeskId(targetId);
    const demo = resolveDemoByTarget(norm);
    const realId = demo ? demo.id : norm;
    const uCfg = store.unattendedConfigs[realId];

    const peer = peers.get(realId);
    if (peer && peer.role === 'agent') {
      if (!peer.agentPasswordHash) return res.json({ authorized: true, method: 'open' });
      const ok = verifyPassword(password, peer.agentPasswordHash);
      addAuditLog({
        event: 'unattended_auth',
        actorId: callerId || 'local',
        targetId: realId,
        targetName: peer.name,
        status: ok ? 'ok' : 'denied',
        detail: ok ? 'Native agent password verified' : 'Invalid unattended password attempt',
      });
      return res.json({ authorized: ok, method: 'password' });
    }

    if (!uCfg) return res.json({ authorized: false, reason: 'not_configured' });

    if (callerId && uCfg.trustedIds?.includes(normalizeDeskId(callerId))) {
      return res.json({
        authorized: true,
        method: 'trusted_device',
        config: sanitizeUnattendedConfig(uCfg, realId),
      });
    }

    if (!uCfg.passwordHash) {
      return res.json({
        authorized: Boolean(demo || uCfg.enabled),
        method: 'open',
        config: sanitizeUnattendedConfig(uCfg, realId),
      });
    }

    const ok = verifyPassword(password, uCfg.passwordHash);
    addAuditLog({
      event: 'unattended_auth',
      actorId: callerId || 'local',
      targetId: realId,
      targetName: demo?.name || uCfg.alias || realId,
      status: ok ? 'ok' : 'denied',
      detail: ok ? 'Verified scrypt unattended password' : 'Rejected invalid unattended password',
    });
    return res.json({
      authorized: ok,
      method: 'password',
      config: ok ? sanitizeUnattendedConfig(uCfg, realId) : undefined,
    });
  });

  router.get('/api/unattended/:deskId', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const cleanId = normalizeDeskId(req.params.deskId);
    res.json(sanitizeUnattendedConfig(store.unattendedConfigs[cleanId], cleanId));
  });

  router.post('/api/unattended/:deskId', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const cleanId = normalizeDeskId(req.params.deskId);
    if (!cleanId) return res.status(400).json({ error: 'Invalid deskId' });

    const prev = store.unattendedConfigs[cleanId] || {
      deskId: cleanId,
      alias: '',
      enabled: false,
      passwordHash: null,
      profileId: 'unattended_safe',
      trustedIds: [],
      autoPrivacy: false,
      autoRecord: false,
      lockOnDisconnect: false,
      allowWakeOnLan: false,
    };

    const {
      enabled,
      password,
      clearPassword,
      profileId,
      trustedIds,
      autoPrivacy,
      autoRecord,
      lockOnDisconnect,
      allowWakeOnLan,
      alias,
    } = req.body || {};

    if (alias !== undefined) {
      const cleanAlias = String(alias).trim().toLowerCase().replace(/[^a-z0-9@._-]/g, '');
      prev.alias = cleanAlias;
      const livePeer = peers.get(cleanId);
      if (livePeer) livePeer.alias = cleanAlias;
    }
    if (enabled !== undefined) prev.enabled = Boolean(enabled);
    if (clearPassword) prev.passwordHash = null;
    if (typeof password === 'string' && password.length > 0) {
      if (password.length < 4) {
        return res.status(400).json({ error: 'Password/PIN must be at least 4 characters.' });
      }
      prev.passwordHash = hashPassword(password);
    }
    if (profileId) prev.profileId = profileId;
    if (Array.isArray(trustedIds)) {
      prev.trustedIds = [...new Set(trustedIds.map((x) => normalizeDeskId(x)).filter(Boolean))];
    }
    if (autoPrivacy !== undefined) prev.autoPrivacy = Boolean(autoPrivacy);
    if (autoRecord !== undefined) prev.autoRecord = Boolean(autoRecord);
    if (lockOnDisconnect !== undefined) prev.lockOnDisconnect = Boolean(lockOnDisconnect);
    if (allowWakeOnLan !== undefined) prev.allowWakeOnLan = Boolean(allowWakeOnLan);
    prev.updatedAt = Date.now();

    store.unattendedConfigs[cleanId] = prev;
    saveStore(store);
    broadcastPresence();

    addAuditLog({
      event: 'unattended_updated',
      actorId: req.user?.email || cleanId,
      targetId: cleanId,
      targetName: prev.alias || cleanId,
      detail: `Unattended access ${prev.enabled ? 'ENABLED' : 'DISABLED'} · Profile: ${prev.profileId}${password ? ' · Password rotated' : ''}`,
    });

    res.json(sanitizeUnattendedConfig(prev, cleanId));
  });

  // Cloud Recording Storage Config (AES-256-GCM encrypted API keys at rest)
  router.get('/api/storage/config', enforceAuthIfRequired, (_req, res) => {
    const store = loadStore();
    res.json(sanitizeStorageConfig(store.recordingStorage));
  });

  router.patch('/api/storage/config', enforceAuthIfRequired, (req, res) => {
    try {
      const store = loadStore();
      const patch = req.body || {};
      store.recordingStorage = mergeStoragePatch(store.recordingStorage, patch);
      saveStore(store);
      addAuditLog({
        event: 'storage_config_updated',
        actorId: req.user?.email || 'local',
        targetId: 'recording_storage',
        targetName: store.recordingStorage.provider,
        detail: `Recording storage set to ${store.recordingStorage.provider.toUpperCase()} (${store.recordingStorage.enabled ? `enabled · ${store.recordingStorage.mode}` : 'local disk'})${patch.apiKey ? ' · API key updated (AES-256-GCM)' : ''}`,
      });
      res.json(sanitizeStorageConfig(store.recordingStorage));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/api/storage/test', enforceAuthIfRequired, async (req, res) => {
    try {
      const store = loadStore();
      const candidate =
        req.body && Object.keys(req.body).length > 0
          ? mergeStoragePatch(store.recordingStorage, req.body)
          : store.recordingStorage;
      const result = await testStorageConnection(candidate);

      // Persist last test metadata if testing saved/matching provider
      if (store.recordingStorage && (!req.body?.provider || req.body.provider === store.recordingStorage.provider)) {
        store.recordingStorage.lastTestedAt = Date.now();
        store.recordingStorage.lastTestOk = Boolean(result.ok);
        store.recordingStorage.lastTestMessage = result.message || '';
        store.recordingStorage.lastTestLatencyMs = result.latencyMs ?? null;
        saveStore(store);
      }
      addAuditLog({
        event: 'storage_connection_test',
        actorId: req.user?.email || 'local',
        targetId: 'recording_storage',
        targetName: candidate.provider,
        status: result.ok ? 'ok' : 'warn',
        detail: result.message,
      });
      res.json({
        ...result,
        config: sanitizeStorageConfig(store.recordingStorage),
      });
    } catch (err) {
      res.status(400).json({ ok: false, message: err.message });
    }
  });

  router.post('/api/storage/sync-all', enforceAuthIfRequired, async (req, res) => {
    const store = loadStore();
    if (!store.recordingStorage?.enabled || store.recordingStorage.provider === 'local') {
      return res.status(400).json({ error: 'Enable and connect a cloud storage provider first.' });
    }
    const candidates = store.recordings.filter(
      (r) =>
        fs.existsSync(path.join(RECORDINGS_DIR, r.filename)) &&
        (r.storageStatus !== 'synced' || r.storageProvider !== store.recordingStorage.provider)
    );
    const actor = req.user?.email || 'local';
    // Run asynchronously if many, or await sequentially for immediate accurate feedback
    const results = [];
    for (const rec of candidates) {
      const updated = await triggerCloudSyncForRecording(rec.id, actor);
      if (updated) results.push(hydrateRecording(updated));
    }
    res.json({
      attempted: candidates.length,
      synced: results.filter((r) => r.storageStatus === 'synced').length,
      failed: results.filter((r) => r.storageStatus === 'error').length,
      recordings: loadStore().recordings.map(hydrateRecording),
    });
  });

  // Recordings
  router.get('/api/recordings', enforceAuthIfRequired, (_req, res) => {
    const store = loadStore();
    res.json(
      store.recordings
        .filter(
          (r) =>
            fs.existsSync(path.join(RECORDINGS_DIR, r.filename)) ||
            Boolean(r.cloudKey && r.storageStatus === 'synced')
        )
        .map(hydrateRecording)
    );
  });

  router.post(
    '/api/recordings',
    enforceAuthIfRequired,
    uploadRecording.single('video'),
    (req, res) => {
      if (!req.file) return res.status(400).json({ error: 'No recording video uploaded.' });
      const store = loadStore();
      const id = path.parse(req.file.filename).name;
      const cloudActive = Boolean(
        store.recordingStorage?.enabled &&
          store.recordingStorage.provider !== 'local' &&
          store.recordingStorage.mode !== 'local'
      );
      const rec = {
        id,
        filename: req.file.filename,
        title: req.body.title || `Session ${req.body.remoteId || 'Remote'}`,
        remoteId: req.body.remoteId || 'unknown',
        remoteName: req.body.remoteName || 'Remote Desk',
        localId: req.body.localId || 'local',
        durationSec: Math.max(1, Math.round(Number(req.body.durationSec || 1))),
        sizeBytes: req.file.size,
        mimeType: req.body.mimeType || req.file.mimetype || 'video/webm',
        resolution: req.body.resolution || '1280×720',
        privacyUsed: req.body.privacyUsed === 'true',
        storageProvider: cloudActive ? store.recordingStorage.provider : 'local',
        storageStatus: cloudActive ? 'uploading' : 'local',
        cloudKey: '',
        cloudUrl: '',
        storageError: '',
        localAvailable: true,
        createdAt: Date.now(),
      };
      store.recordings.unshift(rec);
      saveStore(store);
      addAuditLog({
        event: 'recording_saved',
        actorId: req.user?.email || rec.localId,
        targetId: rec.remoteId,
        targetName: rec.remoteName,
        detail: `Saved ${rec.durationSec}s WebM recording (${Math.max(1, Math.round(rec.sizeBytes / 1024))} KB)${cloudActive ? ` · syncing to ${store.recordingStorage.provider.toUpperCase()}...` : ''}`,
      });
      // Non-blocking background cloud upload so client session NEVER lags!
      if (cloudActive) {
        setImmediate(() => {
          triggerCloudSyncForRecording(rec.id, req.user?.email || rec.localId).catch(() => {});
        });
      }
      res.status(201).json(hydrateRecording(rec));
    }
  );

  router.post('/api/recordings/:id/sync', enforceAuthIfRequired, async (req, res) => {
    const store = loadStore();
    if (!store.recordingStorage?.enabled || store.recordingStorage.provider === 'local') {
      return res.status(400).json({ error: 'Configure & enable a cloud storage API key in Settings → Cloud Storage first.' });
    }
    const rec = store.recordings.find((r) => r.id === req.params.id);
    if (!rec) return res.status(404).json({ error: 'Recording not found' });
    const updated = await triggerCloudSyncForRecording(rec.id, req.user?.email || 'local');
    res.json(hydrateRecording(updated || rec));
  });

  router.get('/api/recordings/:id/stream', async (req, res) => {
    const store = loadStore();
    const rec = store.recordings.find((r) => r.id === req.params.id);
    if (!rec) return res.status(404).json({ error: 'Recording not found' });
    const filePath = path.join(RECORDINGS_DIR, rec.filename);
    const contentType = rec.mimeType?.split(';')[0] || 'video/webm';

    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunkSize = end - start + 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkSize,
          'Content-Type': contentType,
        });
        return fs.createReadStream(filePath, { start, end }).pipe(res);
      }
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
      });
      return fs.createReadStream(filePath).pipe(res);
    }

    // Cloud-only recording proxy streaming with HTTP Range support
    if (rec.cloudKey) {
      try {
        const upstream = await fetchCloudRecordingResponse(store.recordingStorage, rec, req.headers.range);
        if (!upstream || !upstream.ok) {
          return res.status(502).json({ error: `Cloud storage returned HTTP ${upstream?.status || 502}` });
        }
        const headers = {
          'Content-Type': upstream.headers.get('content-type') || contentType,
          'Accept-Ranges': 'bytes',
        };
        const len = upstream.headers.get('content-length');
        const cr = upstream.headers.get('content-range');
        if (len) headers['Content-Length'] = len;
        if (cr) headers['Content-Range'] = cr;
        res.writeHead(upstream.status, headers);
        if (upstream.body) {
          Readable.fromWeb(upstream.body).pipe(res);
        } else {
          res.end();
        }
        return;
      } catch (err) {
        return res.status(502).json({ error: `Cloud stream failed: ${err.message}` });
      }
    }

    return res.status(404).json({ error: 'Recording file missing' });
  });

  router.get('/api/recordings/:id/download', async (req, res) => {
    const store = loadStore();
    const rec = store.recordings.find((r) => r.id === req.params.id);
    if (!rec) return res.status(404).json({ error: 'Recording not found' });
    const niceName = `SwiftDesk_${rec.remoteId}_${new Date(rec.createdAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;
    const filePath = path.join(RECORDINGS_DIR, rec.filename);
    if (fs.existsSync(filePath)) {
      return res.download(filePath, niceName);
    }
    if (rec.cloudKey) {
      try {
        const upstream = await fetchCloudRecordingResponse(store.recordingStorage, rec, null);
        if (!upstream || !upstream.ok) {
          return res.status(502).json({ error: 'Cloud download failed' });
        }
        res.setHeader('Content-Disposition', `attachment; filename="${niceName}"`);
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/webm');
        const len = upstream.headers.get('content-length');
        if (len) res.setHeader('Content-Length', len);
        if (upstream.body) Readable.fromWeb(upstream.body).pipe(res);
        else res.end();
        return;
      } catch (err) {
        return res.status(502).json({ error: err.message });
      }
    }
    res.status(404).json({ error: 'Recording file missing' });
  });

  router.delete('/api/recordings/:id', enforceAuthIfRequired, async (req, res) => {
    const store = loadStore();
    const idx = store.recordings.findIndex((r) => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Recording not found' });
    const [rec] = store.recordings.splice(idx, 1);
    const filePath = path.join(RECORDINGS_DIR, rec.filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    if (rec.cloudKey && req.query.keepCloud !== '1') {
      deleteCloudRecording(store.recordingStorage, rec).catch(() => {});
    }
    saveStore(store);
    res.json({ deleted: true, id: rec.id });
  });

  // ============================================================================
  // Unrestricted Remote File Manager (ALL file types, nested folders, chunked)
  // ============================================================================
  router.get('/api/remote-fs/:deskId', enforceAuthIfRequired, (req, res) => {
    try {
      const sub = String(req.query.path || '');
      const { fullPath, relPath } = resolveSafeRemotePath(req.params.deskId, sub);
      if (!fs.existsSync(fullPath)) fs.mkdirSync(fullPath, { recursive: true });
      const entries = fs.readdirSync(fullPath, { withFileTypes: true }).map((ent) => {
        const full = path.join(fullPath, ent.name);
        const st = fs.statSync(full);
        const itemRel = relPath ? `${relPath}/${ent.name}` : ent.name;
        return {
          name: ent.name,
          path: itemRel,
          isDir: ent.isDirectory(),
          size: ent.isDirectory() ? 0 : st.size,
          modifiedAt: st.mtimeMs,
        };
      });
      entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
      res.json({
        deskId: req.params.deskId,
        subpath: relPath,
        path: relPath ? `/home/remote/Desktop/${relPath}` : `/home/remote/Desktop`,
        files: entries,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Fast streaming single-request upload (NO extension/MIME or size limit!)
  router.post(
    '/api/remote-fs/:deskId/upload',
    enforceAuthIfRequired,
    remoteFsUpload.single('file'),
    (req, res) => {
      try {
        if (!req.file) return res.status(400).json({ error: 'Missing file' });
        const rawRel = req.body?.relativePath || req.query.path || req.file.originalname;
        const { fullPath, relPath } = resolveSafeRemotePath(req.params.deskId, rawRel);
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        try {
          fs.renameSync(req.file.path, fullPath);
        } catch {
          fs.copyFileSync(req.file.path, fullPath);
          fs.unlinkSync(req.file.path);
        }
        addAuditLog({
          event: 'file_transfer',
          actorId: req.user?.email || 'local',
          targetId: req.params.deskId,
          targetName: req.params.deskId,
          detail: `Uploaded "${relPath}" (${req.file.size} bytes)`,
        });
        res.status(201).json({
          name: path.basename(fullPath),
          path: relPath,
          isDir: false,
          size: req.file.size,
          modifiedAt: Date.now(),
        });
      } catch (err) {
        if (req.file?.path && fs.existsSync(req.file.path)) {
          try {
            fs.unlinkSync(req.file.path);
          } catch {
            // ignore
          }
        }
        res.status(400).json({ error: err.message });
      }
    }
  );

  // Fast binary resumable chunked upload API (supports multi-GB files with zero lag/RAM spike)
  router.post('/api/remote-fs/:deskId/upload-init', enforceAuthIfRequired, (req, res) => {
    try {
      const { relativePath, name, size } = req.body || {};
      const targetRel = relativePath || name;
      if (!targetRel) return res.status(400).json({ error: 'Filename or relativePath required' });
      const { relPath } = resolveSafeRemotePath(req.params.deskId, targetRel);
      ensureDirs();
      const uploadId = crypto.randomUUID();
      const tempPath = path.join(TEMP_UPLOADS_DIR, `chk_${uploadId}.part`);
      fs.writeFileSync(tempPath, Buffer.alloc(0));
      activeChunkUploads.set(uploadId, {
        deskId: req.params.deskId,
        relPath,
        totalSize: Math.max(0, Number(size || 0)),
        tempPath,
        receivedBytes: 0,
        createdAt: Date.now(),
      });
      res.status(201).json({
        uploadId,
        relPath,
        chunkSize: 4 * 1024 * 1024, // 4 MB chunks
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put(
    '/api/remote-fs/:deskId/upload-chunk/:uploadId',
    enforceAuthIfRequired,
    express.raw({ type: 'application/octet-stream', limit: '32mb' }),
    (req, res) => {
      try {
        const info = activeChunkUploads.get(req.params.uploadId);
        if (!info || info.deskId !== req.params.deskId) {
          return res.status(404).json({ error: 'Upload session not found or expired' });
        }
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
        const offset = Number(req.query.offset ?? info.receivedBytes);
        if (!Number.isFinite(offset) || offset < 0) {
          return res.status(400).json({ error: 'Invalid chunk offset' });
        }
        const fd = fs.openSync(info.tempPath, 'r+');
        try {
          fs.writeSync(fd, buf, 0, buf.length, offset);
        } finally {
          fs.closeSync(fd);
        }
        info.receivedBytes = Math.max(info.receivedBytes, offset + buf.length);
        res.json({ ok: true, receivedBytes: info.receivedBytes });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.post('/api/remote-fs/:deskId/upload-complete/:uploadId', enforceAuthIfRequired, (req, res) => {
    try {
      const info = activeChunkUploads.get(req.params.uploadId);
      if (!info || info.deskId !== req.params.deskId) {
        return res.status(404).json({ error: 'Upload session not found' });
      }
      const { fullPath, relPath } = resolveSafeRemotePath(info.deskId, info.relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      try {
        fs.renameSync(info.tempPath, fullPath);
      } catch {
        fs.copyFileSync(info.tempPath, fullPath);
        fs.unlinkSync(info.tempPath);
      }
      activeChunkUploads.delete(req.params.uploadId);
      const st = fs.statSync(fullPath);
      addAuditLog({
        event: 'file_transfer',
        actorId: req.user?.email || 'local',
        targetId: info.deskId,
        targetName: info.deskId,
        detail: `Uploaded "${relPath}" (${st.size} bytes · chunked stream)`,
      });
      res.status(201).json({
        name: path.basename(fullPath),
        path: relPath,
        isDir: false,
        size: st.size,
        modifiedAt: st.mtimeMs,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/api/remote-fs/:deskId/upload-abort/:uploadId', enforceAuthIfRequired, (req, res) => {
    const info = activeChunkUploads.get(req.params.uploadId);
    if (info && info.deskId === req.params.deskId) {
      if (fs.existsSync(info.tempPath)) {
        try {
          fs.unlinkSync(info.tempPath);
        } catch {
          // ignore
        }
      }
      activeChunkUploads.delete(req.params.uploadId);
    }
    res.json({ aborted: true });
  });

  router.post('/api/remote-fs/:deskId/mkdir', enforceAuthIfRequired, (req, res) => {
    try {
      const targetRel = req.body?.path || req.body?.name;
      const { fullPath, relPath } = resolveSafeRemotePath(req.params.deskId, targetRel);
      if (!relPath) throw new Error('Folder name required');
      fs.mkdirSync(fullPath, { recursive: true });
      res.status(201).json({
        name: path.basename(fullPath),
        path: relPath,
        isDir: true,
        size: 0,
        modifiedAt: Date.now(),
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Query-path variants (support nested folders cleanly!)
  router.get('/api/remote-fs/:deskId/download', (req, res) => {
    try {
      const { fullPath } = resolveSafeRemotePath(req.params.deskId, String(req.query.path || ''));
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        return res.status(404).json({ error: 'File not found' });
      }
      res.download(fullPath, path.basename(fullPath));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/api/remote-fs/:deskId/download/:name', (req, res) => {
    try {
      const dir = getSafeRemoteDir(req.params.deskId);
      const name = safeFileName(req.params.name);
      const target = path.join(dir, name);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return res.status(404).json({ error: 'File not found' });
      }
      res.download(target, name);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/api/remote-fs/:deskId/content', enforceAuthIfRequired, (req, res) => {
    try {
      const { fullPath, relPath } = resolveSafeRemotePath(req.params.deskId, String(req.query.path || ''));
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        return res.status(404).json({ error: 'File not found' });
      }
      const st = fs.statSync(fullPath);
      if (st.size > 2 * 1024 * 1024) {
        return res.status(400).json({ error: 'File is large — use Download to open locally.' });
      }
      res.json({ name: path.basename(fullPath), path: relPath, content: fs.readFileSync(fullPath, 'utf8').slice(0, 200000) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/api/remote-fs/:deskId/content', enforceAuthIfRequired, (req, res) => {
    try {
      const { fullPath, relPath } = resolveSafeRemotePath(req.params.deskId, String(req.query.path || req.body?.path || ''));
      const content = String(req.body?.content ?? '');
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
      res.json({ name: path.basename(fullPath), path: relPath, size: Buffer.byteLength(content, 'utf8'), modifiedAt: Date.now() });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/api/remote-fs/:deskId/item', enforceAuthIfRequired, (req, res) => {
    try {
      const { fullPath, relPath } = resolveSafeRemotePath(req.params.deskId, String(req.query.path || ''));
      if (!relPath) return res.status(400).json({ error: 'Cannot delete root folder' });
      if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'Not found' });
      fs.rmSync(fullPath, { recursive: true, force: true });
      res.json({ deleted: true, path: relPath });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/api/remote-fs/:deskId/content/:name', enforceAuthIfRequired, (req, res) => {
    try {
      const dir = getSafeRemoteDir(req.params.deskId);
      const name = safeFileName(req.params.name);
      const target = path.join(dir, name);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return res.status(404).json({ error: 'File not found' });
      }
      res.json({ name, content: fs.readFileSync(target, 'utf8').slice(0, 100000) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/api/remote-fs/:deskId/content/:name', enforceAuthIfRequired, (req, res) => {
    try {
      const dir = getSafeRemoteDir(req.params.deskId);
      const name = safeFileName(req.params.name);
      const content = String(req.body?.content ?? '');
      fs.writeFileSync(path.join(dir, name), content, 'utf8');
      res.json({ name, size: Buffer.byteLength(content, 'utf8'), modifiedAt: Date.now() });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/api/remote-fs/:deskId/:name', enforceAuthIfRequired, (req, res) => {
    try {
      const dir = getSafeRemoteDir(req.params.deskId);
      const name = safeFileName(req.params.name);
      const target = path.join(dir, name);
      if (!fs.existsSync(target)) return res.status(404).json({ error: 'Not found' });
      fs.rmSync(target, { recursive: true, force: true });
      res.json({ deleted: true, name });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Settings (merges nested branding safely)
  router.get('/api/settings', enforceAuthIfRequired, (_req, res) => {
    res.json(loadStore().settings);
  });

  router.patch('/api/settings', enforceAuthIfRequired, (req, res) => {
    const store = loadStore();
    const patch = req.body || {};
    if (patch.requireLogin === true && !req.user) {
      return res.status(403).json({
        error: 'Please sign in first before enabling server-wide Require Login so you do not lock yourself out.',
      });
    }
    const nextBranding = patch.branding
      ? { ...store.settings.branding, ...patch.branding }
      : store.settings.branding;
    // Cap custom logo size safely
    if (nextBranding.logoDataUrl && nextBranding.logoDataUrl.length > 750_000) {
      return res.status(400).json({ error: 'Custom logo image must be under 500 KB.' });
    }
    store.settings = {
      ...store.settings,
      ...patch,
      branding: nextBranding,
    };
    saveStore(store);
    if (patch.branding) {
      addAuditLog({
        event: 'branding_updated',
        actorId: req.user?.email || 'local',
        targetId: 'branding',
        targetName: nextBranding.appName,
        detail: `Updated brand "${nextBranding.appName}" · accent ${nextBranding.accentColor}`,
      });
    }
    res.json(store.settings);
  });

  // Audit Logs
  router.get('/api/audit', enforceAuthIfRequired, (_req, res) => {
    res.json(loadStore().auditLogs.slice(0, 120));
  });

  router.post('/api/audit', enforceAuthIfRequired, (req, res) => {
    res.status(201).json(addAuditLog(req.body || {}));
  });

  router.delete('/api/audit', enforceAuthIfRequired, (_req, res) => {
    const store = loadStore();
    store.auditLogs = [];
    saveStore(store);
    res.json({ cleared: true });
  });

  // Native Python Companion Agent download
  const resolveAgentUrls = (req) => {
    const wsUrl =
      req.query.target === 'prod'
        ? 'wss://balasoftware.in/swiftdesk/ws'
        : getWsPublicUrl(req, mountPrefix);
    return { wsUrl, httpBase: getHttpPublicBase(req, mountPrefix) };
  };

  // Real agent source (v2) — used by installers and portable setups.
  router.get('/api/agent/source', (req, res) => {
    const src = agentSource();
    if (!src) {
      const { wsUrl } = resolveAgentUrls(req);
      res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
      return res.send(generatePythonAgent(wsUrl));
    }
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="swiftdesk_agent.py"');
    res.send(src);
  });

  router.get('/api/agent/download', (req, res) => {
    const src = agentSource();
    if (src) {
      res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="swiftdesk_agent.py"');
      return res.send(src);
    }
    const { wsUrl } = resolveAgentUrls(req);
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="swiftdesk_agent.py"');
    res.send(generatePythonAgent(wsUrl));
  });

  router.get('/api/agent/requirements', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="requirements.txt"');
    res.send(agentRequirements());
  });

  // Download-center manifest: platforms, installers, sizes and copy-paste commands.
  router.get('/api/agent/manifest', (req, res) => {
    const { wsUrl, httpBase } = resolveAgentUrls(req);
    res.json(
      buildManifest({
        wsUrl,
        httpBase,
        deskId: req.query.id || '',
        pin: req.query.pin || '',
        alias: req.query.alias || '',
      })
    );
  });

  // Generated per-OS installer with relay URL + Desk ID + PIN already baked in.
  router.get('/api/agent/installer/:platform', (req, res) => {
    const platform = String(req.params.platform || '').toLowerCase();
    if (!readInstaller(platform)) {
      return res.status(404).json({ error: `Unknown platform "${platform}"` });
    }
    if (req.query.target === 'prod') {
      // Nothing special: prod simply uses its own forwarded host.
    }
    const { wsUrl, httpBase } = resolveAgentUrls(req);
    const built = buildInstaller(platform, {
      wsUrl,
      httpBase,
      deskId: req.query.id || '',
      pin: req.query.pin || '',
      alias: req.query.alias || '',
    });
    if (!built) return res.status(500).json({ error: 'Installer template missing' });
    res.setHeader('Content-Type', built.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${built.filename}"`);
    res.send(built.body);
  });

  // Production deploy config downloads (for https://balasoftware.in/swiftdesk)
  router.get('/api/deploy/nginx', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nginx-swiftdesk.conf"');
    res.send(NGINX_SWIFTDESK_CONF);
  });

  router.get('/api/deploy/apache', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="apache-swiftdesk.conf"');
    res.send(APACHE_SWIFTDESK_CONF);
  });

  router.get('/api/deploy/pm2', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ecosystem.config.cjs"');
    res.send(PM2_ECOSYSTEM_CJS);
  });

  router.get('/api/deploy/coturn', (req, res) => {
    const store = loadStore();
    const domain = String(req.query.domain || 'balasoftware.in').replace(/[^a-zA-Z0-9.-]/g, '');
    const user = String(req.query.user || store.settings.turnUsername || 'swiftdesk').replace(/[^a-zA-Z0-9_-]/g, '');
    const pass = String(req.query.pass || store.settings.turnCredential || 'CHANGE_STRONG_PASS_123');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="turnserver.conf"');
    res.send(generateCoturnConf(domain, user, pass));
  });

  // Static Vite build serving with SPA fallback
  if (fs.existsSync(DIST_DIR)) {
    router.use(express.static(DIST_DIR, { index: 'index.html' }));
    router.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  return router;
}

// Redirect /swiftdesk -> /swiftdesk/ so relative ./assets/* URLs always resolve cleanly
app.get(BASE_PATH, (req, res, next) => {
  if (req.originalUrl === BASE_PATH || req.originalUrl.startsWith(`${BASE_PATH}?`)) {
    const qs = req.originalUrl.slice(BASE_PATH.length);
    return res.redirect(301, `${BASE_PATH}/${qs}`);
  }
  next();
});

// Mount at /swiftdesk (ALWAYS enabled — matches https://balasoftware.in/swiftdesk/)
app.use(BASE_PATH, createSwiftDeskRouter(BASE_PATH));

// Also mount at '/' unless SUBPATH_ONLY=true (keeps sandbox preview & localhost dev effortless)
if (!SUBPATH_ONLY) {
  app.use('/', createSwiftDeskRouter(''));
}

// ---------------------------------------------------------------------------
// HTTP + WebSocket Server (supports BOTH /swiftdesk/ws AND /ws)
// ---------------------------------------------------------------------------
const server = http.createServer(app);
// Allow long-running unrestricted large file uploads without dropping mid-stream
server.requestTimeout = 0;
server.headersTimeout = 120000;
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 32 * 1024 * 1024,
  perMessageDeflate: false, // Zero compression delay for ultra-fast remote input & binary chunks
});

const allowedWsPaths = new Set([`${BASE_PATH}/ws`]);
if (!SUBPATH_ONLY) allowedWsPaths.add('/ws');

server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url || '/', 'http://localhost').pathname;
  if (allowedWsPaths.has(pathname)) {
    try {
      socket.setNoDelay(true); // Disable Nagle algorithm for instant cursor/key frames
    } catch {
      // ignore
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

wss.on('connection', (ws) => {
  let myDeskId = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString('utf8'));
    } catch {
      return;
    }

    const type = msg.type;
    if (type === 'ping') {
      return sendJson(ws, { type: 'pong', ts: msg.ts, serverTime: Date.now() });
    }

    if (type === 'register') {
      const cleanId = normalizeDeskId(msg.deskId);
      if (!cleanId) return;
      myDeskId = cleanId;
      const store = loadStore();
      const uCfg = store.unattendedConfigs[cleanId];
      const peerObj = {
        ws,
        deskId: cleanId,
        alias: msg.alias || uCfg?.alias || '',
        name: msg.name || `Desk ${cleanId}`,
        os: msg.os || 'browser',
        osLabel: msg.osLabel || 'Web Browser',
        role: msg.role === 'agent' ? 'agent' : 'browser',
        monitors: Number(msg.monitors || 1),
        connectedAt: Date.now(),
        agentPasswordHash:
          msg.role === 'agent' && msg.unattendedPassword
            ? hashPassword(msg.unattendedPassword)
            : null,
      };
      peers.set(cleanId, peerObj);
      sendJson(ws, {
        type: 'registered',
        deskId: cleanId,
        alias: peerObj.alias,
        onlineCount: peers.size,
        peers: getPublicPeersList(),
      });
      broadcastPresence();
      return;
    }

    if (!myDeskId) return;

    if (type === 'call-request') {
      const target = resolvePeerByTarget(msg.to);
      if (!target) {
        return sendJson(ws, {
          type: 'call-error',
          to: msg.to,
          code: 'offline',
          message: `Desk "${msg.to}" is not currently online on the relay.`,
        });
      }
      if (target.deskId === myDeskId) {
        return sendJson(ws, {
          type: 'call-error',
          to: msg.to,
          code: 'self',
          message: 'Cannot connect to the same tab! Click "2nd Peer Tab" or use an Instant Demo workstation.',
        });
      }

      const store = loadStore();
      const uCfg = store.unattendedConfigs[target.deskId];
      let unattendedAuthorized = false;
      let autoPrivacy = false;
      let autoRecord = false;
      let profileId = 'default';

      if (target.role === 'agent') {
        if (!target.agentPasswordHash) {
          unattendedAuthorized = true;
        } else if (msg.password && verifyPassword(msg.password, target.agentPasswordHash)) {
          unattendedAuthorized = true;
        }
      } else if (uCfg?.enabled) {
        profileId = uCfg.profileId || 'unattended_safe';
        autoPrivacy = Boolean(uCfg.autoPrivacy);
        autoRecord = Boolean(uCfg.autoRecord);
        if (uCfg.trustedIds?.includes(myDeskId)) {
          unattendedAuthorized = true;
        } else if (uCfg.passwordHash && msg.password && verifyPassword(msg.password, uCfg.passwordHash)) {
          unattendedAuthorized = true;
        }
      }

      const caller = peers.get(myDeskId);
      addAuditLog({
        event: 'call_request',
        actorId: myDeskId,
        targetId: target.deskId,
        targetName: target.name,
        detail: unattendedAuthorized
          ? 'Outgoing session authorized via Unattended Access'
          : 'Outgoing interactive session request sent',
      });

      sendJson(target.ws, {
        type: 'incoming-call',
        from: myDeskId,
        fromName: msg.fromName || caller?.name || `Desk ${myDeskId}`,
        fromAlias: caller?.alias || '',
        fromOs: caller?.osLabel || 'Web Browser',
        requestedMode: msg.mode || 'control',
        unattendedAuthorized,
        autoPrivacy,
        autoRecord,
        profileId,
        sessionId: msg.sessionId || crypto.randomUUID(),
      });
      return;
    }

    const relayTypes = new Set([
      'call-accept',
      'call-reject',
      'call-cancel',
      'call-end',
      'rtc-offer',
      'rtc-answer',
      'rtc-ice',
      'privacy-toggle',
      'annotation-stroke',
      'annotation-clear',
      'chat-message',
      'remote-input',
      'clipboard-sync',
      'clipboard-request',
      'file-meta',
      'file-chunk',
      'session-permissions',
      'switch-monitor',
      'quality-change',
      'agent-frame',
      'remote-action',
    ]);

    if (relayTypes.has(type) && msg.to) {
      const target = resolvePeerByTarget(msg.to);
      if (target) sendJson(target.ws, { ...msg, from: myDeskId });
    }
  });

  ws.on('close', () => {
    if (myDeskId && peers.get(myDeskId)?.ws === ws) {
      peers.delete(myDeskId);
      broadcastPresence();
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`SwiftDesk server listening on http://${HOST}:${PORT}${BASE_PATH}/`);
  if (!SUBPATH_ONLY) {
    console.log(`Also accessible at root: http://${HOST}:${PORT}/`);
  }
  console.log(`WebSocket relay ready at: ${Array.from(allowedWsPaths).join(', ')}`);
});
