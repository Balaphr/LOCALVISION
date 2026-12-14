import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  Monitor,
  Laptop,
  Terminal,
  Smartphone,
  Tablet,
  Copy,
  Check,
  ShieldCheck,
  KeyRound,
  Wifi,
  Zap,
  ChevronDown,
  Server,
  Lock,
  Globe,
  ArrowRight,
  Cpu,
  RefreshCw,
  BadgeCheck,
  Info,
  ScanLine,
} from 'lucide-react';
import type {
  BrandingConfig,
  LangCode,
  OnlinePeer,
  UnattendedConfig,
} from '../types';
import { apiUrl, getBasePath } from '../lib/basePath';
import { formatDeskId, formatBytes } from '../lib/format';

interface DownloadCenterProps {
  localDeskId: string;
  relayWsUrl: string;
  onlinePeers: OnlinePeer[];
  unattendedConfig: UnattendedConfig | null;
  branding: BrandingConfig;
  lang: LangCode;
  onConnect: (target: string, mode: 'control' | 'screen_only' | 'file_transfer') => void;
  onOpenUnattended: () => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'info' | 'success' | 'warning' | 'error'
  ) => void;
}

interface PlatformEntry {
  id: string;
  label: string;
  arch: string;
  autoStart: string;
  filename: string;
  downloadUrl: string;
  command: string;
  bytes: number;
  sha256: string;
}

interface Manifest {
  version: string;
  server: string;
  httpBase: string;
  platforms: PlatformEntry[];
  portable: {
    filename: string;
    downloadUrl: string;
    requirementsUrl: string;
    bytes: number;
    sha256: string;
  };
}

const PLATFORM_META: Record<
  string,
  { icon: React.FC<{ className?: string }>; blurb: string; accent: string; steps: string[] }
> = {
  windows: {
    icon: Monitor,
    blurb: 'Windows 10 & 11 · installs as a hidden auto-start task — no console window.',
    accent: 'from-sky-500/15 to-transparent border-sky-500/30',
    steps: [
      'Copy the one-line PowerShell command below (it bypasses the script policy).',
      'Or download the .ps1, right-click → Run with PowerShell, and click “Run anyway” on SmartScreen.',
      'Windows may ask for elevation — the agent still auto-starts without it (Limited run level).',
      'It prints the Desk ID + PIN and starts hidden at every sign-in.',
    ],
  },
  macos: {
    icon: Laptop,
    blurb: 'macOS 12+ on Intel and Apple silicon · runs as a per-user LaunchAgent.',
    accent: 'from-violet-500/15 to-transparent border-violet-500/30',
    steps: [
      'Copy the one-line command below and paste it into Terminal.',
      'It downloads and runs the installer (browser downloads lose the +x bit, so double-click alone is not enough).',
      'Allow Screen Recording + Accessibility in System Settings when macOS asks.',
      'The LaunchAgent reconnects automatically at login.',
    ],
  },
  linux: {
    icon: Terminal,
    blurb: 'Ubuntu, Debian, Fedora, RHEL, Arch, openSUSE · installs a systemd service.',
    accent: 'from-emerald-500/15 to-transparent border-emerald-500/30',
    steps: [
      'Copy the one-line command below.',
      'It installs Python, the agent and a boot service automatically.',
      'It prints the Desk ID + PIN when finished.',
      'Check status: systemctl status swiftdesk-agent',
    ],
  },
};

const MOBILE = [
  {
    id: 'android',
    label: 'Android phone & tablet',
    icon: Smartphone,
    status: 'Available now · install as app',
    detail:
      'Open SwiftDesk in Chrome → ⋮ menu → “Install app” / “Add to Home screen”. The installed app keeps your session, supports touch control and works over 4G/5G.',
    native: 'No APK needed — “Install app” in Chrome gives you the full controller, offline shell included.',
  },
  {
    id: 'ios',
    label: 'iPhone & iPad',
    icon: Tablet,
    status: 'Available now · install as app',
    detail:
      'Open SwiftDesk in Safari → Share → “Add to Home Screen”. It launches full-screen like a native app and can control any installed desktop agent.',
    native: 'No App Store download is needed — “Add to Home Screen” installs it full-screen today.',
  },
];

