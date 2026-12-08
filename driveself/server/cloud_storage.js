/**
 * DriveSelf Encrypted Cloud Storage Vault & Manual API Key Adapters
 * AES-256-GCM encryption at rest (DRIVESELF_VAULT_KEY env or data/.vault.key 0600)
 * Supports: local, s3 (R2/S3/B2/Wasabi/DO Spaces/MinIO via native AWS SigV4),
 *           bunny, supabase, cloudinary, custom_api, dropbox, gdrive
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const ENC_PREFIX = 'enc:v1:';
const MASK_PREFIX = '••••••••';

const SECRET_FIELDS = new Set([
  'secretAccessKey',
  'accessKeyId',
  'apiKey',
  'apiSecret',
  'accessToken',
  'serviceKey',
  'storagePassword',
]);

let cachedKey = null;

function getVaultKey(dataDir) {
  if (cachedKey) return cachedKey;
  const envKey = process.env.DRIVESELF_VAULT_KEY;
  if (envKey && envKey.trim()) {
    const raw = envKey.trim();
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      cachedKey = Buffer.from(raw, 'hex');
    } else {
      cachedKey = crypto.createHash('sha256').update(raw).digest();
    }
    return cachedKey;
  }
  const keyPath = path.join(dataDir, '.vault.key');
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(keyPath)) {
    const hex = fs.readFileSync(keyPath, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(hex)) {
      cachedKey = Buffer.from(hex, 'hex');
      return cachedKey;
    }
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, fresh.toString('hex') + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(keyPath, 0o600);
  } catch {
    // ignore on filesystems without POSIX chmod
  }
  cachedKey = fresh;
  return cachedKey;
}

export function encryptSecret(plain, dataDir) {
  if (!plain || typeof plain !== 'string') return '';
  if (plain.startsWith(ENC_PREFIX)) return plain;
  const key = getVaultKey(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptSecret(stored, dataDir) {
  if (!stored || typeof stored !== 'string') return '';
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  try {
    const parts = stored.slice(ENC_PREFIX.length).split(':');
    if (parts.length !== 3) return '';
    const [ivB64, tagB64, dataB64] = parts;
    const key = getVaultKey(dataDir);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plain) {
  if (!plain || typeof plain !== 'string') return '';
  if (plain.length <= 4) return MASK_PREFIX;
  return `${MASK_PREFIX}${plain.slice(-4)}`;
}

export function isMaskedValue(val) {
  return typeof val === 'string' && val.startsWith(MASK_PREFIX);
}

export function defaultStorageConfig() {
  return {
    provider: 'local', // local | s3 | bunny | supabase | cloudinary | custom_api | dropbox | gdrive
    preset: 'local',   // r2 | aws | b2 | wasabi | do | minio | bunny | supabase | cloudinary | custom_api | dropbox | gdrive
    label: 'Local VPS Disk',
    enabled: true,
    syncMode: 'hybrid', // hybrid | cloud_only | manual
    autoSyncOnUpload: true,
    keyPrefix: 'driveself/',
    connected: true,
    lastTestedAt: null,
    lastTestOk: null,
    lastTestMessage: 'Ready on local VPS storage',
    lastTestLatencyMs: 1,
    s3: {
      endpoint: '',
      region: 'auto',
      bucket: '',
      accessKeyId: '',
      secretAccessKey: '',
      publicBaseUrl: '',
      forcePathStyle: true,
    },
    bunny: {
      region: 'de', // de | ny | la | sg | syd | uk | br | jh
      storageZone: '',
      apiKey: '',
      cdnBaseUrl: '',
    },
    supabase: {
      projectUrl: '',
      bucket: 'driveself',
      apiKey: '',
      publicBucket: true,
    },
    cloudinary: {
      cloudName: '',
      apiKey: '',
      apiSecret: '',
      folder: 'driveself',
    },
    custom_api: {
      uploadUrl: '',
      testUrl: '',
      deleteUrlTemplate: '',
      apiKey: '',
      authHeader: 'Authorization',
      authPrefix: 'Bearer ',
      method: 'POST', // POST | PUT
      uploadFormat: 'multipart', // multipart | binary
      fileField: 'file',
      responseUrlPath: 'url',
      extraHeadersJson: '',
      publicBaseUrl: '',
    },
    dropbox: {
      accessToken: '',
      folderPath: '/DriveSelf',
    },
    gdrive: {
      accessToken: '',
      folderId: '',
    },
  };
}

const PROVIDER_SECTIONS = ['s3', 'bunny', 'supabase', 'cloudinary', 'custom_api', 'dropbox', 'gdrive'];

export function mergeAndEncryptStorageConfig(existing, incoming, dataDir) {
  const base = defaultStorageConfig();
  const prev = existing ? structuredClone(existing) : base;
  const next = {
    ...base,
    ...prev,
    provider: incoming.provider ?? prev.provider ?? 'local',
    preset: incoming.preset ?? prev.preset ?? incoming.provider ?? 'local',
    label: typeof incoming.label === 'string' ? incoming.label.trim().slice(0, 80) : prev.label,
    enabled: incoming.enabled !== undefined ? Boolean(incoming.enabled) : prev.enabled,
    syncMode: ['hybrid', 'cloud_only', 'manual'].includes(incoming.syncMode) ? incoming.syncMode : prev.syncMode,
    autoSyncOnUpload:
      incoming.autoSyncOnUpload !== undefined ? Boolean(incoming.autoSyncOnUpload) : prev.autoSyncOnUpload,
    keyPrefix:
      typeof incoming.keyPrefix === 'string'
        ? incoming.keyPrefix.replace(/^\/+/, '').slice(0, 120)
        : prev.keyPrefix,
  };

  for (const sec of PROVIDER_SECTIONS) {
    const prevSec = prev[sec] || base[sec];
    const incSec = incoming[sec] || {};
    const merged = { ...base[sec], ...prevSec };
    for (const [k, v] of Object.entries(incSec)) {
      if (!(k in base[sec])) continue;
      if (SECRET_FIELDS.has(k)) {
        if (typeof v === 'string') {
          const trimmed = v.trim();
          if (trimmed === '' || isMaskedValue(trimmed)) {
            // Keep previously stored encrypted secret unless explicit clear flag passed
            if (incSec[`clear_${k}`] === true) merged[k] = '';
          } else {
            merged[k] = encryptSecret(trimmed, dataDir);
          }
        }
      } else if (typeof base[sec][k] === 'boolean') {
        merged[k] = Boolean(v);
      } else if (typeof v === 'string') {
        merged[k] = k === 'authPrefix' ? v : v.trim();
      }
    }
    next[sec] = merged;
  }

  return next;
}

export function resolveDecryptedConfig(stored, dataDir) {
  const base = defaultStorageConfig();
  const out = { ...base, ...(stored || {}) };
  for (const sec of PROVIDER_SECTIONS) {
    const rawSec = { ...base[sec], ...((stored && stored[sec]) || {}) };
    const decSec = {};
    for (const [k, v] of Object.entries(rawSec)) {
      decSec[k] = SECRET_FIELDS.has(k) ? decryptSecret(v, dataDir) : v;
    }
    out[sec] = decSec;
  }
  return out;
}

export function getSafeStorageConfig(stored, dataDir) {
  const dec = resolveDecryptedConfig(stored, dataDir);
  const safe = {
    provider: dec.provider,
    preset: dec.preset,
    label: dec.label,
    enabled: dec.enabled,
    syncMode: dec.syncMode,
    autoSyncOnUpload: dec.autoSyncOnUpload,
    keyPrefix: dec.keyPrefix,
    connected: Boolean(dec.connected),
    lastTestedAt: dec.lastTestedAt || null,
    lastTestOk: dec.lastTestOk ?? null,
    lastTestMessage: dec.lastTestMessage || '',
    lastTestLatencyMs: dec.lastTestLatencyMs ?? null,
    encryption: 'AES-256-GCM',
    keySource: process.env.DRIVESELF_VAULT_KEY ? 'env:DRIVESELF_VAULT_KEY' : 'file:data/.vault.key (0600)',
  };

  for (const sec of PROVIDER_SECTIONS) {
    const raw = dec[sec];
    const clean = {};
    for (const [k, v] of Object.entries(raw)) {
      if (SECRET_FIELDS.has(k)) {
        clean[k] = maskSecret(v);
        clean[`has_${k}`] = Boolean(v && v.length > 0);
      } else {
        clean[k] = v;
      }
    }
    safe[sec] = clean;
  }
  return safe;
}

// ---------------------------------------------------------------------------
// Native AWS SigV4 Signer (Zero Dependencies — R2, S3, B2, Wasabi, DO, MinIO)
// ---------------------------------------------------------------------------
function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeS3Path(key) {
  return key
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()))
    .join('/');
}

function buildS3Url(s3, objectKey = '', query = '') {
  const rawEndpoint = (s3.endpoint || '').replace(/\/+$/, '');
  const endpoint = rawEndpoint
    ? /^https?:\/\//i.test(rawEndpoint)
      ? rawEndpoint
      : `https://${rawEndpoint}`
    : `https://s3.${s3.region || 'us-east-1'}.amazonaws.com`;
  const u = new URL(endpoint);
  const bucket = s3.bucket.trim();
  const cleanKey = objectKey.replace(/^\/+/, '');
  const encodedKey = cleanKey ? encodeS3Path(cleanKey) : '';

  if (s3.forcePathStyle !== false) {
    const basePath = u.pathname.replace(/\/+$/, '');
    u.pathname = `${basePath}/${encodeURIComponent(bucket)}${encodedKey ? '/' + encodedKey : ''}`;
  } else {
    u.hostname = `${bucket}.${u.hostname}`;
    u.pathname = encodedKey ? `/${encodedKey}` : '/';
  }
  u.search = query ? `?${query}` : '';
  return u;
}

export function signAwsV4({ method, urlObj, region, accessKeyId, secretAccessKey, headers = {}, payloadHash = 'UNSIGNED-PAYLOAD' }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';
  const resolvedRegion = (region || 'auto').trim() || 'auto';

  const normalized = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null) normalized[k.toLowerCase()] = String(v).trim();
  }
  normalized['host'] = urlObj.host;
  normalized['x-amz-date'] = amzDate;
  normalized['x-amz-content-sha256'] = payloadHash;

  const sortedKeys = Object.keys(normalized).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${normalized[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const params = [];
  for (const [k, v] of urlObj.searchParams.entries()) {
    params.push([encodeURIComponent(k), encodeURIComponent(v)]);
  }
  params.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQuery = params.map(([k, v]) => `${k}=${v}`).join('&');

  const canonicalRequest = [
    method.toUpperCase(),
    urlObj.pathname || '/',
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${resolvedRegion}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, resolvedRegion);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    ...headers,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function bunnyHost(region) {
  const r = (region || 'de').toLowerCase().trim();
  if (!r || r === 'de' || r === 'falkenstein') return 'storage.bunnycdn.com';
  return `${r}.storage.bunnycdn.com`;
}

function joinKey(prefix, filename) {
  const cleanP = (prefix || '').replace(/^\/+|\/+$/g, '');
  const cleanF = filename.replace(/^\/+/, '');
  return cleanP ? `${cleanP}/${cleanF}` : cleanF;
}

function getByPath(obj, dotPath) {
  if (!obj || !dotPath) return null;
  const parts = dotPath.split('.').filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
    else return null;
  }
  return typeof cur === 'string' ? cur : null;
}

function parseExtraHeaders(jsonStr) {
  if (!jsonStr || !jsonStr.trim()) return {};
  try {
    const parsed = JSON.parse(jsonStr);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
      }
      return out;
    }
  } catch {
    // ignore malformed extra headers
  }
  return {};
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Test Connection
// ---------------------------------------------------------------------------
export async function testStorageConnection(rawConfig, dataDir) {
  const cfg = resolveDecryptedConfig(rawConfig, dataDir);
  const start = Date.now();
  const provider = cfg.provider;

  try {
    if (provider === 'local') {
      const mediaDir = path.join(dataDir, 'media');
      fs.mkdirSync(mediaDir, { recursive: true });
      const probe = path.join(mediaDir, `.probe_${Date.now()}`);
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return {
        ok: true,
        status: 200,
        latencyMs: Date.now() - start,
        message: 'Local VPS disk read/write verified.',
        details: { path: mediaDir },
        testedAt: new Date().toISOString(),
      };
    }

    if (provider === 's3') {
      const { s3 } = cfg;
      if (!s3.bucket || !s3.accessKeyId || !s3.secretAccessKey) {
        return {
          ok: false,
          status: 400,
          latencyMs: Date.now() - start,
          message: 'Bucket, Access Key ID, and Secret Access Key are required.',
          testedAt: new Date().toISOString(),
        };
      }
      const urlObj = buildS3Url(s3, '', 'list-type=2&max-keys=1');
      const headers = signAwsV4({
        method: 'GET',
        urlObj,
        region: s3.region || 'auto',
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
        payloadHash: sha256Hex(''),
      });
      const res = await fetchWithTimeout(urlObj.toString(), { method: 'GET', headers }, 12000);
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to S3 bucket "${s3.bucket}" via AWS SigV4 (${res.status} OK).`,
          details: { endpoint: urlObj.origin, bucket: s3.bucket, region: s3.region || 'auto' },
          testedAt: new Date().toISOString(),
        };
      }
      const body = (await res.text()).slice(0, 240);
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Bucket check returned HTTP ${res.status}. Verify API key, secret, endpoint, and bucket permissions.`,
        details: { errorSnippet: body },
        testedAt: new Date().toISOString(),
      };
    }

    if (provider === 'bunny') {
      const { bunny } = cfg;
      if (!bunny.storageZone || !bunny.apiKey) {
        return {
          ok: false,
          status: 400,
          latencyMs: Date.now() - start,
          message: 'Storage Zone name and Bunny AccessKey (API Key) are required.',
          testedAt: new Date().toISOString(),
        };
      }
      const host = bunnyHost(bunny.region);
      const url = `https://${host}/${encodeURIComponent(bunny.storageZone)}/`;
      const res = await fetchWithTimeout(
        url,
        { method: 'GET', headers: { AccessKey: bunny.apiKey, accept: 'application/json' } },
        12000,
      );
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Bunny Storage zone "${bunny.storageZone}" (${host}).`,
          testedAt: new Date().toISOString(),
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Bunny Storage returned HTTP ${res.status}. Verify Storage Zone password / API key and region.`,
        testedAt: new Date().toISOString(),
      };
    }

    if (provider === 'supabase') {
      const { supabase } = cfg;
      if (!supabase.projectUrl || !supabase.bucket || !supabase.apiKey) {
        return {
          ok: false,
          status: 400,
          latencyMs: Date.now() - start,
          message: 'Project URL, Bucket name, and Service/API Key are required.',
          testedAt: new Date().toISOString(),
        };
      }
      const base = supabase.projectUrl.replace(/\/+$/, '');
      const url = `${base}/storage/v1/bucket/${encodeURIComponent(supabase.bucket)}`;
      const res = await fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${supabase.apiKey}`, apikey: supabase.apiKey },
        },
        12000,
      );
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Supabase Storage bucket "${supabase.bucket}".`,
          testedAt: new Date().toISOString(),
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Supabase Storage returned HTTP ${res.status}. Verify project URL, bucket name, and service role key.`,
        testedAt: new Date().toISOString(),
      };
    }

    if (provider === 'cloudinary') {
      const { cloudinary } = cfg;
      if (!cloudinary.cloudName || !cloudinary.apiKey || !cloudinary.apiSecret) {
        return {
          ok: false,
          status: 400,
          latencyMs: Date.now() - start,
          message: 'Cloud Name, API Key, and API Secret are required.',
          testedAt: new Date().toISOString(),
        };
      }
      const auth = Buffer.from(`${cloudinary.apiKey}:${cloudinary.apiSecret}`).toString('base64');
      const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/ping`;
      const res = await fetchWithTimeout(url, { headers: { Authorization: `Basic ${auth}` } }, 12000);
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Cloudinary cloud "${cloudinary.cloudName}".`,
          testedAt: new Date().toISOString(),
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Cloudinary returned HTTP ${res.status}. Check Cloud Name, API Key, and API Secret.`,
        testedAt: new Date().toISOString(),
      };
    }

    if (provider === 'custom_api') {
      const { custom_api: c } = cfg;
      const target = (c.testUrl || c.uploadUrl || '').trim();
      if (!target) {
        return {
          ok: false,
          status: 400,
          latencyMs: Date.now() - start,
          message: 'Upload URL (or Test URL) is required for Custom Storage API.',
          testedAt: new Date().toISOString(),
        };
      }
      const headers = parseExtraHeaders(c.extraHeadersJson);
      if (c.apiKey && c.authHeader) {
        headers[c.authHeader] = `${c.authPrefix || ''}${c.apiKey}`;
      }
      const method = c.testUrl ? 'GET' : 'HEAD';
      let res = await fetchWithTimeout(target, { method, headers }, 12000);
      if (!c.testUrl && (res.status === 405 || res.status === 501)) {
        res = await fetchWithTimeout(target, { method: 'GET', headers }, 12000);
      }
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Custom Storage API (${res.status} OK).`,
          details: { endpoint: target, authHeader: c.authHeader || 'Authorization' },
          testedAt: new Date().toISOString(),
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Custom API returned HTTP ${res.status}. Verify API Key, auth header, and endpoint URL.`,
        testedAt: new Date().toISOString(),
      };
    }

    if (provider === 'dropbox') {
      const { dropbox } = cfg;
      if (!dropbox.accessToken) {
        return {
          ok: false,
          status: 400,
          latencyMs: Date.now() - start,
          message: 'Dropbox Access Token is required.',
          testedAt: new Date().toISOString(),
        };
      }
      const res = await fetchWithTimeout(
        'https://api.dropboxapi.com/2/users/get_current_account',
        { method: 'POST', headers: { Authorization: `Bearer ${dropbox.accessToken}` } },
        12000,
      );
      const latencyMs = Date.now() - start;
      if (res.ok) {
        const info = await res.json().catch(() => ({}));
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Dropbox (${info?.email || info?.name?.display_name || 'verified'}).`,
          testedAt: new Date().toISOString(),
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Dropbox API returned HTTP ${res.status}. Token may be invalid or expired.`,
        testedAt: new Date().toISOString(),
      };
    }

    if (provider === 'gdrive') {
      const { gdrive } = cfg;
      if (!gdrive.accessToken) {
        return {
          ok: false,
          status: 400,
          latencyMs: Date.now() - start,
          message: 'Google Drive OAuth Access Token is required.',
          testedAt: new Date().toISOString(),
        };
      }
      const res = await fetchWithTimeout(
        'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota',
        { headers: { Authorization: `Bearer ${gdrive.accessToken}` } },
        12000,
      );
      const latencyMs = Date.now() - start;
      if (res.ok) {
        const info = await res.json().catch(() => ({}));
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Google Drive (${info?.user?.emailAddress || 'verified'}).`,
          testedAt: new Date().toISOString(),
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Google Drive returned HTTP ${res.status}. Token may be invalid or expired.`,
        testedAt: new Date().toISOString(),
      };
    }

    return {
      ok: false,
      status: 400,
      latencyMs: Date.now() - start,
      message: `Unknown storage provider: ${provider}`,
      testedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      message: err?.name === 'AbortError' ? 'Connection timed out after 12s.' : `Network error: ${err?.message || err}`,
      testedAt: new Date().toISOString(),
    };
  }
}

// ---------------------------------------------------------------------------
// Upload local media file to connected cloud provider
// ---------------------------------------------------------------------------
export async function uploadFileToCloud({ rawConfig, dataDir, localPath, storedName, originalName, mimeType }) {
  const cfg = resolveDecryptedConfig(rawConfig, dataDir);
  const provider = cfg.provider;
  if (provider === 'local' || !cfg.enabled) {
    return { provider: 'local', key: storedName, url: null, status: 'local' };
  }

  const stat = fs.statSync(localPath);
  const remoteKey = joinKey(cfg.keyPrefix, storedName);
  const contentType = mimeType || 'application/octet-stream';

  if (provider === 's3') {
    const { s3 } = cfg;
    const urlObj = buildS3Url(s3, remoteKey);
    const body = fs.readFileSync(localPath);
    const headers = signAwsV4({
      method: 'PUT',
      urlObj,
      region: s3.region || 'auto',
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
      headers: { 'content-type': contentType, 'content-length': String(stat.size) },
      payloadHash: 'UNSIGNED-PAYLOAD',
    });
    const res = await fetchWithTimeout(urlObj.toString(), { method: 'PUT', headers, body }, 180000);
    if (!res.ok) {
      const txt = (await res.text()).slice(0, 220);
      throw new Error(`S3 upload HTTP ${res.status}: ${txt}`);
    }
    const pubBase = (s3.publicBaseUrl || '').replace(/\/+$/, '');
    const publicUrl = pubBase ? `${pubBase}/${encodeS3Path(remoteKey)}` : null;
    return { provider: 's3', key: remoteKey, url: publicUrl, status: 'synced', syncedAt: new Date().toISOString() };
  }

  if (provider === 'bunny') {
    const { bunny } = cfg;
    const host = bunnyHost(bunny.region);
    const url = `https://${host}/${encodeURIComponent(bunny.storageZone)}/${encodeS3Path(remoteKey)}`;
    const body = fs.readFileSync(localPath);
    const res = await fetchWithTimeout(
      url,
      {
        method: 'PUT',
        headers: { AccessKey: bunny.apiKey, 'Content-Type': contentType, 'Content-Length': String(stat.size) },
        body,
      },
      180000,
    );
    if (!res.ok) throw new Error(`Bunny upload HTTP ${res.status}`);
    const cdn = (bunny.cdnBaseUrl || '').replace(/\/+$/, '');
    const publicUrl = cdn ? `${cdn}/${encodeS3Path(remoteKey)}` : null;
    return { provider: 'bunny', key: remoteKey, url: publicUrl, status: 'synced', syncedAt: new Date().toISOString() };
  }

  if (provider === 'supabase') {
    const { supabase } = cfg;
    const base = supabase.projectUrl.replace(/\/+$/, '');
    const url = `${base}/storage/v1/object/${encodeURIComponent(supabase.bucket)}/${encodeS3Path(remoteKey)}`;
    const body = fs.readFileSync(localPath);
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${supabase.apiKey}`,
          apikey: supabase.apiKey,
          'Content-Type': contentType,
          'x-upsert': 'true',
        },
        body,
      },
      180000,
    );
    if (!res.ok) throw new Error(`Supabase upload HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    const publicUrl = supabase.publicBucket
      ? `${base}/storage/v1/object/public/${encodeURIComponent(supabase.bucket)}/${encodeS3Path(remoteKey)}`
      : null;
    return { provider: 'supabase', key: remoteKey, url: publicUrl, status: 'synced', syncedAt: new Date().toISOString() };
  }

  if (provider === 'cloudinary') {
    const { cloudinary } = cfg;
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = (cloudinary.folder || 'driveself').replace(/^\/+|\/+$/g, '');
    const publicId = storedName.replace(/\.[^.]+$/, '');
    const toSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${cloudinary.apiSecret}`;
    const signature = crypto.createHash('sha1').update(toSign).digest('hex');
    const fd = new FormData();
    const buf = fs.readFileSync(localPath);
    fd.append('file', new Blob([buf], { type: contentType }), originalName || storedName);
    fd.append('api_key', cloudinary.apiKey);
    fd.append('timestamp', String(timestamp));
    fd.append('folder', folder);
    fd.append('public_id', publicId);
    fd.append('signature', signature);
    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/auto/upload`;
    const res = await fetchWithTimeout(url, { method: 'POST', body: fd }, 180000);
    if (!res.ok) throw new Error(`Cloudinary upload HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    return {
      provider: 'cloudinary',
      key: data.public_id || `${folder}/${publicId}`,
      resourceType: data.resource_type || (contentType.startsWith('video/') ? 'video' : 'image'),
      url: data.secure_url || data.url || null,
      status: 'synced',
      syncedAt: new Date().toISOString(),
    };
  }

  if (provider === 'custom_api') {
    const { custom_api: c } = cfg;
    const headers = parseExtraHeaders(c.extraHeadersJson);
    if (c.apiKey && c.authHeader) {
      headers[c.authHeader] = `${c.authPrefix || ''}${c.apiKey}`;
    }
    const buf = fs.readFileSync(localPath);
    let url = c.uploadUrl;
    if (url.includes('{key}')) url = url.replaceAll('{key}', encodeURIComponent(remoteKey));
    if (url.includes('{filename}')) url = url.replaceAll('{filename}', encodeURIComponent(storedName));

    let body;
    if (c.uploadFormat === 'binary' || c.method === 'PUT') {
      headers['Content-Type'] = contentType;
      headers['X-File-Name'] = encodeURIComponent(originalName || storedName);
      body = buf;
    } else {
      const fd = new FormData();
      fd.append(c.fileField || 'file', new Blob([buf], { type: contentType }), originalName || storedName);
      fd.append('key', remoteKey);
      body = fd;
    }

    const res = await fetchWithTimeout(url, { method: c.method || 'POST', headers, body }, 180000);
    if (!res.ok) throw new Error(`Custom API upload HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    let resolvedUrl = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const j = await res.json().catch(() => null);
      resolvedUrl = getByPath(j, c.responseUrlPath || 'url') || j?.secure_url || j?.data?.url || j?.downloadUrl || null;
    }
    if (!resolvedUrl && c.publicBaseUrl) {
      resolvedUrl = `${c.publicBaseUrl.replace(/\/+$/, '')}/${encodeS3Path(remoteKey)}`;
    }
    return { provider: 'custom_api', key: remoteKey, url: resolvedUrl, status: 'synced', syncedAt: new Date().toISOString() };
  }

  if (provider === 'dropbox') {
    const { dropbox } = cfg;
    const folder = ('/' + (dropbox.folderPath || '/DriveSelf').replace(/^\/+|\/+$/g, '')).replace(/^\/\/$/, '');
    const dbxPath = `${folder}/${storedName}`;
    const body = fs.readFileSync(localPath);
    const res = await fetchWithTimeout(
      'https://content.dropboxapi.com/2/files/upload',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${dropbox.accessToken}`,
          'Dropbox-API-Arg': JSON.stringify({ path: dbxPath, mode: 'overwrite', autorename: false, mute: true }),
          'Content-Type': 'application/octet-stream',
        },
        body,
      },
      180000,
    );
    if (!res.ok) throw new Error(`Dropbox upload HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    return { provider: 'dropbox', key: dbxPath, url: null, status: 'synced', syncedAt: new Date().toISOString() };
  }

  if (provider === 'gdrive') {
    const { gdrive } = cfg;
    const meta = { name: originalName || storedName };
    if (gdrive.folderId) meta.parents = [gdrive.folderId];
    const boundary = `driveself_${crypto.randomBytes(8).toString('hex')}`;
    const fileBuf = fs.readFileSync(localPath);
    const head = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
        `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    );
    const tail = Buffer.from(`\r\n--${boundary}--`);
    const body = Buffer.concat([head, fileBuf, tail]);
    const res = await fetchWithTimeout(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${gdrive.accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
      180000,
    );
    if (!res.ok) throw new Error(`Google Drive upload HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    const data = await res.json();
    return { provider: 'gdrive', key: data.id, url: null, status: 'synced', syncedAt: new Date().toISOString() };
  }

  throw new Error(`Unsupported provider: ${provider}`);
}

// ---------------------------------------------------------------------------
// Authenticated Cloud Proxy Streaming with HTTP 206 Range Support
// ---------------------------------------------------------------------------
export async function proxyCloudStream({ rawConfig, dataDir, cloud, req, res, fallbackMime }) {
  const cfg = resolveDecryptedConfig(rawConfig, dataDir);
  const provider = cloud?.provider;
  const range = req.headers.range;
  let fetchUrl = null;
  let headers = {};
  if (range) headers['Range'] = range;

  if (cloud?.url && (provider === 'cloudinary' || (provider === 's3' && cfg.s3.publicBaseUrl) || provider === 'bunny' && cfg.bunny.cdnBaseUrl || provider === 'supabase' && cfg.supabase.publicBucket)) {
    fetchUrl = cloud.url;
  } else if (provider === 's3') {
    const urlObj = buildS3Url(cfg.s3, cloud.key);
    headers = signAwsV4({
      method: 'GET',
      urlObj,
      region: cfg.s3.region || 'auto',
      accessKeyId: cfg.s3.accessKeyId,
      secretAccessKey: cfg.s3.secretAccessKey,
      headers: range ? { range } : {},
      payloadHash: sha256Hex(''),
    });
    fetchUrl = urlObj.toString();
  } else if (provider === 'bunny') {
    const host = bunnyHost(cfg.bunny.region);
    fetchUrl = `https://${host}/${encodeURIComponent(cfg.bunny.storageZone)}/${encodeS3Path(cloud.key)}`;
    headers['AccessKey'] = cfg.bunny.apiKey;
  } else if (provider === 'supabase') {
    const base = cfg.supabase.projectUrl.replace(/\/+$/, '');
    fetchUrl = `${base}/storage/v1/object/authenticated/${encodeURIComponent(cfg.supabase.bucket)}/${encodeS3Path(cloud.key)}`;
    headers['Authorization'] = `Bearer ${cfg.supabase.apiKey}`;
    headers['apikey'] = cfg.supabase.apiKey;
  } else if (provider === 'custom_api' && cloud.url) {
    fetchUrl = cloud.url;
    const c = cfg.custom_api;
    if (c.apiKey && c.authHeader) headers[c.authHeader] = `${c.authPrefix || ''}${c.apiKey}`;
  } else if (provider === 'dropbox') {
    fetchUrl = 'https://content.dropboxapi.com/2/files/download';
    headers['Authorization'] = `Bearer ${cfg.dropbox.accessToken}`;
    headers['Dropbox-API-Arg'] = JSON.stringify({ path: cloud.key });
  } else if (provider === 'gdrive') {
    fetchUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cloud.key)}?alt=media`;
    headers['Authorization'] = `Bearer ${cfg.gdrive.accessToken}`;
  }

  if (!fetchUrl) return false;
  const upstream = await fetch(fetchUrl, { method: provider === 'dropbox' ? 'POST' : 'GET', headers });
  if (!upstream.ok && upstream.status !== 206) {
    res.status(upstream.status).json({ error: `Cloud stream returned HTTP ${upstream.status}` });
    return true;
  }

  res.status(upstream.status);
  const ct = upstream.headers.get('content-type') || fallbackMime || 'application/octet-stream';
  res.setHeader('Content-Type', ct);
  res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
  const cl = upstream.headers.get('content-length');
  if (cl) res.setHeader('Content-Length', cl);
  const cr = upstream.headers.get('content-range');
  if (cr) res.setHeader('Content-Range', cr);
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (upstream.body) {
    const nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    });
    nodeStream.pipe(res);
  } else {
    res.end();
  }
  return true;
}

// ---------------------------------------------------------------------------
// Delete remote object from cloud storage
// ---------------------------------------------------------------------------
export async function deleteFileFromCloud({ rawConfig, dataDir, cloud }) {
  if (!cloud || !cloud.provider || cloud.provider === 'local' || !cloud.key) return;
  const cfg = resolveDecryptedConfig(rawConfig, dataDir);
  const p = cloud.provider;
  try {
    if (p === 's3') {
      const urlObj = buildS3Url(cfg.s3, cloud.key);
      const headers = signAwsV4({
        method: 'DELETE',
        urlObj,
        region: cfg.s3.region || 'auto',
        accessKeyId: cfg.s3.accessKeyId,
        secretAccessKey: cfg.s3.secretAccessKey,
        payloadHash: sha256Hex(''),
      });
      await fetchWithTimeout(urlObj.toString(), { method: 'DELETE', headers }, 12000);
    } else if (p === 'bunny') {
      const host = bunnyHost(cfg.bunny.region);
      const url = `https://${host}/${encodeURIComponent(cfg.bunny.storageZone)}/${encodeS3Path(cloud.key)}`;
      await fetchWithTimeout(url, { method: 'DELETE', headers: { AccessKey: cfg.bunny.apiKey } }, 12000);
    } else if (p === 'supabase') {
      const base = cfg.supabase.projectUrl.replace(/\/+$/, '');
      const url = `${base}/storage/v1/object/${encodeURIComponent(cfg.supabase.bucket)}/${encodeS3Path(cloud.key)}`;
      await fetchWithTimeout(
        url,
        { method: 'DELETE', headers: { Authorization: `Bearer ${cfg.supabase.apiKey}`, apikey: cfg.supabase.apiKey } },
        12000,
      );
    } else if (p === 'cloudinary') {
      const timestamp = Math.floor(Date.now() / 1000);
      const toSign = `public_id=${cloud.key}&timestamp=${timestamp}${cfg.cloudinary.apiSecret}`;
      const signature = crypto.createHash('sha1').update(toSign).digest('hex');
      const fd = new FormData();
      fd.append('public_id', cloud.key);
      fd.append('api_key', cfg.cloudinary.apiKey);
      fd.append('timestamp', String(timestamp));
      fd.append('signature', signature);
      const rt = cloud.resourceType || 'image';
      await fetchWithTimeout(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudinary.cloudName)}/${rt}/destroy`,
        { method: 'POST', body: fd },
        12000,
      );
    } else if (p === 'custom_api' && cfg.custom_api.deleteUrlTemplate) {
      const c = cfg.custom_api;
      const url = c.deleteUrlTemplate.replaceAll('{key}', encodeURIComponent(cloud.key));
      const headers = parseExtraHeaders(c.extraHeadersJson);
      if (c.apiKey && c.authHeader) headers[c.authHeader] = `${c.authPrefix || ''}${c.apiKey}`;
      await fetchWithTimeout(url, { method: 'DELETE', headers }, 12000);
    } else if (p === 'dropbox') {
      await fetchWithTimeout(
        'https://api.dropboxapi.com/2/files/delete_v2',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.dropbox.accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: cloud.key }),
        },
        12000,
      );
    } else if (p === 'gdrive') {
      await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cloud.key)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${cfg.gdrive.accessToken}` } },
        12000,
      );
    }
  } catch {
    // non-fatal best-effort cloud delete
  }
}
