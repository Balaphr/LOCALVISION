import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const RECORDINGS_DIR = path.join(DATA_DIR, 'recordings');
export const REMOTE_FS_DIR = path.join(DATA_DIR, 'remote_fs');
export const TEMP_UPLOADS_DIR = path.join(DATA_DIR, '.uploads');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

export function ensureDirs() {
  for (const dir of [DATA_DIR, RECORDINGS_DIR, REMOTE_FS_DIR, TEMP_UPLOADS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !password) return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function normalizeDeskId(raw) {
  return String(raw || '').replace(/\s+/g, '').replace(/-/g, '').trim().toLowerCase();
}

export function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role || 'operator',
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || null,
  };
}

export const DEFAULT_BRANDING = {
  appName: 'SwiftDesk',
  companyName: 'Bala Software',
  tagline: 'Ultra-Fast Remote Desktop',
  accentColor: '#ef443b',
  logoDataUrl: '',
  publicDomain: 'https://balasoftware.in/swiftdesk',
};

export const DEFAULT_SETTINGS = {
  theme: 'light',
  language: 'en',
  requireLogin: false,
  branding: { ...DEFAULT_BRANDING },
  qualityMode: 'balanced',
  targetFps: 60,
  codec: 'VP9',
  viewMode: 'shrink',
  showRemoteCursor: true,
  showTelemetryHud: true,
  hardwareAcceleration: true,
  lowLatencyMode: true,
  audioEnabled: true,
  autoRecordOutgoing: false,
  autoRecordIncoming: false,
  recordingQuality: 'high',
  defaultPrivacyOnUnattended: true,
  privacyCurtainMessage:
    'Screen hidden by authorized SwiftDesk operator. Press Ctrl+Alt+P for emergency unlock.',
  blockLocalInputInPrivacy: true,
  lockRemoteOnDisconnect: false,
  requireTwoStepForUnknown: false,
  enableDiscovery: true,
  enableDirectP2P: true,
  stunServers: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
  turnEnabled: false,
  turnUrl: 'turn:balasoftware.in:3478',
  turnUsername: 'swiftdesk',
  turnCredential: '',
  defaultPermissionProfile: 'default',
};

export const DEFAULT_PERMISSION_PROFILES = [
  {
    id: 'full_access',
    name: 'Full Access',
    description: 'Complete remote control including input, audio, files, clipboard, privacy screen, and recording.',
    color: 'emerald',
    permissions: {
      audio: true,
      keyboardMouse: true,
      clipboard: true,
      fileManager: true,
      privacyMode: true,
      recordSession: true,
      lockOnEnd: false,
      blockUserInput: true,
      whiteboard: true,
    },
  },
  {
    id: 'default',
    name: 'Standard Control',
    description: 'Interactive support session with keyboard, mouse, clipboard, chat, and whiteboard.',
    color: 'blue',
    permissions: {
      audio: true,
      keyboardMouse: true,
      clipboard: true,
      fileManager: true,
      privacyMode: false,
      recordSession: true,
      lockOnEnd: false,
      blockUserInput: false,
      whiteboard: true,
    },
  },
  {
    id: 'unattended_safe',
    name: 'Unattended Privacy',
    description: 'Blank physical host monitor automatically, lock OS on disconnect, and record session audit.',
    color: 'amber',
    permissions: {
      audio: false,
      keyboardMouse: true,
      clipboard: true,
      fileManager: true,
      privacyMode: true,
      recordSession: true,
      lockOnEnd: true,
      blockUserInput: true,
      whiteboard: false,
    },
  },
  {
    id: 'screen_only',
    name: 'Screen Sharing Only',
    description: 'View-only presentation mode. Remote operator cannot click, type, or transfer files.',
    color: 'slate',
    permissions: {
      audio: true,
      keyboardMouse: false,
      clipboard: false,
      fileManager: false,
      privacyMode: false,
      recordSession: false,
      lockOnEnd: false,
      blockUserInput: false,
      whiteboard: true,
    },
  },
];

