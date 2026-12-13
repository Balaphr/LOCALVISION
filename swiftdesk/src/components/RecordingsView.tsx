import React, { useState, useEffect } from 'react';
import {
  Video,
  Play,
  Download,
  Trash2,
  EyeOff,
  Clock,
  HardDrive,
  Search,
  Sparkles,
  X,
  Cloud,
  CloudUpload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  KeyRound,
} from 'lucide-react';
import type { AppSettings, RecordingItem, RecordingStorageConfig } from '../types';
import { formatBytes, formatDeskId, formatDuration, formatRelativeTime } from '../lib/format';
import { apiUrl } from '../lib/basePath';
import { api } from '../lib/api';

interface RecordingsViewProps {
  recordings: RecordingItem[];
  storageConfig: RecordingStorageConfig | null;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onDeleteRecording: (id: string) => Promise<void>;
  onRefreshRecordings: () => Promise<void>;
  onOpenStorageSettings: () => void;
  onLaunchAndRecordDemo: () => void;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const RecordingsView: React.FC<RecordingsViewProps> = ({
  recordings,
  storageConfig,
  settings,
  onUpdateSettings,
  onDeleteRecording,
  onRefreshRecordings,
  onOpenStorageSettings,
  onLaunchAndRecordDemo,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState<RecordingItem | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  // Auto-poll gently while any recording is uploading in the background
  const hasUploading = recordings.some((r) => r.storageStatus === 'uploading');
  useEffect(() => {
    if (!hasUploading) return;
    const t = window.setInterval(() => {
      onRefreshRecordings().catch(() => {});
    }, 2500);
    return () => window.clearInterval(t);
  }, [hasUploading, onRefreshRecordings]);

  const totalSize = recordings.reduce((acc, r) => acc + (r.sizeBytes || 0), 0);
  const cloudEnabled = Boolean(storageConfig?.enabled && storageConfig.provider !== 'local');

  const filtered = recordings.filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      r.remoteName.toLowerCase().includes(q) ||
      r.remoteId.includes(q.replace(/\s+/g, ''))
    );
  });

  const handleSyncSingle = async (id: string) => {
    setSyncingId(id);
    try {
      const updated = await api.syncRecording(id);
      await onRefreshRecordings();
      if (updated.storageStatus === 'synced') {
        onNotify('Synced to cloud', `${updated.title} uploaded to ${(updated.storageProvider || '').toUpperCase()}.`, 'success');
      } else if (updated.storageError) {
        onNotify('Cloud sync error', updated.storageError, 'warning');
      }
    } catch (err: any) {
      onNotify('Cloud sync failed', err.message, 'error');
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Video className="w-5 h-5 text-brand-500" />
              <span>Session Recordings</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Real browser-captured <code className="font-mono">.webm</code> recordings stored locally or auto-synced via encrypted API key to your cloud vault.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              onClick={onOpenStorageSettings}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                cloudEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-[#131823] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-400'
              }`}
            >
              {cloudEnabled ? <Cloud className="w-3.5 h-3.5" /> : <KeyRound className="w-3.5 h-3.5 text-brand-500" />}
              <span>
                {cloudEnabled
                  ? `Cloud: ${storageConfig?.provider?.toUpperCase()} (${storageConfig?.mode === 'cloud_only' ? 'Cloud Only' : 'Hybrid'})`
                  : 'Connect Storage API Key'}
              </span>
            </button>
            <button
              onClick={onLaunchAndRecordDemo}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Launch &amp; Auto-Record</span>
            </button>
          </div>
        </div>

        {/* Auto-record settings strip + storage summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="p-4 rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Auto-Record Outgoing
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Start .webm capture on connect
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoRecordOutgoing}
              onChange={(e) => onUpdateSettings({ autoRecordOutgoing: e.target.checked })}
              className="accent-brand-500 w-4 h-4"
            />
          </label>

          <div className="p-4 rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">Capture Bitrate</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">VP9 / VP8 low-lag</div>
            </div>
            <select
              value={settings.recordingQuality}
              onChange={(e) =>
                onUpdateSettings({ recordingQuality: e.target.value as 'standard' | 'high' })
              }
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700"
            >
              <option value="high">High (2.8 Mb/s)</option>
              <option value="standard">Compact (1.2 Mb/s)</option>
            </select>
          </div>

          <button
            onClick={onOpenStorageSettings}
            className="p-4 rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 hover:border-brand-400 shadow-card flex items-center gap-3 text-left transition-colors"
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                cloudEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-brand-50 dark:bg-brand-500/15 text-brand-500'
              }`}
            >
              {cloudEnabled ? <Cloud className="w-5 h-5" /> : <HardDrive className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white font-mono truncate">
                {recordings.length} {recordings.length === 1 ? 'clip' : 'clips'} · {formatBytes(totalSize)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {cloudEnabled
                  ? `Synced via ${storageConfig?.provider?.toUpperCase()} API key · AES-256`
                  : 'Local VPS vault · Add API key →'}
              </div>
            </div>
          </button>
        </div>

        {/* Built-in Player Modal/Banner */}
        {playing && (
          <div className="rounded-2xl bg-[#0d111a] border border-slate-700 overflow-hidden shadow-2xl">
            <div className="px-4 py-2.5 bg-[#141a26] border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{playing.title}</div>
                <div className="text-[10.5px] font-mono text-slate-400">
                  {formatDuration(playing.durationSec)} · {playing.resolution} · {formatBytes(playing.sizeBytes)}
                  {playing.privacyUsed ? ' · Privacy Curtain Used' : ''}
                  {playing.storageStatus === 'synced'
                    ? ` · ${playing.localAvailable ? 'Local + Cloud' : 'Cloud Stream'} (${(playing.storageProvider || '').toUpperCase()})`
                    : ''}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={apiUrl(`/api/recordings/${encodeURIComponent(playing.id)}/download`)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
                <button
                  onClick={() => setPlaying(null)}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <video
              key={playing.id}
              src={apiUrl(`/api/recordings/${encodeURIComponent(playing.id)}/stream`)}
              controls
              autoPlay
              className="w-full max-h-[460px] bg-black"
            />
          </div>
        )}

        {/* Search bar */}
        {recordings.length > 0 && (
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter recordings by name or Desk ID..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
        )}

        {/* Empty state or Grid */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-12 text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center">
              <Video className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              {recordings.length === 0 ? 'No recordings captured yet' : 'No matching recordings'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Start any remote session and click <strong>Record</strong> in the top toolbar to save a real <code className="font-mono">.webm</code> capture.
            </p>
            {recordings.length === 0 && (
              <button
                onClick={onLaunchAndRecordDemo}
                className="px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold"
              >
                Launch &amp; Record Demo Now
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((r) => (
              <div
                key={r.id}
                className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden flex flex-col"
              >
                <button
                  onClick={() => setPlaying(r)}
                  className="relative h-40 bg-[#0b0f17] group overflow-hidden text-left"
                >
                  <video
                    src={apiUrl(`/api/recordings/${encodeURIComponent(r.id)}/stream#t=0.5`)}
                    muted
                    preload="metadata"
                    className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/10 transition-colors">
                    <div className="w-11 h-11 rounded-full bg-brand-500/95 text-white flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform">
                      <Play className="w-5 h-5 fill-white ml-0.5" />
                    </div>
                  </div>
                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white font-mono text-[10.5px] font-semibold">
                    {formatDuration(r.durationSec)}
                  </span>
                  <div className="absolute top-2 left-2 flex items-center gap-1.5 flex-wrap">
                    {r.privacyUsed && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/90 text-slate-950 text-[10px] font-bold">
                        <EyeOff className="w-2.5 h-2.5" />
                        Privacy
                      </span>
                    )}
                    {r.storageStatus === 'synced' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600/95 text-white text-[10px] font-bold">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        {r.localAvailable ? 'Cloud Synced' : 'Cloud Only'}
                      </span>
                    )}
                    {r.storageStatus === 'uploading' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-600/95 text-white text-[10px] font-bold">
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        Syncing...
                      </span>
                    )}
                    {r.storageStatus === 'error' && (
                      <span
                        title={r.storageError}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-600/95 text-white text-[10px] font-bold"
                      >
                        <AlertCircle className="w-2.5 h-2.5" />
                        Sync Error
                      </span>
                    )}
                  </div>
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {r.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                      {formatDeskId(r.remoteId)} · {r.resolution} · {formatBytes(r.sizeBytes)}
                    </div>
                    <div className="text-[10.5px] text-slate-400 flex items-center gap-1 mt-1">
                      <Clock className="w-3 h-3" />
                      {formatRelativeTime(r.createdAt)}
                      {r.storageStatus === 'error' && r.storageError && (
                        <span className="text-red-500 truncate ml-1" title={r.storageError}>
                          · Retry cloud
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => setPlaying(r)}
                      className="flex-1 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-brand-500 hover:text-white text-xs font-semibold transition-colors"
                    >
                      Play
                    </button>
                    {cloudEnabled && r.storageStatus !== 'synced' && r.localAvailable !== false && (
                      <button
                        onClick={() => handleSyncSingle(r.id)}
                        disabled={syncingId === r.id || r.storageStatus === 'uploading'}
                        className="p-1.5 rounded-lg border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        title="Upload this recording to connected cloud storage"
                      >
                        {syncingId === r.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CloudUpload className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <a
                      href={apiUrl(`/api/recordings/${encodeURIComponent(r.id)}/download`)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      title="Download .webm"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    <button
                      onClick={() => onDeleteRecording(r.id)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-500/15 text-slate-400 hover:text-red-500"
                      title="Delete recording"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
