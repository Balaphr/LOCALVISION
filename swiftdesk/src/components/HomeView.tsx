import React, { useState } from 'react';
import {
  Copy,
  Check,
  ArrowRight,
  KeyRound,
  Link2,
  Star,
  FolderSync,
  Monitor,
  Eye,
  EyeOff,
  Lock,
  ExternalLink,
  RefreshCw,
  Clock,
  Cpu,
  Terminal,
  Laptop,
  Server,
  Globe,
  Video,
  ShieldCheck,
  Download,
} from 'lucide-react';
import type {
  DemoMachine,
  DeviceRecord,
  LangCode,
  NavSection,
  OnlinePeer,
  UnattendedConfig,
} from '../types';
import { formatDeskId, formatDuration, formatRelativeTime } from '../lib/format';
import { appBaseUrl } from '../lib/basePath';
import { t } from '../lib/i18n';

interface HomeViewProps {
  localDeskId: string;
  unattendedConfig: UnattendedConfig | null;
  demoMachines: DemoMachine[];
  devices: DeviceRecord[];
  onlinePeers: OnlinePeer[];
  lang: LangCode;
  onConnect: (target: string, mode: 'control' | 'screen_only' | 'file_transfer') => void;
  onToggleFavorite: (device: DeviceRecord) => void;
  onNavigate: (section: NavSection) => void;
  onRegenerateId: () => void;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  recordingsCount: number;
}

