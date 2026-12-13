import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  ShieldCheck,
  EyeOff,
  Video,
  Lock,
  Plus,
  Trash2,
  Check,
  Sparkles,
  Copy,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import type { PermissionProfile, UnattendedConfig } from '../types';
import { formatDeskId } from '../lib/format';
import { appBaseUrl } from '../lib/basePath';

interface UnattendedViewProps {
  localDeskId: string;
  config: UnattendedConfig | null;
  profiles: PermissionProfile[];
  onSave: (patch: any) => Promise<void>;
  onTestDemoUnattended: () => void;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const UnattendedView: React.FC<UnattendedViewProps> = ({
  localDeskId,
  config,
  profiles,
  onSave,
  onTestDemoUnattended,
  onNotify,
}) => {
  const [enabled, setEnabled] = useState(Boolean(config?.enabled));
  const [alias, setAlias] = useState(config?.alias || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profileId, setProfileId] = useState(config?.profileId || 'unattended_safe');
  const [autoPrivacy, setAutoPrivacy] = useState(Boolean(config?.autoPrivacy));
  const [autoRecord, setAutoRecord] = useState(Boolean(config?.autoRecord));
  const [lockOnDisconnect, setLockOnDisconnect] = useState(Boolean(config?.lockOnDisconnect));
  const [allowWakeOnLan, setAllowWakeOnLan] = useState(Boolean(config?.allowWakeOnLan));
  const [trustedIds, setTrustedIds] = useState<string[]>(config?.trustedIds || []);
  const [newTrustedId, setNewTrustedId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!config) return;
    setEnabled(config.enabled);
    setAlias(config.alias || '');
    setProfileId(config.profileId || 'unattended_safe');
    setAutoPrivacy(config.autoPrivacy);
    setAutoRecord(config.autoRecord);
    setLockOnDisconnect(config.lockOnDisconnect);
    setAllowWakeOnLan(config.allowWakeOnLan);
    setTrustedIds(config.trustedIds || []);
  }, [config]);

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password && password.length < 4) {
      onNotify('Password too short', 'Use at least 4 characters or digits.', 'error');
      return;
    }
    if (password && password !== confirmPassword) {
      onNotify('Passwords do not match', 'Please verify both password fields.', 'error');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        enabled,
        alias,
        password: password || undefined,
        profileId,
        autoPrivacy,
        autoRecord,
        lockOnDisconnect,
        allowWakeOnLan,
        trustedIds,
      });
      setPassword('');
      setConfirmPassword('');
      onNotify(
        'Unattended security saved',
        password ? 'Password hashed with scrypt & stored safely.' : 'Configuration updated.',
        'success'
      );
    } catch (err: any) {
      onNotify('Save error', err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const addTrusted = () => {
    const clean = newTrustedId.replace(/\s+/g, '').replace(/-/g, '').trim();
    if (clean.length < 4) return;
    if (!trustedIds.includes(clean)) {
      setTrustedIds((prev) => [...prev, clean]);
    }
    setNewTrustedId('');
  };

  const removeTrusted = (id: string) => {
    setTrustedIds((prev) => prev.filter((x) => x !== id));
  };

  const inviteUrl = `${appBaseUrl()}?connect=${localDeskId}`;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <form onSubmit={handleSaveAll} className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-brand-500" />
              <span>Unattended Access &amp; Security Vault</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Connect to your desk anytime without manual clicking using a scrypt-hashed password, trusted device list, and auto Privacy Mode.
            </p>
          </div>
          <button
            type="button"
            onClick={onTestDemoUnattended}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-semibold hover:bg-amber-100 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Test PIN Auth (Demo: 1234)</span>
          </button>
        </div>

        {/* Master Toggle Card */}
        <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                enabled
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
              }`}
            >
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Enable Unattended Access for {formatDeskId(localDeskId)}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    enabled
                      ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {enabled ? 'Active' : 'Disabled'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Authorized callers providing your secret password or matching a trusted Desk ID bypass manual confirmation.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEnabled((v) => !v)}
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
              enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Password & Alias + Auto Policies */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Password &amp; Custom Alias
              </h3>
              {config?.hasPassword && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-semibold">
                  <Lock className="w-3 h-3" />
                  scrypt Hash Stored
                </span>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Custom Alias (optional)
              </label>
              <input
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder="e.g. chennai-office@sd"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0d1119] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  {config?.hasPassword ? 'New Password / PIN' : 'Set Password / PIN'}
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={config?.hasPassword ? '•••••••• (unchanged)' : 'Min 4 characters'}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0d1119] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0d1119] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                />
              </div>
            </div>

            {config?.hasPassword && (
              <button
                type="button"
                onClick={async () => {
                  await onSave({ clearPassword: true });
                  onNotify('Password cleared', 'Unattended password removed.', 'info');
                }}
                className="text-[11px] text-red-500 hover:underline font-medium"
              >
                Remove stored password
              </button>
            )}

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Direct Connect Link
              </div>
              <div className="flex gap-1.5">
                <input
                  readOnly
                  value={inviteUrl}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(inviteUrl);
                      onNotify('Link copied', inviteUrl, 'success');
                    } catch {
                      // ignore
                    }
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  Copy
                </button>
              </div>
            </div>
          </div>

          {/* Automatic Privacy & Recording Policies */}
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Automatic Session Policies
            </h3>

            {[
              {
                label: 'Auto-Enable Privacy Curtain',
                desc: 'Immediately blank local display when an unattended session starts.',
                icon: EyeOff,
                value: autoPrivacy,
                set: setAutoPrivacy,
                tone: 'text-amber-500',
              },
              {
                label: 'Auto-Record Unattended Sessions',
                desc: 'Save every remote session automatically as a .webm audit video.',
                icon: Video,
                value: autoRecord,
                set: setAutoRecord,
                tone: 'text-brand-500',
              },
              {
                label: 'Lock OS Account on Disconnect',
                desc: 'Keep machine locked after remote operator closes the session.',
                icon: Lock,
                value: lockOnDisconnect,
                set: setLockOnDisconnect,
                tone: 'text-sky-500',
              },
              {
                label: 'Wake-on-LAN Broadcast Ready',
                desc: 'Allow waking sleeping hosts via SwiftDesk Native Companion Agent.',
                icon: Sparkles,
                value: allowWakeOnLan,
                set: setAllowWakeOnLan,
                tone: 'text-emerald-500',
              },
            ].map((row) => {
              const Icon = row.icon;
              return (
                <label
                  key={row.label}
                  className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60 cursor-pointer"
                >
                  <div className="flex items-start gap-2.5">
                    <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${row.tone}`} />
                    <div>
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {row.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {row.desc}
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={row.value}
                    onChange={(e) => row.set(e.target.checked)}
                    className="mt-1 accent-brand-500 w-4 h-4 shrink-0"
                  />
                </label>
              );
            })}
          </div>
        </div>

        {/* Permission Profiles */}
        <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Permission Profile for Unattended Connections
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {profiles.map((p) => {
              const selected = profileId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setProfileId(p.id)}
                  className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-2 ${
                    selected
                      ? 'bg-brand-50/70 dark:bg-brand-500/15 border-brand-500 ring-1 ring-brand-500/30'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-brand-500 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                      {p.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-[9.5px] font-semibold">
                    {p.permissions.keyboardMouse && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        Input
                      </span>
                    )}
                    {p.permissions.privacyMode && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        Privacy
                      </span>
                    )}
                    {p.permissions.recordSession && (
                      <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-700 dark:text-red-300">
                        Record
                      </span>
                    )}
                    {p.permissions.fileManager && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300">
                        Files
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Trusted Device Allowlist */}
        <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Trusted Devices (Access Control List)
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Allow specific 9-digit Desk IDs to authenticate automatically without typing a password.
          </p>
          <div className="flex gap-2 max-w-md">
            <input
              value={newTrustedId}
              onChange={(e) => setNewTrustedId(e.target.value)}
              placeholder="Enter Desk ID e.g. 612 349 881"
              className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0d1119] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white"
            />
            <button
              type="button"
              onClick={addTrusted}
              className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
          {trustedIds.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {trustedIds.map((tid) => (
                <span
                  key={tid}
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-xs font-mono font-semibold text-emerald-800 dark:text-emerald-300"
                >
                  {formatDeskId(tid)}
                  <button
                    type="button"
                    onClick={() => removeTrusted(tid)}
                    className="text-emerald-600 hover:text-red-500"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Browser Sandbox Note + Save CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-[11.5px] text-slate-500 dark:text-slate-400">
            <AlertCircle className="w-4 h-4 text-sky-500 shrink-0" />
            <span>
              Tip: For 24/7 zero-click OS background access when the browser is closed, run our <strong>Native Agent</strong> script.
            </span>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-sm transition-colors shrink-0"
          >
            {saving ? 'Saving...' : 'Save Unattended Settings'}
          </button>
        </div>
      </form>
    </div>
  );
};