export const DEMO_MACHINES = [
  {
    id: '901442810',
    alias: 'studio@sd',
    name: 'Studio-Workstation',
    os: 'linux',
    osLabel: 'Ubuntu 24.04 LTS · SwiftOS',
    theme: 'obsidian',
    resolution: '1920 × 1080',
    monitors: 2,
    cpu: 'AMD Ryzen 9 7950X (16C)',
    ram: '64 GB DDR5',
    gpu: 'RTX 4080 Super',
    ip: '10.24.8.14',
    location: 'Chennai, IN · Direct Relay',
    requiresPassword: false,
    unattendedEnabled: true,
    tags: ['Workstation', 'Demo', 'Dual Display'],
    favorite: true,
    description: 'Instant interactive workstation — open access, dual displays, terminal, editor & live stats.',
  },
  {
    id: '734218509',
    alias: 'dev-chennai@sd',
    name: 'Dev-Server-Chennai',
    os: 'linux',
    osLabel: 'Debian 12 · Production Node',
    theme: 'emerald',
    resolution: '1920 × 1080',
    monitors: 2,
    cpu: 'Intel Xeon Gold 6430',
    ram: '128 GB ECC',
    gpu: 'Virtual Framebuffer',
    ip: '172.16.40.9',
    location: 'Chennai DC-2 · 6 ms',
    requiresPassword: true,
    passwordHint: 'Demo PIN: 1234',
    unattendedEnabled: true,
    defaultPrivacy: true,
    tags: ['Server', 'Unattended', 'Production'],
    favorite: true,
    description: 'Password-protected unattended server (PIN: 1234) with auto Privacy Mode support.',
  },
  {
    id: '615883204',
    alias: 'design-mac@sd',
    name: 'Design-MacPro',
    os: 'macos',
    osLabel: 'macOS Sequoia 15.2',
    theme: 'aurora',
    resolution: '2560 × 1440',
    monitors: 2,
    cpu: 'Apple M3 Max (16-Core)',
    ram: '96 GB Unified',
    gpu: '40-Core Metal GPU',
    ip: '10.24.12.77',
    location: 'Bengaluru, IN · 14 ms',
    requiresPassword: false,
    unattendedEnabled: true,
    tags: ['Design', 'macOS', 'Creative'],
    favorite: false,
    description: 'High-DPI creative workstation with smooth 60 FPS video mode & dual display.',
  },
];

function createDefaultUsers(now) {
  return [
    {
      id: 'usr-admin-1',
      name: 'Bala Admin',
      email: 'admin@balasoftware.in',
      role: 'admin',
      passwordHash: hashPassword('admin1234'),
      createdAt: now,
      lastLoginAt: null,
    },
  ];
}

