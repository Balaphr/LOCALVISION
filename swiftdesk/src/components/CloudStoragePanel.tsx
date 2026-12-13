import React, { useState, useEffect } from 'react';
import {
  Cloud,
  HardDrive,
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  XCircle,
  Loader2,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
  Database,
  Globe,
  PlugZap,
} from 'lucide-react';
import type {
  RecordingStorageConfig,
  RecordingStoragePatch,
  StorageProviderId,
  StorageSyncMode,
} from '../types';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/format';

interface CloudStoragePanelProps {
  config: RecordingStorageConfig | null;
  onConfigChanged: (next: RecordingStorageConfig) => void;
  onRecordingsReloaded?: () => Promise<void>;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const PROVIDERS: {
  id: StorageProviderId;
  name: string;
  badge: string;
  desc: string;
}[] = [
  {
    id: 'local',
    name: 'Local VPS Disk',
    badge: 'Default',
    desc: 'Saved inside data/recordings/ on your own server.',
  },
  {
    id: 's3',
    name: 'S3 / R2 / B2 / MinIO',
    badge: 'Recommended',
    desc: 'Cloudflare R2, AWS S3, Backblaze B2, Wasabi, or MinIO (SigV4).',
  },
  {
    id: 'supabase',
    name: 'Supabase Storage',
    badge: '1-Key Fast',
    desc: 'Paste your Project URL, Bucket & Service Role API Key.',
  },
  {
    id: 'custom_api',
    name: 'Custom Storage API',
    badge: 'Any API Key',
    desc: 'Connect any REST upload endpoint with Bearer / x-api-key header.',
  },
  {
    id: 'dropbox',
    name: 'Dropbox API',
    badge: 'Token',
    desc: 'Auto-upload recordings straight to your Dropbox app folder.',
  },
  {
    id: 'gdrive',
    name: 'Google Drive API',
    badge: 'OAuth Token',
    desc: 'Store .webm session videos in a Drive folder via access token.',
  },
];

const S3_PRESETS = [
  {
    label: 'Cloudflare R2',
    endpoint: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com',
    region: 'auto',
    forcePathStyle: true,
  },
  {
    label: 'AWS S3 (Mumbai)',
    endpoint: 'https://s3.ap-south-1.amazonaws.com',
    region: 'ap-south-1',
    forcePathStyle: false,
  },
  {
    label: 'Backblaze B2',
    endpoint: 'https://s3.us-west-004.backblazeb2.com',
    region: 'us-west-004',
    forcePathStyle: true,
  },
  {
    label: 'Wasabi',
    endpoint: 'https://s3.ap-southeast-1.wasabisys.com',
    region: 'ap-southeast-1',
    forcePathStyle: true,
  },
  {
    label: 'Self-Hosted MinIO',
    endpoint: 'http://127.0.0.1:9000',
    region: 'us-east-1',
    forcePathStyle: true,
  },
];

export const CloudStoragePanel: React.FC<CloudStoragePanelProps> = ({
  config,
  onConfigChanged,
  onRecordingsReloaded,
  onNotify,
}) => {
  const [provider, setProvider] = useState<StorageProviderId>(config?.provider || 'local');
  const [enabled, setEnabled] = useState<boolean>(Boolean(config?.enabled));
  const [mode, setMode] = useState<StorageSyncMode>(config?.mode || 'hybrid');
  const [endpoint, setEndpoint] = useState(config?.endpoint || '');
  const [testUrl, setTestUrl] = useState(config?.testUrl || '');
  const [region, setRegion] = useState(config?.region || 'auto');
  const [bucket, setBucket] = useState(config?.bucket || 'swiftdesk-recordings');
  const [prefix, setPrefix] = useState(config?.prefix || 'recordings');
  const [folderId, setFolderId] = useState(config?.folderId || '');
  const [authHeader, setAuthHeader] = useState(config?.authHeader || 'Authorization');
  const [authScheme, setAuthScheme] = useState<'Bearer' | 'Raw' | 'ApiKey'>(
    config?.authScheme || 'Bearer'
  );
  const [publicBaseUrl, setPublicBaseUrl] = useState(config?.publicBaseUrl || '');
  const [forcePathStyle, setForcePathStyle] = useState(config?.forcePathStyle !== false);

  // Only populated when user pastes a NEW key; existing keys stay encrypted server-side!
  const [accessKeyId, setAccessKeyId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
  } | null>(
    config?.lastTestedAt
      ? {
          ok: Boolean(config.lastTestOk),
          message: config.lastTestMessage || '',
          latencyMs: config.lastTestLatencyMs ?? undefined,
        }
      : null
  );

  useEffect(() => {
    if (!config) return;
    setProvider(config.provider || 'local');
    setEnabled(Boolean(config.enabled));
    setMode(config.mode || 'hybrid');
    setEndpoint(config.endpoint || '');
    setTestUrl(config.testUrl || '');
    setRegion(config.region || 'auto');
    setBucket(config.bucket || 'swiftdesk-recordings');
    setPrefix(config.prefix || 'recordings');
    setFolderId(config.folderId || '');
    setAuthHeader(config.authHeader || 'Authorization');
    setAuthScheme(config.authScheme || 'Bearer');
    setPublicBaseUrl(config.publicBaseUrl || '');
    setForcePathStyle(config.forcePathStyle !== false);
    if (config.lastTestedAt) {
      setTestResult({
        ok: Boolean(config.lastTestOk),
        message: config.lastTestMessage,
        latencyMs: config.lastTestLatencyMs ?? undefined,
      });
    }
  }, [config]);

  const buildPatch = (): RecordingStoragePatch => ({
    provider,
    enabled: provider === 'local' ? false : enabled,
    mode: provider === 'local' ? 'local' : mode,
    endpoint: endpoint.trim(),
    testUrl: testUrl.trim(),
    region: region.trim() || 'auto',
    bucket: bucket.trim(),
    prefix: prefix.trim() || 'recordings',
    folderId: folderId.trim(),
    authHeader: authHeader.trim() || 'Authorization',
    authScheme,
    publicBaseUrl: publicBaseUrl.trim(),
    forcePathStyle,
    ...(accessKeyId.trim() ? { accessKeyId: accessKeyId.trim() } : {}),
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
  });

  const handleSave = async (e?: React.FormEvent, forceEnable?: boolean) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const patch = buildPatch();
      if (forceEnable !== undefined && provider !== 'local') {
        patch.enabled = forceEnable;
      }
      const saved = await api.saveStorageConfig(patch);
      onConfigChanged(saved);
      setApiKey('');
      setAccessKeyId('');
      onNotify(
        'Recording storage saved',
        saved.enabled
          ? `${saved.provider.toUpperCase()} connected · API key encrypted with AES-256-GCM.`
          : 'Using Local VPS Disk vault.',
        'success'
      );
    } catch (err: any) {
      onNotify('Failed to save storage config', err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testStorageConnection(buildPatch());
      setTestResult({ ok: res.ok, message: res.message, latencyMs: res.latencyMs });
      if (res.config) onConfigChanged(res.config);
      onNotify(
        res.ok ? 'Storage connected!' : 'Connection check failed',
        res.message,
        res.ok ? 'success' : 'warning'
      );
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message });
      onNotify('Connection error', err.message, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleClearSecrets = async () => {
    setSaving(true);
    try {
      const saved = await api.saveStorageConfig({ clearSecrets: true, enabled: false });
      onConfigChanged(saved);
      setApiKey('');
      setAccessKeyId('');
      setTestResult(null);
      onNotify('API keys wiped', 'Encrypted storage credentials removed from server vault.', 'info');
    } catch (err: any) {
      onNotify('Error clearing keys', err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await api.syncAllRecordings();
      if (onRecordingsReloaded) await onRecordingsReloaded();
      onNotify(
        'Cloud sync complete',
        res.attempted === 0
          ? 'All recordings are already synced to cloud!'
          : `Synced ${res.synced}/${res.attempted} clip(s)${res.failed ? ` · ${res.failed} failed` : ''}.`,
        res.failed > 0 ? 'warning' : 'success'
      );
    } catch (err: any) {
      onNotify('Sync failed', err.message, 'error');
    } finally {
      setSyncingAll(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4 text-xs">
      {/* Security Guarantee Banner */}
      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2 flex-wrap">
              <span>AES-256-GCM Encrypted API Key Vault</span>
              {config?.enabled && config.provider !== 'local' && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] uppercase">
                  {config.provider} Active
                </span>
              )}
            </div>
            <p className="text-[11px] text-emerald-800/85 dark:text-emerald-300/85 mt-0.5 leading-relaxed">
              Just paste your storage API key and click <strong>Test &amp; Save</strong>. Keys are encrypted server-side (<code className="font-mono">data/.vault.key</code>), never sent back to the browser, and new recordings upload <strong>in the background with zero session lag</strong>.
            </p>
          </div>
        </div>
        {config?.enabled && config.provider !== 'local' && (
          <button
            type="button"
            onClick={handleSyncAll}
            disabled={syncingAll}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>{syncingAll ? 'Syncing...' : 'Sync All Clips'}</span>
          </button>
        )}
      </div>

      {/* Provider Grid */}
      <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Cloud className="w-4 h-4 text-brand-500" />
              <span>Choose Recording Storage Provider</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Select where session <code className="font-mono">.webm</code> recordings are stored automatically.
            </p>
          </div>
          {provider !== 'local' && (
            <label className="inline-flex items-center gap-2 cursor-pointer px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-100">
              <span>Auto-Connect Cloud</span>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="accent-brand-500 w-4 h-4"
              />
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {PROVIDERS.map((p) => {
            const active = provider === p.id;
            const Icon =
              p.id === 'local' ? HardDrive : p.id === 'supabase' ? Database : p.id === 'custom_api' ? Globe : Cloud;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setProvider(p.id);
                  if (p.id !== 'local') setEnabled(true);
                  setTestResult(null);
                }}
                className={`text-left p-3.5 rounded-xl border transition-all ${
                  active
                    ? 'border-brand-500 bg-brand-50/60 dark:bg-brand-500/10 ring-1 ring-brand-500/30'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    <Icon className={`w-4 h-4 ${active ? 'text-brand-500' : 'text-slate-400'}`} />
                    <span>{p.name}</span>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase ${
                      active
                        ? 'bg-brand-500 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {p.badge}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                  {p.desc}
                </p>
              </button>
            );
          })}
        </div>

        {/* Provider-Specific Credentials Form */}
        {provider === 'local' ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
            Recordings are stored locally on your server under{' '}
            <code className="font-mono font-bold">/opt/swiftdesk/data/recordings/</code> with instant HTTP 206 Range seeking. Pick any cloud provider above whenever you want to attach external storage via API key.
          </div>
        ) : (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
            {/* Quick S3 Presets */}
            {provider === 's3' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Quick preset:</span>
                {S3_PRESETS.map((pr) => (
                  <button
                    key={pr.label}
                    type="button"
                    onClick={() => {
                      setEndpoint(pr.endpoint);
                      setRegion(pr.region);
                      setForcePathStyle(pr.forcePathStyle);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-brand-50 dark:hover:bg-brand-500/15 hover:text-brand-600 dark:hover:text-brand-300 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    {pr.label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Endpoint URL */}
              {(provider === 's3' || provider === 'supabase' || provider === 'custom_api') && (
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {provider === 's3'
                      ? 'S3 / R2 Endpoint URL'
                      : provider === 'supabase'
                      ? 'Supabase Project URL'
                      : 'Upload Endpoint URL (POST multipart/form-data)'}
                  </label>
                  <input
                    value={endpoint}
                    onChange={(e) => setEndpoint(e.target.value)}
                    placeholder={
                      provider === 's3'
                        ? 'https://<account-id>.r2.cloudflarestorage.com'
                        : provider === 'supabase'
                        ? 'https://your-project-ref.supabase.co'
                        : 'https://storage.balasoftware.in/api/recordings/upload'
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {/* Bucket & Region */}
              {(provider === 's3' || provider === 'supabase') && (
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Bucket Name
                  </label>
                  <input
                    value={bucket}
                    onChange={(e) => setBucket(e.target.value)}
                    placeholder="swiftdesk-recordings"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {provider === 's3' && (
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Region
                  </label>
                  <input
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="auto / ap-south-1"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {/* S3 Access Key ID */}
              {provider === 's3' && (
                <div>
                  <label className="flex items-center justify-between font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    <span>Access Key ID</span>
                    {config?.hasAccessKey && (
                      <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                        Saved: {config.accessKeyPreview}
                      </span>
                    )}
                  </label>
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={accessKeyId}
                    onChange={(e) => setAccessKeyId(e.target.value)}
                    placeholder={
                      config?.hasAccessKey
                        ? 'Leave blank to keep saved key'
                        : 'Paste Access Key ID'
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {/* Primary Secret / API Key */}
              <div className={provider === 's3' ? '' : 'sm:col-span-2'}>
                <label className="flex items-center justify-between font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  <span className="inline-flex items-center gap-1">
                    <KeyRound className="w-3.5 h-3.5 text-brand-500" />
                    {provider === 's3'
                      ? 'Secret Access Key (API Key)'
                      : provider === 'supabase'
                      ? 'Supabase Service Role / API Key'
                      : provider === 'dropbox'
                      ? 'Dropbox Access Token'
                      : provider === 'gdrive'
                      ? 'Google Drive OAuth Access Token'
                      : 'Storage API Key / Secret Token'}
                  </span>
                  {config?.hasApiKey && (
                    <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      Encrypted: {config.apiKeyPreview}
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      config?.hasApiKey
                        ? 'Leave blank to keep encrypted key (or paste new key)'
                        : 'Paste your API key here...'
                    }
                    className="w-full pl-3 pr-9 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    title={showKey ? 'Hide key' : 'Show key'}
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Custom API Auth Header & Health URL */}
              {provider === 'custom_api' && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Auth Header Name
                    </label>
                    <input
                      value={authHeader}
                      onChange={(e) => setAuthHeader(e.target.value)}
                      placeholder="Authorization or x-api-key"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Header Format
                    </label>
                    <select
                      value={authScheme}
                      onChange={(e) => setAuthScheme(e.target.value as 'Bearer' | 'Raw' | 'ApiKey')}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                    >
                      <option value="Bearer">Bearer &lt;api_key&gt;</option>
                      <option value="Raw">Raw &lt;api_key&gt; (for x-api-key)</option>
                      <option value="ApiKey">ApiKey &lt;api_key&gt;</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Optional Health / Test URL (defaults to Upload URL)
                    </label>
                    <input
                      value={testUrl}
                      onChange={(e) => setTestUrl(e.target.value)}
                      placeholder="https://storage.balasoftware.in/api/health"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                </>
              )}

              {/* Folder Prefix or Drive Folder ID */}
              {provider === 'gdrive' ? (
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Google Drive Folder ID (optional)
                  </label>
                  <input
                    value={folderId}
                    onChange={(e) => setFolderId(e.target.value)}
                    placeholder="e.g. 1A2b3C4d5E..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              ) : (
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Folder Prefix / Path
                  </label>
                  <input
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="recordings"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {/* Sync Mode */}
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Storage Mode
                </label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as StorageSyncMode)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="hybrid">Hybrid — Fast local cache + auto cloud backup</option>
                  <option value="cloud_only">Cloud Only — Delete local file after verified upload</option>
                  <option value="local">Manual — Keep key saved, sync manually</option>
                </select>
              </div>
            </div>

            {provider === 's3' && (
              <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forcePathStyle}
                  onChange={(e) => setForcePathStyle(e.target.checked)}
                  className="accent-brand-500 w-3.5 h-3.5"
                />
                <span>Use path-style S3 URLs (recommended for Cloudflare R2, MinIO &amp; Backblaze B2)</span>
              </label>
            )}
          </div>
        )}

        {/* Test Result Callout */}
        {testResult && (
          <div
            className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
              testResult.ok
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-bold">
                {testResult.ok ? 'Connection Verified' : 'Connection Failed'}
                {testResult.latencyMs !== undefined ? ` · ${testResult.latencyMs} ms` : ''}
              </div>
              <div className="text-[11px] opacity-90 break-words">{testResult.message}</div>
              {config?.lastTestedAt && (
                <div className="text-[10px] opacity-65 mt-0.5 font-mono">
                  Last checked {formatRelativeTime(config.lastTestedAt)}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Actions Footer */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            {(config?.hasApiKey || config?.hasAccessKey) && (
              <button
                type="button"
                onClick={handleClearSecrets}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Saved Keys</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {provider !== 'local' && (
              <button
                type="button"
                onClick={handleTest}
                disabled={testing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-bold"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <PlugZap className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>{testing ? 'Testing...' : 'Test Connection'}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-bold shadow-sm"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{provider === 'local' ? 'Use Local Disk' : 'Save & Encrypt API Key'}</span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};
