import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DATA_DIR } from './store.js';

const VAULT_KEY_PATH = path.join(DATA_DIR, '.vault.key');

let cachedVaultKey = null;

function getVaultKey() {
  if (cachedVaultKey) return cachedVaultKey;
  if (process.env.SWIFTDESK_VAULT_KEY) {
    cachedVaultKey = crypto
      .createHash('sha256')
      .update(process.env.SWIFTDESK_VAULT_KEY)
      .digest();
    return cachedVaultKey;
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(VAULT_KEY_PATH)) {
    const raw = fs.readFileSync(VAULT_KEY_PATH, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      cachedVaultKey = Buffer.from(raw, 'hex');
      return cachedVaultKey;
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(VAULT_KEY_PATH, key.toString('hex'), { mode: 0o600 });
  try {
    fs.chmodSync(VAULT_KEY_PATH, 0o600);
  } catch {
    // ignore on platforms without POSIX chmod
  }
  cachedVaultKey = key;
  return cachedVaultKey;
}

export function encryptSecret(plain) {
  const str = String(plain || '').trim();
  if (!str) return '';
  if (str.startsWith('enc:v1:')) return str;
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(stored) {
  if (!stored || typeof stored !== 'string') return '';
  if (!stored.startsWith('enc:v1:')) return stored;
  try {
    const parts = stored.split(':');
    if (parts.length !== 5) return '';
    const [, , ivHex, tagHex, dataHex] = parts;
    const key = getVaultKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plain) {
  const s = String(plain || '').trim();
  if (!s) return '';
  if (s.length <= 6) return '••••••';
  if (s.length <= 12) return `${s.slice(0, 2)}••••${s.slice(-2)}`;
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export const DEFAULT_RECORDING_STORAGE = {
  provider: 'local', // 'local' | 's3' | 'supabase' | 'custom_api' | 'dropbox' | 'gdrive'
  enabled: false,
  mode: 'hybrid', // 'hybrid' | 'cloud_only' | 'local'
  label: 'Local VPS Vault',
  endpoint: '',
  testUrl: '',
  region: 'auto',
  bucket: 'swiftdesk-recordings',
  prefix: 'recordings',
  folderId: '',
  authHeader: 'Authorization',
  authScheme: 'Bearer', // 'Bearer' | 'Raw' | 'ApiKey'
  publicBaseUrl: '',
  forcePathStyle: true,
  accessKeyIdEnc: '',
  apiKeyEnc: '', // Secret Access Key (S3) or API Key / Token (Supabase, Custom API, Dropbox, Google Drive)
  lastTestedAt: null,
  lastTestOk: null,
  lastTestMessage: '',
  lastTestLatencyMs: null,
  updatedAt: null,
};

export function sanitizeStorageConfig(raw) {
  const cfg = { ...DEFAULT_RECORDING_STORAGE, ...(raw || {}) };
  const apiKeyPlain = decryptSecret(cfg.apiKeyEnc);
  const accessKeyPlain = decryptSecret(cfg.accessKeyIdEnc);
  return {
    provider: cfg.provider || 'local',
    enabled: Boolean(cfg.enabled && cfg.provider !== 'local'),
    mode: cfg.mode || 'hybrid',
    label: cfg.label || '',
    endpoint: cfg.endpoint || '',
    testUrl: cfg.testUrl || '',
    region: cfg.region || 'auto',
    bucket: cfg.bucket || '',
    prefix: cfg.prefix || 'recordings',
    folderId: cfg.folderId || '',
    authHeader: cfg.authHeader || 'Authorization',
    authScheme: cfg.authScheme || 'Bearer',
    publicBaseUrl: cfg.publicBaseUrl || '',
    forcePathStyle: cfg.forcePathStyle !== false,
    hasApiKey: Boolean(apiKeyPlain),
    apiKeyPreview: maskSecret(apiKeyPlain),
    hasAccessKey: Boolean(accessKeyPlain),
    accessKeyPreview: maskSecret(accessKeyPlain),
    lastTestedAt: cfg.lastTestedAt || null,
    lastTestOk: cfg.lastTestOk ?? null,
    lastTestMessage: cfg.lastTestMessage || '',
    lastTestLatencyMs: cfg.lastTestLatencyMs ?? null,
    updatedAt: cfg.updatedAt || null,
  };
}

export function mergeStoragePatch(existing, patch) {
  const base = { ...DEFAULT_RECORDING_STORAGE, ...(existing || {}) };
  const next = { ...base };

  const copyKeys = [
    'provider',
    'enabled',
    'mode',
    'label',
    'endpoint',
    'testUrl',
    'region',
    'bucket',
    'prefix',
    'folderId',
    'authHeader',
    'authScheme',
    'publicBaseUrl',
    'forcePathStyle',
  ];
  for (const k of copyKeys) {
    if (patch[k] !== undefined) next[k] = patch[k];
  }

  if (patch.clearSecrets) {
    next.apiKeyEnc = '';
    next.accessKeyIdEnc = '';
  } else {
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      next.apiKeyEnc = encryptSecret(patch.apiKey.trim());
    }
    if (typeof patch.accessKeyId === 'string' && patch.accessKeyId.trim()) {
      next.accessKeyIdEnc = encryptSecret(patch.accessKeyId.trim());
    }
  }

  if (next.provider === 'local') {
    next.enabled = false;
  }
  next.updatedAt = Date.now();
  return next;
}

function validateHttpUrl(raw, fieldName = 'Endpoint URL') {
  const s = String(raw || '').trim();
  if (!s) throw new Error(`${fieldName} is required.`);
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    throw new Error(`${fieldName} must be a valid http:// or https:// URL.`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`${fieldName} must start with https:// or http://.`);
  }
  return parsed;
}

function buildAuthHeaderValue(scheme, apiKey) {
  if (!apiKey) return '';
  if (scheme === 'Raw') return apiKey;
  if (scheme === 'ApiKey') return `ApiKey ${apiKey}`;
  return `Bearer ${apiKey}`;
}

// ============================================================================
// Pure Node.js AWS Signature Version 4 (for S3, Cloudflare R2, B2, Wasabi, MinIO)
// ============================================================================
function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeS3Path(p) {
  return p
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}

function signS3Request({ method, urlObj, region, accessKeyId, secretAccessKey, extraHeaders = {}, payloadHash = 'UNSIGNED-PAYLOAD' }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';
  const cleanRegion = (region || 'auto').trim() || 'auto';

  const headers = {
    host: urlObj.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v !== undefined && v !== null && v !== '') {
      headers[k.toLowerCase()] = String(v).trim();
    }
  }

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const queryPairs = [];
  for (const [k, v] of urlObj.searchParams.entries()) {
    queryPairs.push([encodeURIComponent(k), encodeURIComponent(v)]);
  }
  queryPairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQuery = queryPairs.map(([k, v]) => `${k}=${v}`).join('&');

  const canonicalUri = encodeS3Path(urlObj.pathname || '/');
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${cleanRegion}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, cleanRegion);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const outHeaders = {};
  for (const k of sortedKeys) {
    if (k !== 'host') outHeaders[k] = headers[k];
  }
  outHeaders.Authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return outHeaders;
}

function buildS3ObjectUrl(cfg, key = '') {
  const endpointRaw = (cfg.endpoint || '').trim() || `https://s3.${cfg.region || 'us-east-1'}.amazonaws.com`;
  const base = validateHttpUrl(endpointRaw, 'S3 Endpoint URL');
  const bucket = String(cfg.bucket || '').trim();
  if (!bucket) throw new Error('Bucket name is required for S3-compatible storage.');

  const cleanKey = key.replace(/^\/+/, '');
  const u = new URL(base.toString());
  const basePath = u.pathname.replace(/\/+$/, '');
  if (cfg.forcePathStyle !== false) {
    u.pathname = cleanKey ? `${basePath}/${bucket}/${cleanKey}` : `${basePath}/${bucket}`;
  } else {
    u.hostname = `${bucket}.${u.hostname}`;
    u.pathname = cleanKey ? `${basePath}/${cleanKey}` : `${basePath}/`;
  }
  return u;
}

function makeObjectKey(cfg, rec) {
  const prefix = String(cfg.prefix || 'recordings').replace(/^\/+|\/+$/g, '');
  const safeName = path.basename(rec.filename || `${rec.id}.webm`);
  return prefix ? `${prefix}/${safeName}` : safeName;
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// Public API: Test, Upload, Stream-Proxy, Delete
// ============================================================================
export async function testStorageConnection(rawCfg) {
  const cfg = { ...DEFAULT_RECORDING_STORAGE, ...(rawCfg || {}) };
  const started = Date.now();
  const apiKey = decryptSecret(cfg.apiKeyEnc);
  const accessKeyId = decryptSecret(cfg.accessKeyIdEnc);

  try {
    if (cfg.provider === 'local') {
      return {
        ok: true,
        status: 200,
        latencyMs: Date.now() - started,
        message: 'Local VPS storage is ready (data/recordings/).',
      };
    }

    if (cfg.provider === 's3') {
      if (!accessKeyId || !apiKey) {
        throw new Error('Both Access Key ID and Secret Access Key (API Key) are required.');
      }
      const u = buildS3ObjectUrl(cfg, '');
      u.searchParams.set('list-type', '2');
      u.searchParams.set('max-keys', '1');
      const headers = signS3Request({
        method: 'GET',
        urlObj: u,
        region: cfg.region || 'auto',
        accessKeyId,
        secretAccessKey: apiKey,
        payloadHash: sha256Hex(''),
      });
      const res = await fetchWithTimeout(u.toString(), { method: 'GET', headers }, 15000);
      const latencyMs = Date.now() - started;
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to bucket "${cfg.bucket}" (${latencyMs} ms). Ready to store recordings!`,
        };
      }
      const text = (await res.text()).slice(0, 260);
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `S3 returned HTTP ${res.status}. Check endpoint, bucket, region & API keys. ${text.replace(/<[^>]+>/g, ' ').trim().slice(0, 140)}`,
      };
    }

    if (cfg.provider === 'supabase') {
      const base = validateHttpUrl(cfg.endpoint, 'Supabase Project URL');
      if (!cfg.bucket) throw new Error('Supabase bucket name is required.');
      if (!apiKey) throw new Error('Supabase API Key (Service Role / Storage token) is required.');
      const url = `${base.origin}/storage/v1/bucket/${encodeURIComponent(cfg.bucket.trim())}`;
      const res = await fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            apikey: apiKey,
          },
        },
        15000
      );
      const latencyMs = Date.now() - started;
      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Supabase bucket "${cfg.bucket}" (${latencyMs} ms).`,
        };
      }
      const errTxt = (await res.text()).slice(0, 160);
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Supabase HTTP ${res.status}: ${errTxt || 'Check bucket name & API key.'}`,
      };
    }

    if (cfg.provider === 'custom_api') {
      const targetUrl = validateHttpUrl(cfg.testUrl || cfg.endpoint, 'Storage API URL');
      if (!apiKey) throw new Error('API Key is required for Custom Storage API.');
      const headerName = (cfg.authHeader || 'Authorization').trim() || 'Authorization';
      const headers = {
        [headerName]: buildAuthHeaderValue(cfg.authScheme || 'Bearer', apiKey),
        'X-SwiftDesk-Check': '1',
      };
      let res = await fetchWithTimeout(targetUrl.toString(), { method: 'GET', headers }, 15000);
      if (res.status === 405) {
        res = await fetchWithTimeout(targetUrl.toString(), { method: 'HEAD', headers }, 15000);
      }
      const latencyMs = Date.now() - started;
      if (res.ok || res.status === 204) {
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected securely to custom storage API (HTTP ${res.status} · ${latencyMs} ms).`,
        };
      }
      const errTxt = (await res.text().catch(() => '')).slice(0, 140);
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Storage API returned HTTP ${res.status}${errTxt ? `: ${errTxt}` : ''}`,
      };
    }

    if (cfg.provider === 'dropbox') {
      if (!apiKey) throw new Error('Dropbox Access Token / API Key is required.');
      const res = await fetchWithTimeout(
        'https://api.dropboxapi.com/2/users/get_current_account',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
        },
        15000
      );
      const latencyMs = Date.now() - started;
      if (res.ok) {
        const info = await res.json().catch(() => ({}));
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Dropbox (${info.email || 'verified'} · ${latencyMs} ms).`,
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Dropbox rejected token (HTTP ${res.status}).`,
      };
    }

    if (cfg.provider === 'gdrive') {
      if (!apiKey) throw new Error('Google Drive OAuth Access Token is required.');
      const res = await fetchWithTimeout(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}` },
        },
        15000
      );
      const latencyMs = Date.now() - started;
      if (res.ok) {
        const info = await res.json().catch(() => ({}));
        return {
          ok: true,
          status: res.status,
          latencyMs,
          message: `Connected to Google Drive (${info.user?.emailAddress || 'verified'} · ${latencyMs} ms).`,
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        message: `Google Drive returned HTTP ${res.status}. Verify token scope (drive.file).`,
      };
    }

    throw new Error(`Unsupported storage provider: ${cfg.provider}`);
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      message: err?.name === 'AbortError' ? 'Connection timed out after 15s.' : err.message || 'Connection failed.',
    };
  }
}