function createInitialStore() {
  const now = Date.now();
  return {
    version: 2,
    users: createDefaultUsers(now),
    authSessions: [], // { token, userId, createdAt, expiresAt }
    devices: [
      {
        id: '901442810',
        alias: 'studio@sd',
        name: 'Studio-Workstation',
        os: 'linux',
        osLabel: 'Ubuntu 24.04 LTS',
        tags: ['Workstation', 'Demo', 'Dual Display'],
        favorite: true,
        isDemo: true,
        unattendedEnabled: true,
        requiresPassword: false,
        lastConnected: now - 1000 * 60 * 12,
        lastDurationSec: 428,
        notes: 'Primary interactive demo desktop with open access.',
        createdAt: now - 86400000 * 14,
      },
      {
        id: '734218509',
        alias: 'dev-chennai@sd',
        name: 'Dev-Server-Chennai',
        os: 'linux',
        osLabel: 'Debian 12 Server',
        tags: ['Server', 'Unattended', 'Production'],
        favorite: true,
        isDemo: true,
        unattendedEnabled: true,
        requiresPassword: true,
        passwordHint: 'PIN: 1234',
        lastConnected: now - 1000 * 60 * 60 * 3,
        lastDurationSec: 1245,
        notes: 'Unattended access protected by scrypt password (demo PIN: 1234).',
        createdAt: now - 86400000 * 30,
      },
      {
        id: '615883204',
        alias: 'design-mac@sd',
        name: 'Design-MacPro',
        os: 'macos',
        osLabel: 'macOS Sequoia 15.2',
        tags: ['Design', 'macOS'],
        favorite: false,
        isDemo: true,
        unattendedEnabled: true,
        requiresPassword: false,
        lastConnected: now - 1000 * 60 * 60 * 19,
        lastDurationSec: 890,
        notes: 'Dual monitor 60 FPS design box.',
        createdAt: now - 86400000 * 21,
      },
      {
        id: '528901347',
        alias: 'office-win11@sd',
        name: 'Accounts-PC-Win11',
        os: 'windows',
        osLabel: 'Windows 11 Pro 24H2',
        tags: ['Office', 'Windows'],
        favorite: false,
        isDemo: false,
        unattendedEnabled: true,
        requiresPassword: true,
        lastConnected: now - 1000 * 60 * 60 * 48,
        lastDurationSec: 315,
        notes: 'Connect using SwiftDesk Native Agent on Windows PC.',
        createdAt: now - 86400000 * 45,
      },
      {
        id: '319476205',
        alias: 'home-nas@sd',
        name: 'Home-Media-NAS',
        os: 'linux',
        osLabel: 'TrueNAS Scale',
        tags: ['Home', 'Storage'],
        favorite: false,
        isDemo: false,
        unattendedEnabled: true,
        requiresPassword: true,
        lastConnected: now - 1000 * 60 * 60 * 96,
        lastDurationSec: 184,
        notes: 'Backup storage server on LAN.',
        createdAt: now - 86400000 * 60,
      },
    ],
    unattendedConfigs: {
      '734218509': {
        deskId: '734218509',
        alias: 'dev-chennai@sd',
        enabled: true,
        passwordHash: hashPassword('1234'),
        profileId: 'unattended_safe',
        trustedIds: [],
        autoPrivacy: true,
        autoRecord: false,
        lockOnDisconnect: true,
        allowWakeOnLan: true,
        updatedAt: now,
      },
      '901442810': {
        deskId: '901442810',
        alias: 'studio@sd',
        enabled: true,
        passwordHash: null,
        profileId: 'full_access',
        trustedIds: [],
        autoPrivacy: false,
        autoRecord: false,
        lockOnDisconnect: false,
        allowWakeOnLan: true,
        updatedAt: now,
      },
      '615883204': {
        deskId: '615883204',
        alias: 'design-mac@sd',
        enabled: true,
        passwordHash: null,
        profileId: 'full_access',
        trustedIds: [],
        autoPrivacy: false,
        autoRecord: false,
        lockOnDisconnect: false,
        allowWakeOnLan: false,
        updatedAt: now,
      },
    },
    recordings: [],
    settings: { ...DEFAULT_SETTINGS, branding: { ...DEFAULT_BRANDING } },
    auditLogs: [
      {
        id: crypto.randomUUID(),
        timestamp: now - 1000 * 60 * 12,
        event: 'session_closed',
        actorId: 'local',
        targetId: '901442810',
        targetName: 'Studio-Workstation',
        status: 'ok',
        detail: 'Session ended cleanly (7m 08s · VP9 60fps · avg 9 ms)',
      },
      {
        id: crypto.randomUUID(),
        timestamp: now - 1000 * 60 * 60 * 3,
        event: 'privacy_enabled',
        actorId: 'local',
        targetId: '734218509',
        targetName: 'Dev-Server-Chennai',
        status: 'ok',
        detail: 'Privacy curtain activated via Unattended Privacy profile',
      },
      {
        id: crypto.randomUUID(),
        timestamp: now - 1000 * 60 * 60 * 3 - 5000,
        event: 'unattended_auth',
        actorId: 'local',
        targetId: '734218509',
        targetName: 'Dev-Server-Chennai',
        status: 'ok',
        detail: 'Authenticated using scrypt password token (TLS 1.3)',
      },
    ],
  };
}

function migrateStore(store) {
  let dirty = false;
  if (!Array.isArray(store.users) || store.users.length === 0) {
    store.users = createDefaultUsers(Date.now());
    dirty = true;
  }
  if (!Array.isArray(store.authSessions)) {
    store.authSessions = [];
    dirty = true;
  }
  store.settings = {
    ...DEFAULT_SETTINGS,
    ...(store.settings || {}),
    branding: {
      ...DEFAULT_BRANDING,
      ...(store.settings?.branding || {}),
    },
  };
  if (!store.recordingStorage || typeof store.recordingStorage !== 'object') {
    store.recordingStorage = {
      provider: 'local',
      enabled: false,
      mode: 'hybrid',
      label: 'Local VPS Vault',
      endpoint: '',
      testUrl: '',
      region: 'auto',
      bucket: 'swiftdesk-recordings',
      prefix: 'recordings',
      folderId: '',
      authHeader: 'Authorization',
      authScheme: 'Bearer',
      publicBaseUrl: '',
      forcePathStyle: true,
      accessKeyIdEnc: '',
      apiKeyEnc: '',
      lastTestedAt: null,
      lastTestOk: null,
      lastTestMessage: '',
      lastTestLatencyMs: null,
      updatedAt: null,
    };
    dirty = true;
  }
  if (store.version !== 3) {
    store.version = 3;
    dirty = true;
  }
  return dirty;
}

