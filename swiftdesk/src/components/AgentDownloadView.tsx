import React, { useState } from 'react';
import {
  Download,
  Terminal,
  Copy,
  Check,
  ShieldCheck,
  Monitor,
  KeyRound,
  EyeOff,
  Cpu,
  Server,
  Laptop,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { LangCode, OnlinePeer } from '../types';
import { formatDeskId } from '../lib/format';
import { apiUrl, wsEndpointUrl } from '../lib/basePath';
import { t } from '../lib/i18n';

interface AgentDownloadViewProps {
  relayWsUrl: string;
  onlinePeers: OnlinePeer[];
  lang: LangCode;
  onConnect: (target: string, mode: 'control' | 'screen_only' | 'file_transfer') => void;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const NGINX_SNIPPET = `# SAFE ADD-ON inside your existing balasoftware.in HTTPS server { ... } block
# Your existing camera project at '/' stays 100% UNTOUCHED!

location = /swiftdesk { return 301 /swiftdesk/; }

location = /swiftdesk/ws {
    proxy_pass http://127.0.0.1:3045/swiftdesk/ws;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 86400s;
    proxy_buffering off;
}

location ^~ /swiftdesk/ {
    proxy_pass http://127.0.0.1:3045/swiftdesk/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 0;
    proxy_request_buffering off;
    proxy_buffering off;
}`;

const APACHE_SNIPPET = `# SAFE ADD-ON inside your balasoftware.in <VirtualHost *:443> block
# Run once: sudo a2enmod proxy proxy_http proxy_wstunnel rewrite headers

RedirectMatch 301 ^/swiftdesk$ /swiftdesk/
ProxyPass        /swiftdesk/ws ws://127.0.0.1:3045/swiftdesk/ws
ProxyPassReverse /swiftdesk/ws ws://127.0.0.1:3045/swiftdesk/ws
ProxyPass        /swiftdesk/ http://127.0.0.1:3045/swiftdesk/
ProxyPassReverse /swiftdesk/ http://127.0.0.1:3045/swiftdesk/`;

export const AgentDownloadView: React.FC<AgentDownloadViewProps> = ({
  relayWsUrl,
  onlinePeers,
  lang,
  onConnect,
  onNotify,
}) => {
  const [hubTab, setHubTab] = useState<'deploy' | 'agent' | 'electron'>('deploy');
  const [osTab, setOsTab] = useState<'windows' | 'macos' | 'linux'>('windows');
  const [serverTarget, setServerTarget] = useState<'prod' | 'current'>('prod');
  const [proxyTab, setProxyTab] = useState<'nginx' | 'apache'>('nginx');
  const [customPin, setCustomPin] = useState('my-secret-pin');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const currentWsUrl = relayWsUrl || wsEndpointUrl();
  const prodWsUrl = 'wss://balasoftware.in/swiftdesk/ws';
  const chosenWs = serverTarget === 'prod' ? prodWsUrl : currentWsUrl;

  const liveAgents = onlinePeers.filter((p) => p.role === 'agent');

  const commands = {
    windows: `pip install websockets mss pillow pyautogui\npython swiftdesk_agent.py --server "${chosenWs}" --password "${customPin}"`,
    macos: `python3 -m pip install websockets mss pillow pyautogui\npython3 swiftdesk_agent.py --server "${chosenWs}" --password "${customPin}"`,
    linux: `python3 -m pip install websockets mss pillow pyautogui\npython3 swiftdesk_agent.py --server "${chosenWs}" --password "${customPin}"`,
  };

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(`${label} copied`, undefined, 'success');
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Download className="w-5 h-5 text-brand-500" />
            <span>{t(lang, 'agentTitle')}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t(lang, 'agentSub')}
          </p>
        </div>

        {/* Sub-hub Switcher */}
        <div className="flex items-center gap-1.5 flex-wrap border-b border-slate-200 dark:border-slate-800 pb-2">
          {(
            [
              ['deploy', 'Deploy: balasoftware.in/swiftdesk', Server],
              ['agent', `Python OS Agent (${liveAgents.length} live)`, Terminal],
              ['electron', 'Electron Desktop App (.exe / .dmg)', Laptop],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setHubTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                hubTab === id
                  ? 'bg-brand-500 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* TAB 1: SAFE ZERO-BREAK DEPLOYMENT FOR https://balasoftware.in/swiftdesk */}
        {hubTab === 'deploy' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex items-start gap-3 text-xs text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              <div className="leading-relaxed">
                <strong>Camera Project Safety Guaranteed:</strong> SwiftDesk is built with relative asset paths (<code className="font-mono">base: &apos;./&apos;</code>), isolated Express subpath mount (<code className="font-mono">/swiftdesk</code>), isolated WebSocket (<code className="font-mono">/swiftdesk/ws</code>), isolated folder (<code className="font-mono">/opt/swiftdesk</code>), and isolated localhost port (<code className="font-mono">127.0.0.1:3045</code>). Your existing camera project at <code className="font-mono">https://balasoftware.in/</code> is <strong>never modified or broken</strong>!
              </div>
            </div>

            {/* Download Config Files Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <a
                href={apiUrl('/api/deploy/nginx')}
                download="nginx-swiftdesk.conf"
                className="flex items-center justify-center gap-1.5 p-3 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 hover:border-brand-500 font-semibold text-slate-800 dark:text-slate-100 shadow-card"
              >
                <Download className="w-3.5 h-3.5 text-brand-500" />
                <span>nginx-swiftdesk.conf</span>
              </a>
              <a
                href={apiUrl('/api/deploy/apache')}
                download="apache-swiftdesk.conf"
                className="flex items-center justify-center gap-1.5 p-3 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 hover:border-brand-500 font-semibold text-slate-800 dark:text-slate-100 shadow-card"
              >
                <Download className="w-3.5 h-3.5 text-brand-500" />
                <span>apache-swiftdesk.conf</span>
              </a>
              <a
                href={apiUrl('/api/deploy/pm2')}
                download="ecosystem.config.cjs"
                className="flex items-center justify-center gap-1.5 p-3 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 hover:border-brand-500 font-semibold text-slate-800 dark:text-slate-100 shadow-card"
              >
                <Download className="w-3.5 h-3.5 text-brand-500" />
                <span>ecosystem.config.cjs</span>
              </a>
              <a
                href={apiUrl('/api/deploy/coturn')}
                download="turnserver.conf"
                className="flex items-center justify-center gap-1.5 p-3 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 hover:border-brand-500 font-semibold text-slate-800 dark:text-slate-100 shadow-card"
              >
                <Download className="w-3.5 h-3.5 text-brand-500" />
                <span>turnserver.conf</span>
              </a>
            </div>

            {/* Step 1: Upload & Run on Port 3045 */}
            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-900 dark:text-white">
                  Step 1 — Start SwiftDesk in isolated folder <code className="font-mono">/opt/swiftdesk</code> (port 3045)
                </span>
                <button
                  onClick={() =>
                    copyText(
                      'step1',
                      `sudo mkdir -p /opt/swiftdesk && sudo tar -xzf swiftdesk-balasoftware-deploy.tar.gz -C /opt/swiftdesk\ncd /opt/swiftdesk && npm ci --omit=dev && pm2 start deploy/ecosystem.config.cjs && pm2 save`,
                      'Install command'
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200"
                >
                  {copiedKey === 'step1' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
              </div>
              <pre className="p-4 bg-[#0b0f17] font-mono text-xs text-emerald-300 overflow-x-auto leading-relaxed">
{`# Upload swiftdesk-balasoftware-deploy.tar.gz to your VPS, then run:
sudo mkdir -p /opt/swiftdesk
sudo tar -xzf swiftdesk-balasoftware-deploy.tar.gz -C /opt/swiftdesk
cd /opt/swiftdesk
bash deploy/install-on-vps.sh

# Verify SwiftDesk responds locally WITHOUT touching camera app:
curl -s http://127.0.0.1:3045/swiftdesk/api/health`}
              </pre>
            </div>

            {/* Step 2: Nginx or Apache block */}
            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-900 dark:text-white mr-2">
                    Step 2 — Add subpath proxy rule:
                  </span>
                  {(['nginx', 'apache'] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => setProxyTab(p)}
                      className={`px-2.5 py-1 rounded-lg font-semibold uppercase text-[11px] ${
                        proxyTab === p
                          ? 'bg-brand-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() =>
                    copyText(
                      'proxy',
                      proxyTab === 'nginx' ? NGINX_SNIPPET : APACHE_SNIPPET,
                      `${proxyTab.toUpperCase()} config`
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200"
                >
                  {copiedKey === 'proxy' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
              </div>
              <pre className="p-4 bg-[#0b0f17] font-mono text-[11.5px] text-sky-300 overflow-x-auto leading-relaxed">
                {proxyTab === 'nginx' ? NGINX_SNIPPET : APACHE_SNIPPET}
              </pre>
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                {proxyTab === 'nginx'
                  ? 'Test safely before reload: sudo nginx -t && sudo systemctl reload nginx'
                  : 'Test safely before reload: sudo apache2ctl configtest && sudo systemctl reload apache2'}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-[11.5px] text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
              <span>
                <strong>Security checklist after deploy:</strong> Sign in with <code className="font-mono">admin@balasoftware.in</code> / <code className="font-mono">admin1234</code>, change your password, and optionally turn ON <strong>Require Login</strong> in <em>Settings → Accounts &amp; Auth</em>.
              </span>
            </div>
          </div>
        )}

        {/* TAB 2: PYTHON OS COMPANION AGENT */}
        {hubTab === 'agent' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-500 font-medium">Target relay:</span>
                <button
                  onClick={() => setServerTarget('prod')}
                  className={`px-3 py-1.5 rounded-lg font-semibold ${
                    serverTarget === 'prod'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  balasoftware.in/swiftdesk
                </button>
                <button
                  onClick={() => setServerTarget('current')}
                  className={`px-3 py-1.5 rounded-lg font-semibold ${
                    serverTarget === 'current'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Current Preview URL
                </button>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={apiUrl(`/api/agent/download${serverTarget === 'prod' ? '?target=prod' : ''}`)}
                  download="swiftdesk_agent.py"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  <span>Download swiftdesk_agent.py</span>
                </a>
                <a
                  href={apiUrl('/api/agent/requirements')}
                  download="requirements.txt"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  requirements.txt
                </a>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { icon: Monitor, title: 'Full OS Control', desc: 'Real clicks, drags, scroll & typing via pyautogui' },
                { icon: KeyRound, title: 'Unattended Daemon', desc: 'Persistent 9-digit ID + scrypt password check' },
                { icon: EyeOff, title: 'Privacy Curtain', desc: 'Fullscreen blackout shield (ESC / Ctrl+Alt+P)' },
                { icon: Cpu, title: 'Multi-Monitor Fast', desc: 'Native mss capture with dynamic JPEG quality' },
              ].map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="p-4 rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card"
                  >
                    <Icon className="w-5 h-5 text-brand-500 mb-2" />
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{f.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{f.desc}</div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {(['windows', 'macos', 'linux'] as const).map((os) => (
                    <button
                      key={os}
                      onClick={() => setOsTab(os)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                        osTab === os
                          ? 'bg-brand-500 text-white'
                          : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {os === 'macos' ? 'macOS' : os}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400">Agent PIN:</span>
                  <input
                    value={customPin}
                    onChange={(e) => setCustomPin(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-white w-36"
                  />
                </div>
              </div>

              <div className="p-4 bg-[#0b0f17] text-slate-100 space-y-3">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-mono truncate">
                    <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    {chosenWs}
                  </span>
                  <button
                    onClick={() => copyText('agentcmd', commands[osTab], 'Agent command')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold shrink-0"
                  >
                    {copiedKey === 'agentcmd' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    Copy
                  </button>
                </div>
                <pre className="p-3.5 rounded-xl bg-black/50 border border-white/10 font-mono text-xs text-emerald-300 overflow-x-auto leading-relaxed">
                  {commands[osTab]}
                </pre>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>Connected Native OS Agents ({liveAgents.length})</span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">Auto-updates via WSS</span>
              </div>
              {liveAgents.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  No native agents online yet. Run <code className="font-mono">swiftdesk_agent.py</code> on any PC and it appears here instantly!
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {liveAgents.map((ag) => (
                    <div
                      key={ag.id}
                      className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">{ag.name}</div>
                        <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                          {formatDeskId(ag.id)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ag.osLabel} · {ag.monitors} monitor(s)
                        </div>
                      </div>
                      <button
                        onClick={() => onConnect(ag.id, 'control')}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        Control
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: ELECTRON DESKTOP APP */}
        {hubTab === 'electron' && (
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-5 space-y-4 text-xs">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Package SwiftDesk as a Native Windows (.exe) / macOS (.dmg) / Linux (.AppImage) App
              </h2>
              <p className="text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                A complete Electron wrapper is already included inside the <code className="font-mono">/desktop</code> folder of your project archive! It opens <code className="font-mono">https://balasoftware.in/swiftdesk/</code> in a frameless native desktop window with system tray minimize, auto-approved screen capture picker (<code className="font-mono">desktopCapturer</code>), and desktop notifications.
              </p>
            </div>
            <pre className="p-4 rounded-xl bg-[#0b0f17] font-mono text-xs text-emerald-300 overflow-x-auto leading-relaxed">
{`cd swiftdesk/desktop
npm install

# Run desktop app in dev mode:
npm start

# Build Windows installer (.exe):
npm run build:win

# Build macOS installer (.dmg):
npm run build:mac

# Build Linux AppImage:
npm run build:linux`}
            </pre>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                ['System Tray Ready', 'Keep SwiftDesk running quietly in the Windows/macOS tray for quick access.'],
                ['Native Screen Picker', 'Built-in Electron setDisplayMediaRequestHandler for seamless screen sharing.'],
                ['Custom URL Env', 'Defaults to https://balasoftware.in/swiftdesk/ — override with SWIFTDESK_URL.'],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
                >
                  <div className="font-bold text-slate-900 dark:text-white">{title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{desc}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