export async function uploadRecordingToCloud(rawCfg, rec, localFilePath) {
  const cfg = { ...DEFAULT_RECORDING_STORAGE, ...(rawCfg || {}) };
  if (!cfg.enabled || cfg.provider === 'local') {
    return { uploaded: false, reason: 'disabled' };
  }
  if (!fs.existsSync(localFilePath)) {
    throw new Error('Local recording file not found for cloud upload.');
  }

  const stat = fs.statSync(localFilePath);
  const contentType = (rec.mimeType || 'video/webm').split(';')[0] || 'video/webm';
  const apiKey = decryptSecret(cfg.apiKeyEnc);
  const accessKeyId = decryptSecret(cfg.accessKeyIdEnc);
  const objectKey = makeObjectKey(cfg, rec);

  if (cfg.provider === 's3') {
    const u = buildS3ObjectUrl(cfg, objectKey);
    const headers = signS3Request({
      method: 'PUT',
      urlObj: u,
      region: cfg.region || 'auto',
      accessKeyId,
      secretAccessKey: apiKey,
      extraHeaders: {
        'content-type': contentType,
        'content-length': String(stat.size),
      },
      payloadHash: 'UNSIGNED-PAYLOAD',
    });
    const body = fs.readFileSync(localFilePath);
    const res = await fetchWithTimeout(
      u.toString(),
      { method: 'PUT', headers, body },
      180000
    );
    if (!res.ok) {
      const t = (await res.text().catch(() => '')).slice(0, 180);
      throw new Error(`S3 upload HTTP ${res.status}: ${t}`);
    }
    const pubBase = String(cfg.publicBaseUrl || '').replace(/\/+$/, '');
    return {
      uploaded: true,
      provider: 's3',
      cloudKey: objectKey,
      cloudUrl: pubBase ? `${pubBase}/${encodeS3Path(objectKey)}` : u.toString(),
    };
  }

  if (cfg.provider === 'supabase') {
    const base = validateHttpUrl(cfg.endpoint, 'Supabase Project URL');
    const url = `${base.origin}/storage/v1/object/${encodeURIComponent(cfg.bucket.trim())}/${encodeS3Path(objectKey)}`;
    const body = fs.readFileSync(localFilePath);
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          apikey: apiKey,
          'Content-Type': contentType,
          'x-upsert': 'true',
        },
        body,
      },
      180000
    );
    if (!res.ok) {
      const t = (await res.text().catch(() => '')).slice(0, 180);
      throw new Error(`Supabase upload HTTP ${res.status}: ${t}`);
    }
    const pubBase = String(cfg.publicBaseUrl || '').replace(/\/+$/, '');
    return {
      uploaded: true,
      provider: 'supabase',
      cloudKey: objectKey,
      cloudUrl: pubBase ? `${pubBase}/${encodeS3Path(objectKey)}` : url,
    };
  }

  if (cfg.provider === 'custom_api') {
    const endpoint = validateHttpUrl(cfg.endpoint, 'Custom Upload Endpoint URL');
    const headerName = (cfg.authHeader || 'Authorization').trim() || 'Authorization';
    const headers = {
      [headerName]: buildAuthHeaderValue(cfg.authScheme || 'Bearer', apiKey),
    };
    const buf = fs.readFileSync(localFilePath);
    const form = new FormData();
    form.append('file', new Blob([buf], { type: contentType }), rec.filename);
    form.append('id', rec.id);
    form.append('key', objectKey);
    form.append('title', rec.title || rec.filename);
    form.append('remoteId', rec.remoteId || '');
    form.append('remoteName', rec.remoteName || '');
    form.append('durationSec', String(rec.durationSec || 1));
    form.append('sizeBytes', String(stat.size));
    form.append('privacyUsed', String(Boolean(rec.privacyUsed)));

    const res = await fetchWithTimeout(
      endpoint.toString(),
      { method: 'POST', headers, body: form },
      180000
    );
    if (!res.ok) {
      const t = (await res.text().catch(() => '')).slice(0, 180);
      throw new Error(`Custom API upload HTTP ${res.status}: ${t}`);
    }
    let data = {};
    try {
      data = await res.json();
    } catch {
      // non-JSON 200 OK response is valid
    }
    const cloudUrl = data.url || data.downloadUrl || data.fileUrl || '';
    const cloudKey = data.key || data.id || objectKey;
    return {
      uploaded: true,
      provider: 'custom_api',
      cloudKey,
      cloudUrl,
    };
  }

  if (cfg.provider === 'dropbox') {
    const dbxPath = `/${objectKey.replace(/^\/+/, '')}`;
    const body = fs.readFileSync(localFilePath);
    const res = await fetchWithTimeout(
      'https://content.dropboxapi.com/2/files/upload',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': JSON.stringify({ path: dbxPath, mode: 'overwrite', mute: true }),
        },
        body,
      },
      180000
    );
    if (!res.ok) {
      const t = (await res.text().catch(() => '')).slice(0, 180);
      throw new Error(`Dropbox upload HTTP ${res.status}: ${t}`);
    }
    const info = await res.json().catch(() => ({}));
    return {
      uploaded: true,
      provider: 'dropbox',
      cloudKey: info.path_display || dbxPath,
      cloudUrl: '',
    };
  }

  if (cfg.provider === 'gdrive') {
    const meta = {
      name: rec.filename,
      mimeType: contentType,
      ...(cfg.folderId ? { parents: [cfg.folderId.trim()] } : {}),
    };
    const boundary = `swiftdesk_${crypto.randomBytes(8).toString('hex')}`;
    const fileBuf = fs.readFileSync(localFilePath);
    const head = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
      'utf8'
    );
    const tail = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([head, fileBuf, tail]);
    const res = await fetchWithTimeout(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
      180000
    );
    if (!res.ok) {
      const t = (await res.text().catch(() => '')).slice(0, 180);
      throw new Error(`Google Drive upload HTTP ${res.status}: ${t}`);
    }
    const info = await res.json().catch(() => ({}));
    return {
      uploaded: true,
      provider: 'gdrive',
      cloudKey: info.id || objectKey,
      cloudUrl: info.webViewLink || '',
    };
  }

  throw new Error(`Unsupported provider: ${cfg.provider}`);
}