export const HomeView: React.FC<HomeViewProps> = ({
  localDeskId,
  unattendedConfig,
  demoMachines,
  devices,
  onlinePeers,
  lang,
  onConnect,
  onToggleFavorite,
  onNavigate,
  onRegenerateId,
  onNotify,
  recordingsCount,
}) => {
  const [remoteInput, setRemoteInput] = useState('');
  const [connectMode, setConnectMode] = useState<'control' | 'screen_only' | 'file_transfer'>('control');
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [listFilter, setListFilter] = useState<'recent' | 'favorites' | 'discovered'>('recent');

  const otherOnlinePeers = onlinePeers.filter((p) => p.id !== localDeskId);

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(formatDeskId(localDeskId));
      setCopiedId(true);
      onNotify('Desk ID copied', formatDeskId(localDeskId), 'success');
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      onNotify('Copy your ID manually', formatDeskId(localDeskId), 'info');
    }
  };

  const handleCopyInvite = async () => {
    const url = `${appBaseUrl()}?connect=${localDeskId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      onNotify('Invite link copied', url, 'success');
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onNotify('Invite URL', url, 'info');
    }
  };

  const handleOpenSecondPeer = () => {
    const url = `${appBaseUrl()}?newpeer=1`;
    window.open(url, '_blank', 'noopener');
    onNotify(
      '2nd Peer Tab opened',
      'It gets its own unique 9-digit Desk ID for live WebRTC screen sharing & Privacy blackout!',
      'info'
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = remoteInput.trim();
    if (!cleaned) return;
    onConnect(cleaned, connectMode);
  };

  const filteredDevices =
    listFilter === 'favorites'
      ? devices.filter((d) => d.favorite)
      : [...devices].sort((a, b) => (b.lastConnected || 0) - (a.lastConnected || 0));

  const OsIcon = ({ os }: { os: string }) => {
    if (os === 'macos') return <Laptop className="w-4 h-4" />;
    if (os === 'linux') return <Server className="w-4 h-4" />;
    if (os === 'browser') return <Globe className="w-4 h-4" />;
    return <Monitor className="w-4 h-4" />;
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* TOP HERO SPLIT: This Desk + Remote Desk */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* This Desk Card */}
          <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t(lang, 'thisDesk')}
                  </span>
                </div>
                <button
                  onClick={onRegenerateId}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                  title="Generate a fresh 9-digit Desk ID"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t(lang, 'newId')}</span>
                </button>
              </div>

              <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
                <button
                  onClick={handleCopyId}
                  className="text-3xl sm:text-[34px] font-bold font-mono tracking-tight text-brand-500 hover:text-brand-600 transition-colors text-left"
                  title="Click to copy your Desk ID"
                >
                  {formatDeskId(localDeskId)}
                </button>
                <button
                  onClick={handleCopyId}
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
                  title="Copy Desk ID"
                >
                  {copiedId ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>

              {unattendedConfig?.alias ? (
                <div className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400">
                  Alias:{' '}
                  <span className="text-slate-800 dark:text-slate-200 font-semibold">
                    {unattendedConfig.alias}
                  </span>
                </div>
              ) : (
                <button
                  onClick={() => onNavigate('unattended')}
                  className="mt-1 text-xs text-slate-400 hover:text-brand-500 transition-colors text-left"
                >
                  {t(lang, 'setAliasHint')}
                </button>
              )}
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
              <button
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                <span>{copiedLink ? t(lang, 'copied') : t(lang, 'inviteLink')}</span>
              </button>

              <button
                onClick={() => onNavigate('unattended')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${
                  unattendedConfig?.enabled
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {unattendedConfig?.enabled
                    ? unattendedConfig.hasPassword
                      ? t(lang, 'unattendedPin')
                      : t(lang, 'unattendedOn')
                    : t(lang, 'setPassword')}
                </span>
              </button>

              <button
                onClick={handleOpenSecondPeer}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-brand-400 hover:text-brand-600 dark:hover:text-brand-400 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors ml-auto"
                title="Open a second browser tab with a unique ID for live P2P WebRTC testing"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t(lang, 'secondPeer')}</span>
              </button>
            </div>
          </div>

          {/* Remote Desk Connect Card */}
          <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t(lang, 'remoteDeskTitle')}
                </span>
                <span className="text-[11px] text-slate-400 hidden sm:inline">
                  {t(lang, 'remoteDeskSub')}
                </span>
              </div>

              <form onSubmit={handleSubmit} className="mt-3 flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={remoteInput}
                    onChange={(e) => setRemoteInput(e.target.value)}
                    placeholder={t(lang, 'remotePlaceholder')}
                    className="w-full h-12 px-4 rounded-xl bg-slate-50 dark:bg-[#0d1119] border border-slate-200 dark:border-slate-700 text-sm sm:text-base font-mono text-slate-900 dark:text-white placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/35 focus:border-brand-500 transition-all"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!remoteInput.trim()}
                  className="h-12 px-6 rounded-xl bg-brand-500 hover:bg-brand-600 active:scale-[0.99] disabled:opacity-45 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm shadow-brand-500/25 transition-all shrink-0"
                >
                  <span>{t(lang, 'connect')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">{t(lang, 'mode')}</span>
                {(
                  [
                    ['control', t(lang, 'fullControl'), Monitor],
                    ['screen_only', t(lang, 'screenOnly'), Eye],
                    ['file_transfer', t(lang, 'fileTransfer'), FolderSync],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setConnectMode(id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition-colors border ${
                      connectMode === id
                        ? 'bg-brand-50 dark:bg-brand-500/15 border-brand-200 dark:border-brand-500/40 text-brand-600 dark:text-brand-300'
                        : 'bg-transparent border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Capability Strip */}
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-3 text-xs">
              <button
                onClick={() => onNavigate('unattended')}
                className="flex items-center gap-2 text-left p-1.5 -m-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {t(lang, 'unattended')}
                  </div>
                  <div className="text-[10.5px] text-slate-400 truncate">
                    {t(lang, 'quickUnattendedDesc')}
                  </div>
                </div>
              </button>
              <button
                onClick={() => onNavigate('recordings')}
                className="flex items-center gap-2 text-left p-1.5 -m-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
              >
                <Video className="w-4 h-4 text-brand-500 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {t(lang, 'recordings')} {recordingsCount > 0 ? `(${recordingsCount})` : ''}
                  </div>
                  <div className="text-[10.5px] text-slate-400 truncate">
                    {t(lang, 'quickRecDesc')}
                  </div>
                </div>
              </button>
              <button
                onClick={() => onNavigate('download')}
                className="flex items-center gap-2 text-left p-1.5 -m-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
              >
                <Download className="w-4 h-4 text-sky-500 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {t(lang, 'downloadCenter')}
                  </div>
                  <div className="text-[10.5px] text-slate-400 truncate">
                    Windows · macOS · Ubuntu · Phone
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* LIVE DISCOVERED PEERS ON RELAY */}
        {otherOnlinePeers.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>
                  {t(lang, 'livePeersTitle')} ({otherOnlinePeers.length})
                </span>
              </h2>
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                {t(lang, 'livePeersSub')}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {otherOnlinePeers.map((peer) => (
                <div
                  key={peer.id}
                  className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/5 border border-emerald-200 dark:border-emerald-500/25 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {peer.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9.5px] font-bold uppercase">
                        {peer.role === 'agent' ? 'OS Agent' : 'Web Peer'}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                      {formatDeskId(peer.id)}
                      {peer.alias ? ` · ${peer.alias}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {peer.osLabel}
                      {peer.requiresPassword ? ' · PIN protected' : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => onConnect(peer.id, 'control')}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0 transition-colors"
                  >
                    {t(lang, 'connect')}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* INSTANT LIVE INTERACTIVE WORKSTATIONS */}
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t(lang, 'instantWorkstations')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t(lang, 'instantWorkstationsSub')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {demoMachines.map((m) => {
              const grad =
                m.theme === 'emerald'
                  ? 'from-[#071917] via-[#0d2d29] to-[#0a1824]'
                  : m.theme === 'aurora'
                  ? 'from-[#17153b] via-[#2e205b] to-[#111a2e]'
                  : 'from-[#0f172a] via-[#1a2942] to-[#1d1c30]';
              return (
                <div
                  key={m.id}
                  onClick={() => onConnect(m.id, 'control')}
                  className="group cursor-pointer rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 hover:border-brand-400 dark:hover:border-brand-500/60 shadow-card overflow-hidden transition-all hover:-translate-y-0.5 flex flex-col"
                >
                  <div
                    className={`h-28 bg-gradient-to-br ${grad} relative p-3 flex flex-col justify-between overflow-hidden`}
                  >
                    <div className="absolute right-3 bottom-3 w-28 h-16 rounded-md bg-black/50 border border-white/15 p-1.5 backdrop-blur-xs">
                      <div className="flex gap-1 mb-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      </div>
                      <div className="space-y-1">
                        <div className="h-1 w-16 bg-emerald-400/70 rounded" />
                        <div className="h-1 w-20 bg-white/30 rounded" />
                        <div className="h-1 w-12 bg-sky-400/60 rounded" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between relative z-10">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[10px] font-semibold">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        {t(lang, 'online')} · 60 FPS
                      </span>
                      {m.requiresPassword && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-200 text-[10px] font-semibold">
                          <Lock className="w-2.5 h-2.5" />
                          PIN: 1234
                        </span>
                      )}
                    </div>

                    <div className="relative z-10">
                      <div className="text-[11px] font-mono text-white/75">{m.alias}</div>
                      <div className="text-sm font-bold text-white leading-tight">{m.name}</div>
                    </div>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold text-brand-600 dark:text-brand-400">
                          {formatDeskId(m.id)}
                        </span>
                        <span className="text-[10.5px] text-slate-400">
                          {m.monitors} {t(lang, 'displays')}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        {m.description}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                          <Cpu className="w-2.5 h-2.5" />
                          {m.cpu.split('(')[0].trim()}
                        </span>
                        {m.defaultPrivacy && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium">
                            <EyeOff className="w-2.5 h-2.5" />
                            {t(lang, 'autoPrivacy')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onConnect(m.id, 'control');
                        }}
                        className="flex-1 py-1.5 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 group-hover:bg-brand-500 group-hover:text-white text-xs font-semibold transition-colors"
                      >
                        {t(lang, 'launchRemote')}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onConnect(m.id, 'file_transfer');
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        title={t(lang, 'fileTransfer')}
                      >
                        <FolderSync className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* RECENT SESSIONS / FAVORITES / DISCOVERED */}
        <section className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              {(
                [
                  ['recent', t(lang, 'recentSessions')],
                  ['favorites', `${t(lang, 'favorites')} (${devices.filter((d) => d.favorite).length})`],
                  ['discovered', `${t(lang, 'discovered')} (${otherOnlinePeers.length + demoMachines.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setListFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    listFilter === key
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              onClick={() => onNavigate('address-book')}
              className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
            >
              {t(lang, 'manageAddressBook')}
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {listFilter === 'discovered' ? (
              [
                ...otherOnlinePeers.map((p) => ({
                  id: p.id,
                  name: p.name,
                  alias: p.alias,
                  os: p.os,
                  osLabel: `${p.osLabel} · ${p.role === 'agent' ? 'Native Agent' : 'Live Browser Peer'}`,
                  requiresPassword: p.requiresPassword,
                })),
                ...demoMachines.map((m) => ({
                  id: m.id,
                  name: m.name,
                  alias: m.alias,
                  os: m.os,
                  osLabel: `${m.osLabel} · Demo Sandbox`,
                  requiresPassword: m.requiresPassword,
                })),
              ].map((d) => (
                <div
                  key={d.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <OsIcon os={d.os} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {d.name}
                        </span>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                        {d.requiresPassword && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                          {formatDeskId(d.id)}
                        </span>
                        {d.alias ? ` · ${d.alias}` : ''} · {d.osLabel}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => onConnect(d.id, 'control')}
                    className="px-3.5 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold shrink-0"
                  >
                    {t(lang, 'connect')}
                  </button>
                </div>
              ))
            ) : filteredDevices.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-400">
                No {listFilter} devices yet.
              </div>
            ) : (
              filteredDevices.map((d) => (
                <div
                  key={d.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        d.online
                          ? 'bg-brand-50 dark:bg-brand-500/10 text-brand-600 dark:text-brand-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                      }`}
                    >
                      <OsIcon os={d.os} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {d.name}
                        </span>
                        <span
                          className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                            d.online ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        />
                        {d.requiresPassword && (
                          <span title="Password protected unattended access">
                            <Lock className="w-3 h-3 text-amber-500 shrink-0" />
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                          {formatDeskId(d.id)}
                        </span>
                        {d.alias && <span>· {d.alias}</span>}
                        <span className="hidden sm:inline">· {d.osLabel}</span>
                        {d.lastConnected && (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            · <Clock className="w-3 h-3" /> {formatRelativeTime(d.lastConnected)}
                            {d.lastDurationSec > 0 ? ` (${formatDuration(d.lastDurationSec)})` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onToggleFavorite(d)}
                      className={`p-1.5 rounded-lg transition-colors ${
                        d.favorite
                          ? 'text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10'
                          : 'text-slate-300 dark:text-slate-600 hover:text-amber-400'
                      }`}
                      title="Toggle favorite"
                    >
                      <Star className={`w-4 h-4 ${d.favorite ? 'fill-amber-400' : ''}`} />
                    </button>
                    <button
                      onClick={() => onConnect(d.id, 'file_transfer')}
                      className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                      title={t(lang, 'fileTransfer')}
                    >
                      <FolderSync className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onConnect(d.id, 'control')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        d.online
                          ? 'bg-brand-500 hover:bg-brand-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {d.online ? t(lang, 'connect') : t(lang, 'ping')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