export const DownloadCenter: React.FC<DownloadCenterProps> = ({
  localDeskId,
  relayWsUrl,
  onlinePeers,
  unattendedConfig,
  branding,
  lang,
  onConnect,
  onOpenUnattended,
  onNotify,
}) => {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [activePlatform, setActivePlatform] = useState<'windows' | 'macos' | 'linux'>('windows');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [deskIdInput, setDeskIdInput] = useState(localDeskId);
  const [pinInput, setPinInput] = useState('');
  const [aliasInput, setAliasInput] = useState(unattendedConfig?.alias || '');
  const [captureTest, setCaptureTest] = useState<{
    state: 'idle' | 'running' | 'ok' | 'error';
    message?: string;
  }>({ state: 'idle' });
  const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;
  const canCapture = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);

  const httpBase = useMemo(() => {
    const base = getBasePath();
    return `${window.location.origin}${base}`;
  }, []);

  const detected = useMemo<'windows' | 'macos' | 'linux'>(() => {
    const ua = navigator.userAgent;
    if (/Windows/i.test(ua)) return 'windows';
    if (/Mac OS X|Macintosh|iPhone|iPad/i.test(ua)) return 'macos';
    return 'linux';
  }, []);

  useEffect(() => {
    setActivePlatform(detected);
    setDeskIdInput(localDeskId);
  }, [detected, localDeskId]);

  useEffect(() => {
    if (unattendedConfig?.alias) setAliasInput(unattendedConfig.alias);
  }, [unattendedConfig?.alias]);

  const loadManifest = useCallback(async () => {
    setLoading(true);
    const query = new URLSearchParams();
    if (deskIdInput.trim()) query.set('id', deskIdInput.replace(/\D/g, ''));
    if (pinInput.trim()) query.set('pin', pinInput.trim());
    if (aliasInput.trim()) query.set('alias', aliasInput.trim());
    try {
      const res = await fetch(apiUrl(`/api/agent/manifest?${query.toString()}`));
      if (!res.ok) throw new Error(`Manifest failed (${res.status})`);
      const data = (await res.json()) as Manifest;
      setManifest(data);
    } catch {
      setManifest(buildFallbackManifest(httpBase, relayWsUrl, deskIdInput, pinInput, aliasInput));
    } finally {
      setLoading(false);
    }
  }, [httpBase, relayWsUrl, deskIdInput, pinInput, aliasInput]);

  useEffect(() => {
    // Debounced: the installer URLs follow the Desk ID / PIN fields, but there
    // is no reason to hit the relay on every keystroke.
    const timer = window.setTimeout(() => loadManifest(), 350);
    return () => window.clearTimeout(timer);
  }, [loadManifest]);

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((k) => (k === key ? null : k)), 1800);
      onNotify('Copied to clipboard', undefined, 'success');
    } catch {
      onNotify('Copy blocked by browser', 'Select the text and copy manually.', 'warning');
    }
  };

  const platform = manifest?.platforms.find((p) => p.id === activePlatform);
  const liveAgents = onlinePeers.filter((p) => p.role === 'agent');
  const meta = PLATFORM_META[activePlatform];
  const PlatformIcon = meta.icon;

  const faqs = [
    {
      q: 'Why did connecting to another Desk ID look like a screen-share call?',
      a: 'Because the other side was still a browser tab. A browser can only share pixels through getDisplayMedia(), which always opens the “Entire screen / Window / Tab” picker, shows the browser’s sharing bar, and stops the moment that tab closes. There is no way for a webpage to control the OS itself. Installation of the agent fixes both problems: the agent captures the real desktop and injects real mouse/keyboard events, with no picker and no tab.',
    },
    {
      q: 'Does the target PC need someone to click “Accept” every time?',
      a: 'No. With a PIN set, the agent authorises the connection automatically — that is unattended access, exactly like LogMeIn / HopToDesk. The PIN is verified on the relay with scrypt hashing before the screen stream starts.',
    },
    {
      q: 'What about macOS permissions?',
      a: 'macOS requires the Python runtime used by the agent to be enabled in System Settings → Privacy & Security → Screen Recording and Accessibility. Grant it once; the LaunchAgent keeps working after reboots.',
    },
    {
      q: 'Will my camera project at the root domain break?',
      a: `No. SwiftDesk stays isolated under ${branding.publicDomain || 'https://balasoftware.in/swiftdesk'}, its own /ws endpoint and its own port. The agent connects outbound only — no router port forwarding, no inbound firewall rule.`,
    },
    {
      q: 'What network path does the agent use?',
      a: `Installed agents connect outbound over WSS to ${relayWsUrl || 'the SwiftDesk relay'} and stream JPEG frames + input events. Works behind NAT, CGNAT, office firewalls and mobile hotspots.`,
    },
    {
      q: 'How do I remove it?',
      a: 'Linux: sudo bash install-linux.sh --uninstall · macOS: bash install-macos.command --uninstall · Windows: run the installer with -Uninstall. All paths also remove the auto-start entry.',
    },
  ];

  const testCapture = async () => {
    setCaptureTest({ state: 'running' });
    if (!window.isSecureContext) {
      setCaptureTest({
        state: 'error',
        message: 'This page is not a secure context (HTTPS/localhost), so screen capture is blocked.',
      });
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setCaptureTest({
        state: 'error',
        message: isEmbedded
          ? 'Blocked: the page is embedded in a frame that does not allow "display-capture". Open SwiftDesk in its own tab.'
          : 'getDisplayMedia is not available in this browser. Use Chrome, Edge or Safari on HTTPS.',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      stream.getTracks().forEach((track) => track.stop());
      setCaptureTest({
        state: 'ok',
        message: 'Screen capture works here. A browser session can stream, but real control still needs the agent.',
      });
    } catch (err: any) {
      setCaptureTest({
        state: 'error',
        message: `${err?.name || 'CaptureError'}: ${err?.message || 'capture was blocked or cancelled'}`,
      });
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Hero */}
        <div className="relative overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-white via-white to-brand-50/60 dark:from-[#131823] dark:via-[#131823] dark:to-brand-500/10 p-6 sm:p-8">
          <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-brand-500/10 blur-3xl" />
          <div className="relative flex flex-col lg:flex-row lg:items-center gap-6">
            <div className="flex-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                <BadgeCheck className="w-3.5 h-3.5" />
                <span>Unattended access · v{manifest?.version || '2.0.0'}</span>
              </div>
              <h1 className="mt-3 text-2xl sm:text-[28px] font-extrabold text-slate-900 dark:text-white leading-tight">
                Install once. Connect any time.
              </h1>
              <p className="mt-2 text-[13px] text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                Get the real remote desktop — not a browser screen-share. Install the SwiftDesk
                agent on Windows, macOS or Ubuntu and control that machine by Desk ID from any
                browser, tablet or phone. No picker, no “sharing tab” bar, no one needed at the
                other end.
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-[11px] font-semibold">
                {[
                  ['Real OS control', KeyRound],
                  ['Survives reboot', RefreshCw],
                  ['NAT friendly', Wifi],
                  ['End-to-end WSS', ShieldCheck],
                ].map(([label, Icon]) => {
                  const I = Icon as React.FC<{ className?: string }>;
                  return (
                    <span
                      key={label as string}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-200"
                    >
                      <I className="w-3.5 h-3.5 text-brand-500" />
                      {label as string}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Config card */}
            <div className="w-full lg:w-[320px] shrink-0 rounded-2xl bg-white/90 dark:bg-[#0d1119]/90 border border-slate-200 dark:border-slate-800 shadow-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Bake-in your details
                </span>
                <button
                  onClick={loadManifest}
                  className="p-1 rounded-lg text-slate-400 hover:text-brand-500 hover:bg-slate-100 dark:hover:bg-white/5"
                  title="Refresh installers"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <label className="block">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                  Desk ID to assign
                </span>
                <input
                  value={deskIdInput}
                  onChange={(e) => setDeskIdInput(e.target.value.replace(/[^\d\s]/g, '').slice(0, 11))}
                  placeholder="9-digit ID (auto-generated if blank)"
                  className="mt-1 w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#151b27] border border-slate-200 dark:border-slate-700 font-mono text-[12.5px] text-slate-900 dark:text-white outline-none focus:border-brand-500"
                />
              </label>
              <label className="block">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                  Access PIN
                </span>
                <input
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.slice(0, 32))}
                  placeholder="e.g. 4821 (blank = random)"
                  className="mt-1 w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#151b27] border border-slate-200 dark:border-slate-700 font-mono text-[12.5px] text-slate-900 dark:text-white outline-none focus:border-brand-500"
                />
              </label>
              <label className="block">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                  Alias (optional)
                </span>
                <input
                  value={aliasInput}
                  onChange={(e) => setAliasInput(e.target.value.slice(0, 40))}
                  placeholder="office-pc@sd"
                  className="mt-1 w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#151b27] border border-slate-200 dark:border-slate-700 font-mono text-[12.5px] text-slate-900 dark:text-white outline-none focus:border-brand-500"
                />
              </label>
              <button
                onClick={onOpenUnattended}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold"
              >
                <Lock className="w-3.5 h-3.5" />
                Manage browser-desk PIN / auto privacy
              </button>
              <p className="text-[10px] text-slate-400 leading-snug">
                These values are embedded in the installer you download. Change them here before
                downloading — nothing is stored on the server.
              </p>
            </div>
          </div>
        </div>

        {/* Platform tabs */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] overflow-hidden shadow-card">
          <div className="flex flex-wrap items-center gap-1 p-2 border-b border-slate-100 dark:border-slate-800">
            {(Object.keys(PLATFORM_META) as Array<'windows' | 'macos' | 'linux'>).map((id) => {
              const Icon = PLATFORM_META[id].icon;
              const isActive = activePlatform === id;
              return (
                <button
                  key={id}
                  onClick={() => setActivePlatform(id)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-brand-500 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{id === 'macos' ? 'macOS' : id === 'linux' ? 'Linux / Ubuntu' : 'Windows'}</span>
                  {detected === id && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                        isActive ? 'bg-white/20' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      }`}
                    >
                      This device
                    </span>
                  )}
                </button>
              );
            })}
            <span className="ml-auto hidden sm:flex items-center gap-1.5 px-2 text-[10.5px] text-slate-400">
              <Globe className="w-3 h-3" />
              {httpBase.replace(/^https?:\/\//, '')}
            </span>
          </div>

          <div className="p-4 sm:p-6 grid lg:grid-cols-[1.15fr_1fr] gap-6">
            <div className="min-w-0">
              <div className="flex items-start gap-3">
                <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br border flex items-center justify-center shrink-0 ${meta.accent}`}>
                  <PlatformIcon className="w-6 h-6 text-slate-800 dark:text-white" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {platform?.label || (activePlatform === 'macos' ? 'macOS 12+' : activePlatform === 'linux' ? 'Linux' : 'Windows 10 / 11')}
                  </h2>
                  <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">{meta.blurb}</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-400 font-semibold">Auto-start</div>
                  <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-100">
                    {platform?.autoStart || 'Service'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-400 font-semibold">Architecture</div>
                  <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-100">
                    {platform?.arch || 'x64'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-400 font-semibold">Package</div>
                  <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-100">
                    {platform ? formatBytes(platform.bytes) : '—'} script
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <a
                  href={platform?.downloadUrl || '#'}
                  download={platform?.filename}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  Download installer
                </a>
                <a
                  href={manifest?.portable.downloadUrl || apiUrl('/api/agent/source')}
                  download="swiftdesk_agent.py"
                  className="inline-flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-white/5 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-brand-500"
                >
                  <Cpu className="w-4 h-4 text-slate-400" />
                  Portable agent (.py)
                </a>
                <a
                  href={manifest?.portable.requirementsUrl || apiUrl('/api/agent/requirements')}
                  download="requirements.txt"
                  className="inline-flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-white/5 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-brand-500"
                >
                  requirements.txt
                </a>
              </div>

              <div className="mt-4 rounded-xl bg-[#0b0f17] border border-white/10 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
                  <span className="text-[10.5px] font-semibold text-slate-300 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-400" />
                    One-line install (Desk ID + PIN included)
                  </span>
                  <button
                    onClick={() => copy('cmd', platform?.command || '')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[10.5px] font-semibold text-slate-200"
                  >
                    {copied === 'cmd' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    Copy
                  </button>
                </div>
                <pre className="p-3 text-[11px] leading-relaxed text-emerald-300 font-mono overflow-x-auto whitespace-pre-wrap break-all">
{platform?.command || 'Loading installer…'}
                </pre>
              </div>

              {platform?.sha256 && (
                <button
                  onClick={() => copy('sha', platform.sha256)}
                  className="mt-2 inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-mono"
                  title="Copy SHA-256 checksum"
                >
                  <ShieldCheck className="w-3 h-3" />
                  sha256 {platform.sha256.slice(0, 24)}… {copied === 'sha' ? '✓' : ''}
                </button>
              )}
            </div>

            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                What happens on that machine
              </div>
              <ol className="mt-2.5 space-y-2.5">
                {meta.steps.map((step, i) => (
                  <li key={i} className="flex gap-2.5 text-[12px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    <span className="mt-0.5 w-5 h-5 rounded-full bg-brand-500/15 text-brand-600 dark:text-brand-300 text-[10.5px] font-bold flex items-center justify-center shrink-0">
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>

              <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/25 text-[11.5px] text-emerald-900 dark:text-emerald-200 flex gap-2">
                <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  Outbound-only WSS connection — no port forwarding, no inbound firewall rule, no
                  VPN. Perfect behind NAT and office networks.
                </span>
              </div>

              <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Relay:</span>{' '}
                <span className="font-mono break-all">{relayWsUrl || manifest?.server || '—'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Phones */}
        <div className="grid md:grid-cols-2 gap-4">
          {MOBILE.map((m) => {
            const Icon = m.icon;
            return (
              <div
                key={m.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4 shadow-card flex flex-col"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand-500/10 border border-brand-500/25 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-brand-500" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{m.label}</h3>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-[9.5px] font-bold whitespace-nowrap">
                        {m.status}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {m.detail}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    onClick={() => copy(`mobile-${m.id}`, window.location.href)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {copied === `mobile-${m.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy app link
                  </button>
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-[11.5px] font-bold"
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    Open
                  </a>
                </div>
                <p className="mt-2 text-[10.5px] text-slate-400 leading-snug">{m.native}</p>
              </div>
            );
          })}
        </div>

        {/* Live agents */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] shadow-card overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <Server className="w-4 h-4 text-brand-500" />
              Installed agents online now
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10px]">
                {liveAgents.length}
              </span>
            </div>
            <span className="text-[10.5px] text-slate-400 hidden sm:inline">
              These machines accept PIN-based unattended sessions
            </span>
          </div>
          {liveAgents.length === 0 ? (
            <div className="p-6 text-center">
              <div className="mx-auto w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/5 flex items-center justify-center">
                <Cpu className="w-5 h-5 text-slate-400" />
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                No native agents are online yet. Install one above — it will appear here within
                seconds and gain a permanent Desk ID.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {liveAgents.map((peer) => (
                <div key={peer.id} className="px-4 py-3 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center shrink-0">
                    <Monitor className="w-4 h-4 text-emerald-500" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {peer.name}
                      {peer.alias ? (
                        <span className="ml-1.5 font-mono font-normal text-slate-400">{peer.alias}</span>
                      ) : null}
                    </div>
                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono">
                      {formatDeskId(peer.id)} · {peer.osLabel} · {peer.monitors} display
                      {peer.monitors > 1 ? 's' : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => onConnect(peer.id, 'control')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-[11px] font-bold shrink-0"
                  >
                    Connect
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Why the old flow felt like a call */}
        <div className="rounded-2xl border border-amber-200 dark:border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/10 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <Info className="w-5 h-5 text-amber-500 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                Why the earlier “connect by ID” looked like a screen-share call
              </h3>
              <p className="mt-1 text-[12px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                A Desk ID connected to a browser tab can only stream through{' '}
                <code className="font-mono">getDisplayMedia()</code>. Chrome/Edge then forces the
                “Entire screen / Window / Tab” picker, draws the “sharing this tab” bar, letterboxes
                the whole monitor like a video call and blocks OS-level input. Installing this agent
                replaces that entire path: native screen capture + real input injection, so it
                behaves like HopToDesk / LogMeIn instead of a Meet screen share.
              </p>
            </div>
          </div>
        </div>

        {/* Diagnostics — why a session may show no screen */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] shadow-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <ScanLine className="w-4 h-4 text-brand-500" />
              Screen-capture diagnostics
            </div>
            <span className="text-[10.5px] text-slate-400">
              Run this on the machine you are sitting at
            </span>
          </div>

          <div className="mt-3 grid sm:grid-cols-3 gap-2 text-[11px]">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Secure context (HTTPS)</span>
              <span className={window.isSecureContext ? 'text-emerald-500 font-bold' : 'text-amber-500 font-bold'}>
                {window.isSecureContext ? 'yes' : 'no'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Embedded frame</span>
              <span className={isEmbedded ? 'text-amber-500 font-bold' : 'text-emerald-500 font-bold'}>
                {isEmbedded ? 'yes' : 'no'}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">getDisplayMedia</span>
              <span className={canCapture ? 'text-emerald-500 font-bold' : 'text-amber-500 font-bold'}>
                {canCapture ? 'available' : 'blocked'}
              </span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={testCapture}
              disabled={captureTest.state === 'running'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11.5px] font-bold disabled:opacity-60"
            >
              <ScanLine className="w-3.5 h-3.5" />
              {captureTest.state === 'running' ? 'Testing…' : 'Test screen capture'}
            </button>
            {isEmbedded && (
              <button
                onClick={() => window.open(window.location.href, '_blank', 'noopener')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-[11.5px] font-bold"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                Open in a new tab
              </button>
            )}
          </div>

          {captureTest.state !== 'idle' && captureTest.message && (
            <p
              className={`mt-2.5 text-[11.5px] leading-relaxed ${
                captureTest.state === 'ok'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : captureTest.state === 'error'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-400'
              }`}
            >
              {captureTest.message}
            </p>
          )}

          <p className="mt-2 text-[10.5px] text-slate-400 leading-relaxed">
            Browsers only allow screen capture from a top-level HTTPS page after a user click.
            Inside an embedded preview the permission is denied — that is why a browser session
            can look “blank”. An installed agent never uses this API: it captures the OS directly.
          </p>
        </div>

        {/* FAQ */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] shadow-card overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
            Setup &amp; security FAQ
          </div>
          {faqs.map((f, i) => (
            <div key={f.q} className="border-b border-slate-100 dark:border-slate-800 last:border-0">
              <button
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left"
              >
                <span className="text-[12px] font-semibold text-slate-800 dark:text-slate-100">{f.q}</span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                    openFaq === i ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {openFaq === i && (
                <p className="px-4 pb-3 -mt-1 text-[11.5px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {f.a}
                </p>
              )}
            </div>
          ))}
        </div>

        <p className="text-center text-[10.5px] text-slate-400 pb-4">
          {branding.appName} · {branding.companyName} · installers are generated live, version{' '}
          {manifest?.version || '2.0.0'}
        </p>
      </div>
    </div>
  );
};

function buildFallbackManifest(
  httpBase: string,
  wsUrl: string,
  deskId: string,
  pin: string,
  alias: string
): Manifest {
  const id = deskId.replace(/\D/g, '').slice(0, 9);
  const qs = new URLSearchParams();
  if (id) qs.set('id', id);
  if (pin.trim()) qs.set('pin', pin.trim());
  if (alias.trim()) qs.set('alias', alias.trim());
  const q = qs.toString() ? `?${qs.toString()}` : '';

  const platforms: PlatformEntry[] = [
    {
      id: 'windows',
      label: 'Windows 10 / 11',
      arch: 'x64 · ARM64',
      autoStart: 'Scheduled Task — at sign-in',
      filename: 'Install-SwiftDesk-Agent.ps1',
      downloadUrl: `${httpBase}/api/agent/installer/windows${q}`,
      command: `powershell -ExecutionPolicy Bypass -Command "iwr '${httpBase}/api/agent/installer/windows${q}' -OutFile $env:TEMP\\sd.ps1; & $env:TEMP\\sd.ps1"`,
      bytes: 0,
      sha256: '',
    },
    {
      id: 'macos',
      label: 'macOS 12+ (Intel & Apple Silicon)',
      arch: 'universal',
      autoStart: 'LaunchAgent — at login',
      filename: 'Install-SwiftDesk-Agent.command',
      downloadUrl: `${httpBase}/api/agent/installer/macos${q}`,
      command: `curl -fsSL "${httpBase}/api/agent/installer/macos${q}" -o ~/Desktop/Install-SwiftDesk-Agent.command && bash ~/Desktop/Install-SwiftDesk-Agent.command`,
      bytes: 0,
      sha256: '',
    },
    {
      id: 'linux',
      label: 'Linux · Ubuntu, Debian, Fedora, Arch',
      arch: 'x64 · ARM64',
      autoStart: 'systemd — at boot',
      filename: 'install-swiftdesk-agent.sh',
      downloadUrl: `${httpBase}/api/agent/installer/linux${q}`,
      command: `curl -fsSL "${httpBase}/api/agent/installer/linux${q}" | sudo bash -s --`,
      bytes: 0,
      sha256: '',
    },
  ];

  return {
    version: '2.0.0',
    server: wsUrl,
    httpBase,
    platforms,
    portable: {
      filename: 'swiftdesk_agent.py',
      downloadUrl: `${httpBase}/api/agent/source`,
      requirementsUrl: `${httpBase}/api/agent/requirements`,
      bytes: 0,
      sha256: '',
    },
  };
}
