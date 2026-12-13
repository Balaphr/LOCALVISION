import { apiUrl } from './basePath';
import type {
  AppSettings,
  AuditLogEntry,
  DemoMachine,
  DeviceRecord,
  OnlinePeer,
  PermissionProfile,
  RecordingItem,
  RecordingStorageConfig,
  RecordingStoragePatch,
  RemoteFileEntry,
  UnattendedConfig,
  UserProfile,
} from '../types';

const TOKEN_KEY = 'swiftdesk_auth_token';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export interface BootstrapResponse {
  authRequired?: boolean;
  user: UserProfile | null;
  devices: DeviceRecord[];
  demoMachines: DemoMachine[];
  recordings: RecordingItem[];
  recordingStorage?: RecordingStorageConfig;
  settings: AppSettings;
  permissionProfiles: PermissionProfile[];
  auditLogs: AuditLogEntry[];
  unattendedConfig: UnattendedConfig | null;
  onlinePeers: OnlinePeer[];
  relayWsUrl: string;
  basePath: string;
}

async function req<T>(endpoint: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(init?.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(apiUrl(endpoint), { ...init, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  bootstrap(deskId: string): Promise<BootstrapResponse> {
    return req(`/api/bootstrap?deskId=${encodeURIComponent(deskId)}`);
  },

  // Auth / User Accounts
  async login(email: string, password: string): Promise<{ token: string; user: UserProfile }> {
    const data = await req<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(data.token);
    return data;
  },

  async register(
    name: string,
    email: string,
    password: string
  ): Promise<{ token: string; user: UserProfile }> {
    const data = await req<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    setAuthToken(data.token);
    return data;
  },

  async logout(): Promise<void> {
    try {
      await req('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
  },

  changePassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean }> {
    return req('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  listUsers(): Promise<UserProfile[]> {
    return req('/api/auth/users');
  },

  deleteUser(id: string): Promise<{ deleted: boolean }> {
    return req(`/api/auth/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // Lookup
  lookup(target: string): Promise<{
    found: boolean;
    kind?: 'demo' | 'peer' | 'agent' | 'saved_offline';
    online: boolean;
    id?: string;
    alias?: string;
    name?: string;
    os?: string;
    osLabel?: string;
    monitors?: number;
    unattendedEnabled?: boolean;
    requiresPassword?: boolean;
    passwordHint?: string;
    autoPrivacy?: boolean;
    machine?: DemoMachine;
  }> {
    return req(`/api/lookup/${encodeURIComponent(target)}`);
  },

  // Devices
  addDevice(payload: Partial<DeviceRecord>): Promise<DeviceRecord> {
    return req('/api/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  updateDevice(id: string, payload: Partial<DeviceRecord>): Promise<DeviceRecord> {
    return req(`/api/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  deleteDevice(id: string): Promise<{ deleted: boolean }> {
    return req(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  touchDevice(
    id: string,
    payload: { name?: string; alias?: string; os?: string; osLabel?: string; durationSec?: number }
  ): Promise<DeviceRecord> {
    return req(`/api/devices/${encodeURIComponent(id)}/touch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  // Unattended
  saveUnattended(
    deskId: string,
    payload: {
      enabled?: boolean;
      password?: string;
      clearPassword?: boolean;
      profileId?: string;
      trustedIds?: string[];
      autoPrivacy?: boolean;
      autoRecord?: boolean;
      lockOnDisconnect?: boolean;
      allowWakeOnLan?: boolean;
      alias?: string;
    }
  ): Promise<UnattendedConfig> {
    return req(`/api/unattended/${encodeURIComponent(deskId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  verifyUnattended(
    targetId: string,
    password: string,
    callerId: string
  ): Promise<{ authorized: boolean; method?: string; config?: UnattendedConfig }> {
    return req('/api/unattended/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId, password, callerId }),
    });
  },

  // Recordings
  listRecordings(): Promise<RecordingItem[]> {
    return req('/api/recordings');
  },

  async uploadRecording(
    blob: Blob,
    meta: {
      title: string;
      remoteId: string;
      remoteName: string;
      localId: string;
      durationSec: number;
      resolution: string;
      privacyUsed: boolean;
    }
  ): Promise<RecordingItem> {
    const fd = new FormData();
    fd.append('video', blob, `recording_${meta.remoteId}.webm`);
    fd.append('title', meta.title);
    fd.append('remoteId', meta.remoteId);
    fd.append('remoteName', meta.remoteName);
    fd.append('localId', meta.localId);
    fd.append('durationSec', String(meta.durationSec));
    fd.append('resolution', meta.resolution);
    fd.append('mimeType', blob.type || 'video/webm');
    fd.append('privacyUsed', String(meta.privacyUsed));
    return req('/api/recordings', { method: 'POST', body: fd });
  },

  deleteRecording(id: string): Promise<{ deleted: boolean }> {
    return req(`/api/recordings/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  syncRecording(id: string): Promise<RecordingItem> {
    return req(`/api/recordings/${encodeURIComponent(id)}/sync`, { method: 'POST' });
  },

  // Cloud Recording Storage (API Key — AES-256-GCM encrypted server-side)
  getStorageConfig(): Promise<RecordingStorageConfig> {
    return req('/api/storage/config');
  },

  saveStorageConfig(patch: RecordingStoragePatch): Promise<RecordingStorageConfig> {
    return req('/api/storage/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  },

  testStorageConnection(patch?: RecordingStoragePatch): Promise<{
    ok: boolean;
    status?: number;
    latencyMs?: number;
    message: string;
    config?: RecordingStorageConfig;
  }> {
    return req('/api/storage/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch || {}),
    });
  },

  syncAllRecordings(): Promise<{
    attempted: number;
    synced: number;
    failed: number;
    recordings: RecordingItem[];
  }> {
    return req('/api/storage/sync-all', { method: 'POST' });
  },

  // Remote Files (unrestricted all file types + subfolder support)
  listRemoteFiles(
    deskId: string,
    subpath = ''
  ): Promise<{ deskId: string; subpath?: string; path: string; files: RemoteFileEntry[] }> {
    const qs = subpath ? `?path=${encodeURIComponent(subpath)}` : '';
    return req(`/api/remote-fs/${encodeURIComponent(deskId)}${qs}`);
  },

  uploadRemoteFile(deskId: string, file: File, relativePath?: string): Promise<RemoteFileEntry> {
    const fd = new FormData();
    if (relativePath) fd.append('relativePath', relativePath);
    fd.append('file', file, file.name);
    return req(`/api/remote-fs/${encodeURIComponent(deskId)}/upload`, {
      method: 'POST',
      body: fd,
    });
  },

  mkdirRemote(deskId: string, relPath: string): Promise<RemoteFileEntry> {
    return req(`/api/remote-fs/${encodeURIComponent(deskId)}/mkdir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: relPath, name: relPath }),
    });
  },

  readRemoteFile(deskId: string, relPath: string): Promise<{ name: string; path?: string; content: string }> {
    return req(`/api/remote-fs/${encodeURIComponent(deskId)}/content?path=${encodeURIComponent(relPath)}`);
  },

  writeRemoteFile(deskId: string, relPath: string, content: string): Promise<RemoteFileEntry> {
    return req(`/api/remote-fs/${encodeURIComponent(deskId)}/content?path=${encodeURIComponent(relPath)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, path: relPath }),
    });
  },

  deleteRemoteFile(deskId: string, relPath: string): Promise<{ deleted: boolean }> {
    return req(`/api/remote-fs/${encodeURIComponent(deskId)}/item?path=${encodeURIComponent(relPath)}`, {
      method: 'DELETE',
    });
  },

  // Settings & Audit
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return req('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  },

  listAudit(): Promise<AuditLogEntry[]> {
    return req('/api/audit');
  },

  addAudit(entry: Partial<AuditLogEntry>): Promise<AuditLogEntry> {
    return req('/api/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
  },

  clearAudit(): Promise<{ cleared: boolean }> {
    return req('/api/audit', { method: 'DELETE' });
  },
};