export async function fetchCloudRecordingResponse(rawCfg, rec, rangeHeader) {
  const cfg = { ...DEFAULT_RECORDING_STORAGE, ...(rawCfg || {}) };
  const apiKey = decryptSecret(cfg.apiKeyEnc);
  const accessKeyId = decryptSecret(cfg.accessKeyIdEnc);
  const provider = rec.storageProvider || cfg.provider;
  const key = rec.cloudKey || makeObjectKey(cfg, rec);

  if (provider === 's3') {
    const u = buildS3ObjectUrl(cfg, key);
    const extra = rangeHeader ? { range: rangeHeader } : {};
    const headers = signS3Request({
      method: 'GET',
      urlObj: u,
      region: cfg.region || 'auto',
      accessKeyId,
      secretAccessKey: apiKey,
      extraHeaders: extra,
      payloadHash: sha256Hex(''),
    });
    return fetchWithTimeout(u.toString(), { method: 'GET', headers }, 60000);
  }

  if (provider === 'supabase') {
    const base = validateHttpUrl(cfg.endpoint, 'Supabase Project URL');
    const url = `${base.origin}/storage/v1/object/${encodeURIComponent(cfg.bucket.trim())}/${encodeS3Path(key)}`;
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      apikey: apiKey,
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    };
    return fetchWithTimeout(url, { method: 'GET', headers }, 60000);
  }

  if (provider === 'custom_api' && rec.cloudUrl) {
    const u = validateHttpUrl(rec.cloudUrl, 'Cloud Recording URL');
    const headerName = (cfg.authHeader || 'Authorization').trim() || 'Authorization';
    const headers = {
      ...(apiKey ? { [headerName]: buildAuthHeaderValue(cfg.authScheme || 'Bearer', apiKey) } : {}),
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    };
    return fetchWithTimeout(u.toString(), { method: 'GET', headers }, 60000);
  }

  if (provider === 'dropbox') {
    return fetchWithTimeout(
      'https://content.dropboxapi.com/2/files/download',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Dropbox-API-Arg': JSON.stringify({ path: key.startsWith('/') ? key : `/${key}` }),
          ...(rangeHeader ? { Range: rangeHeader } : {}),
        },
      },
      60000
    );
  }

  if (provider === 'gdrive' && rec.cloudKey) {
    return fetchWithTimeout(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rec.cloudKey)}?alt=media`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(rangeHeader ? { Range: rangeHeader } : {}),
        },
      },
      60000
    );
  }

  return null;
}

export async function deleteCloudRecording(rawCfg, rec) {
  const cfg = { ...DEFAULT_RECORDING_STORAGE, ...(rawCfg || {}) };
  const provider = rec.storageProvider || cfg.provider;
  if (!rec.cloudKey || provider === 'local') return;
  const apiKey = decryptSecret(cfg.apiKeyEnc);
  const accessKeyId = decryptSecret(cfg.accessKeyIdEnc);

  try {
    if (provider === 's3') {
      const u = buildS3ObjectUrl(cfg, rec.cloudKey);
      const headers = signS3Request({
        method: 'DELETE',
        urlObj: u,
        region: cfg.region || 'auto',
        accessKeyId,
        secretAccessKey: apiKey,
        payloadHash: sha256Hex(''),
      });
      await fetchWithTimeout(u.toString(), { method: 'DELETE', headers }, 15000);
    } else if (provider === 'supabase') {
      const base = validateHttpUrl(cfg.endpoint, 'Supabase Project URL');
      const url = `${base.origin}/storage/v1/object/${encodeURIComponent(cfg.bucket.trim())}/${encodeS3Path(rec.cloudKey)}`;
      await fetchWithTimeout(
        url,
        { method: 'DELETE', headers: { Authorization: `Bearer ${apiKey}`, apikey: apiKey } },
        15000
      );
    } else if (provider === 'custom_api' && rec.cloudUrl) {
      const headerName = (cfg.authHeader || 'Authorization').trim() || 'Authorization';
      await fetchWithTimeout(
        rec.cloudUrl,
        {
          method: 'DELETE',
          headers: apiKey ? { [headerName]: buildAuthHeaderValue(cfg.authScheme || 'Bearer', apiKey) } : {},
        },
        15000
      );
    } else if (provider === 'dropbox') {
      await fetchWithTimeout(
        'https://api.dropboxapi.com/2/files/delete_v2',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: rec.cloudKey }),
        },
        15000
      );
    } else if (provider === 'gdrive') {
      await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rec.cloudKey)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${apiKey}` } },
        15000
      );
    }
  } catch {
    // non-fatal cloud delete warning
  }
}