function seedRemoteFiles() {
  const seeds = {
    '901442810': {
      'README.txt':
        'Welcome to Studio-Workstation (901 442 810)!\nHosted ready for https://balasoftware.in/swiftdesk\n\nTry opening Terminal on this desktop and running:\n  ls\n  cat README.txt\n  neofetch\n  ping google.com\n',
      'deploy-notes.md':
        '# Bala Software · SwiftDesk Release Checklist\n\n- [x] Isolated subpath mount: /swiftdesk (camera app at / untouched)\n- [x] Isolated backend port: 127.0.0.1:3045\n- [x] WebRTC STUN + custom TURN server support\n- [x] Tamil + English UI switcher (EN / தமிழ்)\n- [x] User Login accounts & scrypt password vault\n- [x] Custom Branding, Privacy Curtain & .webm Recording\n',
      'server-config.json': JSON.stringify(
        {
          hostname: 'studio-workstation',
          deskId: '901442810',
          alias: 'studio@sd',
          publicUrl: 'https://balasoftware.in/swiftdesk',
          codec: 'VP9',
          maxFps: 60,
          unattended: true,
          privacyCurtain: 'supported',
        },
        null,
        2
      ),
      'quarterly-metrics.csv':
        'Month,Sessions,AvgLatencyMs,UptimePct,TransferGB\nSep,142,11.2,99.98,48.4\nOct,189,9.8,99.99,63.1\nNov,224,8.6,100.00,79.5\nDec,118,8.1,100.00,41.2\n',
    },
    '734218509': {
      'README.txt':
        'Dev-Server-Chennai (734 218 509)\nProtected by Unattended Access Password (demo PIN: 1234).\nAuto Privacy Mode enabled.\n',
      'nginx-swiftdesk.conf':
        'location = /swiftdesk { return 301 /swiftdesk/; }\nlocation ^~ /swiftdesk/ {\n  proxy_pass http://127.0.0.1:3045/swiftdesk/;\n  proxy_http_version 1.1;\n  proxy_set_header Upgrade $http_upgrade;\n  proxy_set_header Connection "upgrade";\n  proxy_set_header Host $host;\n}\n',
      'health.log':
        '[2026-12-07 09:00:01] OK relay-node-chennai rtt=6ms cpu=14% mem=38%\n[2026-12-07 12:00:01] OK relay-node-chennai rtt=5ms cpu=19% mem=41%\n[2026-12-07 16:00:01] OK relay-node-chennai rtt=6ms cpu=12% mem=37%\n',
    },
    '615883204': {
      'README.txt':
        'Design-MacPro (615 883 204)\nApple M3 Max · 96 GB Unified · Dual Display 60 FPS.\n',
      'brand-tokens.css':
        ':root {\n  --swift-red: #ef443b;\n  --swift-slate: #0f131a;\n  --swift-surface: #ffffff;\n  --swift-emerald: #10b981;\n}\n',
      'storyboard-notes.txt':
        'Scene 1: Instant 9-digit Desk ID pairing\nScene 2: Privacy screen blackout demo\nScene 3: High-FPS recording export (.webm)\n',
    },
  };

  for (const [deskId, files] of Object.entries(seeds)) {
    const dir = path.join(REMOTE_FS_DIR, deskId);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(dir, name), content, 'utf8');
      }
    }
  }
}

let cachedStore = null;

export function loadStore() {
  ensureDirs();
  seedRemoteFiles();
  if (cachedStore) return cachedStore;
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      cachedStore = JSON.parse(raw);
      if (migrateStore(cachedStore)) {
        saveStore(cachedStore);
      }
      return cachedStore;
    } catch (err) {
      console.error('Failed to parse store.json, recreating:', err);
    }
  }
  cachedStore = createInitialStore();
  saveStore(cachedStore);
  return cachedStore;
}

