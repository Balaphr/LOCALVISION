import React, { useState, useEffect, useRef } from 'react';
import {
  SlidersHorizontal,
  Shield,
  Globe,
  ClipboardList,
  Trash2,
  RefreshCw,
  Palette,
  Users,
  Upload,
  RotateCcw,
  Copy,
  Check,
  Download,
  Lock,
  UserPlus,
  Cloud,
} from 'lucide-react';
import type {
  AppSettings,
  AuditLogEntry,
  LangCode,
  QualityMode,
  RecordingStorageConfig,
  UserProfile,
  ViewMode,
} from '../types';
import { formatRelativeTime } from '../lib/format';
import { BRAND_PRESETS, applyBrandColor } from '../lib/theme';
import { BrandLogo } from './BrandLogo';
import { CloudStoragePanel } from './CloudStoragePanel';
import { api } from '../lib/api';
import { apiUrl } from '../lib/basePath';
import { t } from '../lib/i18n';

export type SettingsTabId =
  | 'display'
  | 'storage'
  | 'branding'
  | 'accounts'
  | 'privacy'
  | 'network'
  | 'audit';

interface SettingsViewProps {
  settings: AppSettings;
  storageConfig: RecordingStorageConfig | null;
  initialTab?: SettingsTabId;
  auditLogs: AuditLogEntry[];
  user: UserProfile | null;
  lang: LangCode;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onStorageConfigChanged: (cfg: RecordingStorageConfig) => void;
  onRefreshRecordings: () => Promise<void>;
  onRefreshAudit: () => Promise<void>;
  onClearAudit: () => Promise<void>;
  onOpenAuth: () => void;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  storageConfig,
  initialTab,
  auditLogs,
  user,
  lang,
  onUpdateSettings,
  onStorageConfigChanged,
  onRefreshRecordings,
  onRefreshAudit,
  onClearAudit,
  onOpenAuth,
  onNotify,
}) => {
  const [tab, setTab] = useState<SettingsTabId>(initialTab || 'display');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  const [stunInput, setStunInput] = useState((settings.stunServers || []).join('\n'));
  const [curtainMsg, setCurtainMsg] = useState(settings.privacyCurtainMessage || '');

  // Branding local form state
  const [appName, setAppName] = useState(settings.branding?.appName || 'SwiftDesk');
  const [companyName, setCompanyName] = useState(settings.branding?.companyName || 'Bala Software');
  const [tagline, setTagline] = useState(settings.branding?.tagline || 'Ultra-Fast Remote Desktop');
  const [publicDomain, setPublicDomain] = useState(
    settings.branding?.publicDomain || 'https://balasoftware.in/swiftdesk'
  );
  const [accentColor, setAccentColor] = useState(settings.branding?.accentColor || '#ef443b');
  const [logoDataUrl, setLogoDataUrl] = useState(settings.branding?.logoDataUrl || '');
  const logoInputRef = useRef<HTMLInputElement>(null);

  // TURN local form state
  const [turnEnabled, setTurnEnabled] = useState(Boolean(settings.turnEnabled));
  const [turnUrl, setTurnUrl] = useState(settings.turnUrl || 'turn:balasoftware.in:3478');
  const [turnUsername, setTurnUsername] = useState(settings.turnUsername || 'swiftdesk');
  const [turnCredential, setTurnCredential] = useState(settings.turnCredential || '');
  const [copiedTurn, setCopiedTurn] = useState(false);

  // Users directory (admin only)
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  useEffect(() => {
    setAppName(settings.branding?.appName || 'SwiftDesk');
    setCompanyName(settings.branding?.companyName || 'Bala Software');
    setTagline(settings.branding?.tagline || 'Ultra-Fast Remote Desktop');
    setPublicDomain(settings.branding?.publicDomain || 'https://balasoftware.in/swiftdesk');
    setAccentColor(settings.branding?.accentColor || '#ef443b');
    setLogoDataUrl(settings.branding?.logoDataUrl || '');
  }, [settings.branding]);

  useEffect(() => {
    if (tab === 'accounts' && user?.role === 'admin') {
      setLoadingUsers(true);
      api
        .listUsers()
        .then(setUsers)
        .catch(() => setUsers([]))
        .finally(() => setLoadingUsers(false));
    }
  }, [tab, user]);

  const handleLogoUpload = (files: FileList | null) => {
    if (!files || !files[0]) return;
    const f = files[0];
    if (f.size > 500 * 1024) {
      onNotify('Logo too large', 'Please upload an image under 500 KB (PNG/SVG/JPG).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(f);
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    applyBrandColor(accentColor);
    await onUpdateSettings({
      branding: {
        appName: appName.trim() || 'SwiftDesk',
        companyName: companyName.trim() || 'Bala Software',
        tagline: tagline.trim() || 'Ultra-Fast Remote Desktop',
        publicDomain: publicDomain.trim() || 'https://balasoftware.in/swiftdesk',
        accentColor,
        logoDataUrl,
      },
    });
    onNotify('Branding saved', `${appName} theme & logo applied live.`, 'success');
  };

  const handleResetBranding = async () => {
    const def = {
      appName: 'SwiftDesk',
      companyName: 'Bala Software',
      tagline: 'Ultra-Fast Remote Desktop',
      publicDomain: 'https://balasoftware.in/swiftdesk',
      accentColor: '#ef443b',
      logoDataUrl: '',
    };
    setAppName(def.appName);
    setCompanyName(def.companyName);
    setTagline(def.tagline);
    setPublicDomain(def.publicDomain);
    setAccentColor(def.accentColor);
    setLogoDataUrl('');
    applyBrandColor(def.accentColor);
    await onUpdateSettings({ branding: def });
    onNotify('Branding reset', 'Restored default SwiftDesk coral theme.', 'info');
  };

  const coturnSnippet = `listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech
realm=balasoftware.in
server-name=balasoftware.in
user=${turnUsername || 'swiftdesk'}:${turnCredential || 'CHANGE_STRONG_PASS_123'}
min-port=49152
max-port=65535
no-multicast-peers
no-loopback-peers`;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {t(lang, 'settingsTitle')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t(lang, 'settingsSub')}
          </p>
        </div>

        {/* Section Tabs */}
        <div className="flex items-center gap-1.5 flex-wrap border-b border-slate-200 dark:border-slate-800 pb-2">
          {(
            [
              ['display', 'Display', SlidersHorizontal],
              ['storage', 'Cloud Storage', Cloud],
              ['branding', 'Branding', Palette],
              ['accounts', 'Accounts', Users],
              ['privacy', 'Privacy', Shield],
              ['network', 'Network & TURN', Globe],
              ['audit', `Audit (${auditLogs.length})`, ClipboardList],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                tab === id
                  ? 'bg-brand-500 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* DISPLAY & VIDEO */}
        {tab === 'display' && (
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Default Quality &amp; Speed Preset
                </label>
                <select
                  value={settings.qualityMode}
                  onChange={(e) => onUpdateSettings({ qualityMode: e.target.value as QualityMode })}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="ultra_fast">Ultra Fast — Optimize reaction time (720p)</option>
                  <option value="balanced">Balanced — Sharp &amp; fast (1080p 30fps)</option>
                  <option value="best_quality">Best Quality — Crisp HiDPI 60 FPS</option>
                  <option value="auto">Auto-Adapt to bandwidth</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Preferred Video Codec
                </label>
                <select
                  value={settings.codec}
                  onChange={(e) =>
                    onUpdateSettings({ codec: e.target.value as AppSettings['codec'] })
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                >
                  <option value="VP9">VP9 (Low latency · recommended)</option>
                  <option value="AV1">AV1 (Ultra efficient)</option>
                  <option value="H264">H.264 / AVC (Wide HW accel)</option>
                  <option value="VP8">VP8 (Legacy compatibility)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Default View Scaling
                </label>
                <select
                  value={settings.viewMode}
                  onChange={(e) => onUpdateSettings({ viewMode: e.target.value as ViewMode })}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="shrink">Shrink to fit window</option>
                  <option value="original">Original 1:1 pixels</option>
                  <option value="stretch">Stretch to fill viewport</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Theme
                  </label>
                  <select
                    value={settings.theme}
                    onChange={(e) =>
                      onUpdateSettings({ theme: e.target.value as 'light' | 'dark' })
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  >
                    <option value="light">Light Classic</option>
                    <option value="dark">Obsidian Dark</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                    Language / மொழி
                  </label>
                  <select
                    value={settings.language || 'en'}
                    onChange={(e) =>
                      onUpdateSettings({ language: e.target.value as LangCode })
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  >
                    <option value="en">English (EN)</option>
                    <option value="ta">தமிழ் (Tamil)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              {(
                [
                  ['showRemoteCursor', 'Show remote mouse cursor pointer'],
                  ['showTelemetryHud', 'Show subtle FPS / latency overlay inside sessions'],
                  ['lowLatencyMode', 'Zero-Lag Fast Mode (direct P2P UDP input channel + 60Hz mouse coalescing)'],
                  ['hardwareAcceleration', 'Enable GPU hardware video decoding when available'],
                  ['audioEnabled', 'Transmit remote system audio over WebRTC'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-slate-700 dark:text-slate-200 font-medium">{label}</span>
                  <input
                    type="checkbox"
                    checked={key === 'lowLatencyMode' ? settings.lowLatencyMode !== false : Boolean(settings[key])}
                    onChange={(e) => onUpdateSettings({ [key]: e.target.checked })}
                    className="accent-brand-500 w-4 h-4"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {/* CLOUD RECORDING STORAGE (API KEY) */}
        {tab === 'storage' && (
          <CloudStoragePanel
            config={storageConfig}
            onConfigChanged={onStorageConfigChanged}
            onRecordingsReloaded={onRefreshRecordings}
            onNotify={onNotify}
          />
        )}

        {/* CUSTOM BRANDING & LOGO */}
        {tab === 'branding' && (
          <form
            onSubmit={handleSaveBranding}
            className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-5 text-xs"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-3.5">
                <BrandLogo
                  branding={{ appName, companyName, tagline, accentColor, logoDataUrl, publicDomain }}
                  size="lg"
                />
                <div>
                  <div className="text-base font-bold text-slate-900 dark:text-white">{appName || 'SwiftDesk'}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {companyName} · {tagline}
                  </div>
                  <div className="text-[10.5px] font-mono text-brand-500 mt-0.5">{publicDomain}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml,image/webp"
                  className="hidden"
                  onChange={(e) => handleLogoUpload(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-brand-400 font-semibold text-slate-700 dark:text-slate-200"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Logo</span>
                </button>
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl('')}
                    className="px-2.5 py-2 rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 font-semibold"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Application Name
                </label>
                <input
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="SwiftDesk"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Company / Owner Name
                </label>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Bala Software"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Tagline
                </label>
                <input
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Ultra-Fast Remote Desktop"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Public Subpath URL
                </label>
                <input
                  value={publicDomain}
                  onChange={(e) => setPublicDomain(e.target.value)}
                  placeholder="https://balasoftware.in/swiftdesk"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Primary Brand Accent Color (live preview)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {BRAND_PRESETS.map((p) => (
                  <button
                    key={p.hex}
                    type="button"
                    onClick={() => {
                      setAccentColor(p.hex);
                      applyBrandColor(p.hex);
                    }}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all ${
                      accentColor.toLowerCase() === p.hex.toLowerCase()
                        ? 'border-slate-900 dark:border-white bg-slate-100 dark:bg-slate-800 font-bold'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.hex }}
                    />
                    <span className="text-slate-700 dark:text-slate-200">{p.name}</span>
                  </button>
                ))}
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => {
                      setAccentColor(e.target.value);
                      applyBrandColor(e.target.value);
                    }}
                    className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <span className="font-mono text-slate-600 dark:text-slate-300">{accentColor}</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleResetBranding}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Default
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold shadow-sm"
              >
                Save White-Label Branding
              </button>
            </div>
          </form>
        )}

        {/* USER ACCOUNTS & SERVER AUTH */}
        {tab === 'accounts' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-brand-500/15 text-brand-500 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    Require Login to Access Server
                  </div>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    When enabled, visitors opening <code className="font-mono">balasoftware.in/swiftdesk</code> must sign in with an email &amp; scrypt password before viewing desks or connecting.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!user && !settings.requireLogin) {
                    onNotify(
                      'Sign in first',
                      'Sign in with admin@balasoftware.in / admin1234 before turning ON login lock.',
                      'warning'
                    );
                    onOpenAuth();
                    return;
                  }
                  onUpdateSettings({ requireLogin: !settings.requireLogin });
                }}
                className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                  settings.requireLogin ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.requireLogin ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {user ? `Signed in as ${user.name} (${user.role})` : 'Not signed in'}
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400">
                    {user
                      ? user.email
                      : 'Default admin account: admin@balasoftware.in / admin1234 (change after first login).'}
                  </p>
                </div>
                <button
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{user ? 'Manage Profile' : 'Sign In / Register'}</span>
                </button>
              </div>

              {user?.role === 'admin' && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="font-bold text-slate-700 dark:text-slate-200">
                    Registered Accounts ({users.length})
                  </div>
                  {loadingUsers ? (
                    <div className="text-slate-400 py-3">Loading users...</div>
                  ) : (
                    users.map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700"
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <span>{u.name}</span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] uppercase">
                              {u.role}
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                        </div>
                        {u.id !== user.id && (
                          <button
                            onClick={async () => {
                              await api.deleteUser(u.id);
                              setUsers((prev) => prev.filter((x) => x.id !== u.id));
                              onNotify('User removed', u.email, 'info');
                            }}
                            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* PRIVACY & RECORDING */}
        {tab === 'privacy' && (
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Custom Privacy Screen Curtain Notice
              </label>
              <textarea
                rows={2}
                value={curtainMsg}
                onChange={(e) => setCurtainMsg(e.target.value)}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <button
                onClick={() => {
                  onUpdateSettings({ privacyCurtainMessage: curtainMsg });
                  onNotify('Curtain message saved', undefined, 'success');
                }}
                className="mt-2 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold"
              >
                Save Message
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              {(
                [
                  ['defaultPrivacyOnUnattended', 'Auto-activate Privacy Mode on unattended connections'],
                  ['blockLocalInputInPrivacy', 'Disable local keyboard/mouse while Privacy Mode is active'],
                  ['lockRemoteOnDisconnect', 'Lock remote user account when ending session'],
                  ['autoRecordOutgoing', 'Automatically record all outgoing sessions (.webm)'],
                  ['autoRecordIncoming', 'Automatically record incoming support sessions'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-slate-700 dark:text-slate-200 font-medium">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings[key])}
                    onChange={(e) => onUpdateSettings({ [key]: e.target.checked })}
                    className="accent-brand-500 w-4 h-4"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {/* NETWORK, STUN & TURN (COTURN) */}
        {tab === 'network' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-4">
              <div className="space-y-2.5">
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Enable Direct Peer-to-Peer WebRTC ICE Connections
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.enableDirectP2P}
                    onChange={(e) => onUpdateSettings({ enableDirectP2P: e.target.checked })}
                    className="accent-brand-500 w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Discover Online Relay Peers in Home Dashboard
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.enableDiscovery}
                    onChange={(e) => onUpdateSettings({ enableDiscovery: e.target.checked })}
                    className="accent-brand-500 w-4 h-4"
                  />
                </label>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  STUN Servers (one per line)
                </label>
                <textarea
                  rows={2}
                  value={stunInput}
                  onChange={(e) => setStunInput(e.target.value)}
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                />
              </div>

              {/* Custom TURN Server Config */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      Custom TURN Relay Server (for Mobile 4G/5G &amp; Strict Firewalls)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Automatically injected into <code className="font-mono">RTCPeerConnection.iceServers</code>.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={turnEnabled}
                    onChange={(e) => setTurnEnabled(e.target.checked)}
                    className="accent-brand-500 w-4 h-4"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-3">
                    <label className="block font-semibold text-slate-500 mb-1">
                      TURN URL(s) (comma separated)
                    </label>
                    <input
                      value={turnUrl}
                      onChange={(e) => setTurnUrl(e.target.value)}
                      placeholder="turn:balasoftware.in:3478, turns:balasoftware.in:5349"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-500 mb-1">TURN Username</label>
                    <input
                      value={turnUsername}
                      onChange={(e) => setTurnUsername(e.target.value)}
                      placeholder="swiftdesk"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-500 mb-1">TURN Credential / Password</label>
                    <input
                      type="password"
                      value={turnCredential}
                      onChange={(e) => setTurnCredential(e.target.value)}
                      placeholder="Secret password from /etc/turnserver.conf"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <button
                  onClick={async () => {
                    await onUpdateSettings({
                      stunServers: stunInput
                        .split('\n')
                        .map((x) => x.trim())
                        .filter(Boolean),
                      turnEnabled,
                      turnUrl,
                      turnUsername,
                      turnCredential,
                    });
                    onNotify('ICE / TURN saved', 'Next WebRTC session will use these servers.', 'success');
                  }}
                  className="px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold"
                >
                  Save STUN / TURN Config
                </button>
              </div>
            </div>

            {/* Coturn turnserver.conf Generator */}
            <div className="rounded-2xl bg-[#0d111a] border border-slate-700 overflow-hidden text-slate-100">
              <div className="px-4 py-3 bg-[#141a26] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-white">
                    Self-Hosted Coturn Setup (<code className="font-mono text-emerald-400">balasoftware.in</code>)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Open ports 3478 (TCP/UDP), 5349 (TLS), 49152-65535 (UDP). Does not affect your camera app!
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={async () => {
                      await navigator.clipboard.writeText(coturnSnippet).catch(() => {});
                      setCopiedTurn(true);
                      setTimeout(() => setCopiedTurn(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold"
                  >
                    {copiedTurn ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedTurn ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={apiUrl('/api/deploy/coturn')}
                    download="turnserver.conf"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-[11px] font-bold text-white"
                  >
                    <Download className="w-3 h-3" />
                    turnserver.conf
                  </a>
                </div>
              </div>
              <div className="p-4 space-y-2.5">
                <div className="font-mono text-[11px] text-sky-300">
                  sudo apt install -y coturn &amp;&amp; sudo systemctl enable --now coturn
                </div>
                <pre className="p-3 rounded-xl bg-black/50 border border-white/10 font-mono text-[11px] text-emerald-300 overflow-x-auto leading-relaxed">
                  {coturnSnippet}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* AUDIT LOG */}
        {tab === 'audit' && (
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Security &amp; Session Audit Trail
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={onRefreshAudit}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh
                </button>
                <button
                  onClick={onClearAudit}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-xs font-medium text-red-500"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              </div>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
              {auditLogs.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-400">Audit log is empty.</div>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="px-4 py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                            log.status === 'denied'
                              ? 'bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300'
                              : log.event.includes('privacy')
                              ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : log.event.includes('recording')
                              ? 'bg-brand-100 dark:bg-brand-500/20 text-brand-700 dark:text-brand-300'
                              : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {log.event}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {log.targetName || log.targetId}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-slate-500 dark:text-slate-400">{log.detail}</p>
                    </div>
                    <span className="text-[10.5px] font-mono text-slate-400 shrink-0">
                      {formatRelativeTime(log.timestamp)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
