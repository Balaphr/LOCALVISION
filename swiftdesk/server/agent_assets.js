import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

/**
 * Serves the real SwiftDesk agent + per-OS installers from `swiftdesk/agent`.
 * Placeholders are filled in per request so a download always points at the
 * relay and Desk ID the operator is looking at.
 */
const __filename = fileURLToPath(import.meta.url);
const AGENT_DIR = path.join(path.dirname(__filename), '..', 'agent');

export const AGENT_VERSION = '2.0.0';

const PLATFORMS = {
  windows: {
    file: 'install-windows.ps1',
    filename: 'Install-SwiftDesk-Agent.ps1',
    contentType: 'text/plain; charset=utf-8',
    label: 'Windows 10 / 11',
    arch: 'x64 · ARM64',
    autoStart: 'Scheduled Task — starts at every sign-in',
    command: (base, q) =>
      `powershell -ExecutionPolicy Bypass -Command "iwr '${base}/api/agent/installer/windows${q}' -OutFile $env:TEMP\\sd.ps1; & $env:TEMP\\sd.ps1"`,
  },
  macos: {
    file: 'install-macos.command',
    filename: 'Install-SwiftDesk-Agent.command',
    contentType: 'text/x-shellscript; charset=utf-8',
    label: 'macOS 12+ (Intel & Apple Silicon)',
    arch: 'universal',
    autoStart: 'LaunchAgent — starts at login',
    command: (base, q) =>
      `curl -fsSL "${base}/api/agent/installer/macos${q}" -o ~/Desktop/Install-SwiftDesk-Agent.command && bash ~/Desktop/Install-SwiftDesk-Agent.command`,
  },
  linux: {
    file: 'install-linux.sh',
    filename: 'install-swiftdesk-agent.sh',
    contentType: 'text/x-shellscript; charset=utf-8',
    label: 'Linux · Ubuntu, Debian, Fedora, Arch',
    arch: 'x64 · ARM64',
    autoStart: 'systemd service — starts on boot',
    command: (base, q) => `curl -fsSL "${base}/api/agent/installer/linux${q}" | sudo bash -s --`,
  },
};

function safeRead(file) {
  try {
    return fs.readFileSync(path.join(AGENT_DIR, file), 'utf8');
  } catch {
    return '';
  }
}

function digits(value) {
  return String(value || '').replace(/\D/g, '').slice(0, 9);
}

function shellSafe(value) {
  // Values are injected inside quoted strings in bash, JSON and PowerShell.
  // Whitelist the characters aliases/PINs actually need so no dialect can be
  // broken out of (no quotes, backslashes, $, backticks, semicolons or pipes).
  return String(value || '')
    .replace(/[^A-Za-z0-9@._:\- ]/g, '')
    .trim()
    .slice(0, 120);
}

export function agentSource() {
  return safeRead('swiftdesk_agent.py');
}

export function agentRequirements() {
  return (
    safeRead('requirements.txt') ||
    'websockets>=12.0\nmss>=9.0.1\npillow>=10.0.0\npyautogui>=0.9.54\npyperclip>=1.8.2\n'
  );
}

export function readInstaller(platform) {
  const meta = PLATFORMS[platform];
  if (!meta) return null;
  const body = safeRead(meta.file);
  if (!body) return null;
  return { meta, body };
}

export function buildInstaller(platform, { wsUrl, httpBase, deskId, pin, alias }) {
  const entry = readInstaller(platform);
  if (!entry) return null;

  const id = digits(deskId);
  const safePin = shellSafe(pin);
  const safeAlias = shellSafe(alias);
  const installerQuery = new URLSearchParams();
  if (id) installerQuery.set('id', id);
  if (safePin) installerQuery.set('pin', safePin);
  if (safeAlias) installerQuery.set('alias', safeAlias);
  const installerUrl = `${httpBase}/api/agent/installer/${platform}${
    installerQuery.toString() ? `?${installerQuery.toString()}` : ''
  }`;

  const replaced = entry.body
    .replaceAll('__SWIFTDESK_SERVER__', wsUrl)
    .replaceAll('__SWIFTDESK_HTTP__', httpBase)
    .replaceAll('__AGENT_URL__', `${httpBase}/api/agent/source`)
    .replaceAll('__REQUIREMENTS_URL__', `${httpBase}/api/agent/requirements`)
    .replaceAll('__INSTALLER_PUBLIC_URL__', installerUrl)
    .replaceAll('__SWIFTDESK_DESK_ID__', id)
    .replaceAll('__SWIFTDESK_PIN__', safePin)
    .replaceAll('__SWIFTDESK_ALIAS__', safeAlias);

  return {
    filename: entry.meta.filename,
    contentType: entry.meta.contentType,
    body: replaced,
  };
}

function fileStats(file) {
  try {
    const full = path.join(AGENT_DIR, file);
    const stat = fs.statSync(full);
    const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    return { bytes: stat.size, sha256: hash };
  } catch {
    return { bytes: 0, sha256: '' };
  }
}

export function buildManifest({ wsUrl, httpBase, deskId, pin, alias }) {
  const id = digits(deskId);
  const safePin = shellSafe(pin);
  const queryBits = [];
  if (id) queryBits.push(`id=${id}`);
  if (safePin) queryBits.push(`pin=${encodeURIComponent(safePin)}`);
  if (alias) queryBits.push(`alias=${encodeURIComponent(shellSafe(alias))}`);
  const q = queryBits.length ? `?${queryBits.join('&')}` : '';

  const platforms = Object.entries(PLATFORMS).map(([key, meta]) => {
    const stats = fileStats(meta.file);
    return {
      id: key,
      label: meta.label,
      arch: meta.arch,
      autoStart: meta.autoStart,
      filename: meta.filename,
      downloadUrl: `${httpBase}/api/agent/installer/${key}${q}`,
      command: meta.command(httpBase, q),
      bytes: stats.bytes,
      sha256: stats.sha256,
    };
  });

  const sourceStats = fileStats('swiftdesk_agent.py');
  return {
    version: AGENT_VERSION,
    server: wsUrl,
    httpBase,
    deskId: id,
    platforms,
    portable: {
      filename: 'swiftdesk_agent.py',
      downloadUrl: `${httpBase}/api/agent/source`,
      requirementsUrl: `${httpBase}/api/agent/requirements`,
      bytes: sourceStats.bytes,
      sha256: sourceStats.sha256,
    },
  };
}