export function saveStore(store = cachedStore) {
  ensureDirs();
  cachedStore = store;
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function addAuditLog(entry) {
  const store = loadStore();
  const item = {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    event: entry.event || 'info',
    actorId: entry.actorId || 'system',
    targetId: entry.targetId || '',
    targetName: entry.targetName || '',
    status: entry.status || 'ok',
    detail: entry.detail || '',
  };
  store.auditLogs.unshift(item);
  if (store.auditLogs.length > 250) {
    store.auditLogs = store.auditLogs.slice(0, 250);
  }
  saveStore(store);
  return item;
}

export function sanitizeUnattendedConfig(cfg, deskId) {
  if (!cfg) {
    return {
      deskId,
      alias: '',
      enabled: false,
      hasPassword: false,
      profileId: 'unattended_safe',
      trustedIds: [],
      autoPrivacy: false,
      autoRecord: false,
      lockOnDisconnect: false,
      allowWakeOnLan: false,
      updatedAt: null,
    };
  }
  return {
    deskId: cfg.deskId || deskId,
    alias: cfg.alias || '',
    enabled: Boolean(cfg.enabled),
    hasPassword: Boolean(cfg.passwordHash),
    profileId: cfg.profileId || 'unattended_safe',
    trustedIds: Array.isArray(cfg.trustedIds) ? cfg.trustedIds : [],
    autoPrivacy: Boolean(cfg.autoPrivacy),
    autoRecord: Boolean(cfg.autoRecord),
    lockOnDisconnect: Boolean(cfg.lockOnDisconnect),
    allowWakeOnLan: Boolean(cfg.allowWakeOnLan),
    updatedAt: cfg.updatedAt || null,
  };
}

export function getSafeRemoteDir(deskId) {
  const clean = normalizeDeskId(deskId).replace(/[^a-z0-9_-]/g, '');
  if (!clean) throw new Error('Invalid desk ID');
  const dir = path.join(REMOTE_FS_DIR, clean);
  if (!dir.startsWith(REMOTE_FS_DIR)) throw new Error('Path escape rejected');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'README.txt'),
      `SwiftDesk shared remote folder for Desk ${clean}.\nUpload files here for instant cross-device transfer.\n`,
      'utf8'
    );
  }
  return dir;
}

export function safeFileName(name) {
  const base = path.basename(String(name || '')).replace(/[\0<>:"/\\|?*]/g, '_').trim();
  if (!base || base === '.' || base === '..') throw new Error('Invalid filename');
  return base;
}

/**
 * Safely resolves a nested relative path (for unrestricted folder & multi-file transfers)
 * strictly inside `REMOTE_FS_DIR/<deskId>`. Prevents path traversal (`../`) & null bytes
 * while allowing ANY file extension or dotfile!
 */
export function resolveSafeRemotePath(deskId, relPath = '') {
  const rootDir = getSafeRemoteDir(deskId);
  const raw = String(relPath || '').replace(/\\/g, '/').trim();
  if (!raw || raw === '/' || raw === '.') {
    return { rootDir, fullPath: rootDir, relPath: '' };
  }
  if (raw.includes('\0')) throw new Error('Invalid path');
  const parts = raw
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.');
  const cleanParts = [];
  for (const seg of parts) {
    if (seg === '..') throw new Error('Path traversal rejected');
    const safeSeg = seg.replace(/[\0<>:"|?*]/g, '_');
    if (!safeSeg || safeSeg === '.' || safeSeg === '..') throw new Error('Invalid path segment');
    cleanParts.push(safeSeg);
  }
  const cleanRel = cleanParts.join('/');
  const fullPath = path.resolve(rootDir, cleanRel);
  const normalizedRoot = path.resolve(rootDir);
  if (fullPath !== normalizedRoot && !fullPath.startsWith(normalizedRoot + path.sep)) {
    throw new Error('Path escape rejected');
  }
  return { rootDir: normalizedRoot, fullPath, relPath: cleanRel };
}

export function getUserFromToken(token) {
  if (!token) return null;
  const store = loadStore();
  const now = Date.now();
  const sess = store.authSessions.find((s) => s.token === token && s.expiresAt > now);
  if (!sess) return null;
  const user = store.users.find((u) => u.id === sess.userId);
  return user || null;
}

export function createAuthSession(userId) {
  const store = loadStore();
  const now = Date.now();
  store.authSessions = store.authSessions.filter((s) => s.expiresAt > now).slice(-50);
  const token = crypto.randomBytes(32).toString('hex');
  store.authSessions.push({
    token,
    userId,
    createdAt: now,
    expiresAt: now + 1000 * 60 * 60 * 24 * 14, // 14 days
  });
  saveStore(store);
  return token;
}

export function revokeAuthSession(token) {
  if (!token) return;
  const store = loadStore();
  store.authSessions = store.authSessions.filter((s) => s.token !== token);
  saveStore(store);
}
