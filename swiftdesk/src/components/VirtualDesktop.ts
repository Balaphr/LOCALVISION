import type { DemoMachine, RemoteFileEntry } from '../types';
import { formatBytes } from '../lib/format';

export interface VirtualWindow {
  id: 'terminal' | 'monitor' | 'files' | 'editor' | 'info' | 'logs';
  title: string;
  monitor: 1 | 2;
  x: number;
  y: number;
  w: number;
  h: number;
  open: boolean;
  minimized: boolean;
  z: number;
}

interface ClickRipple {
  x: number;
  y: number;
  t: number;
}

export interface VirtualDesktopCallbacks {
  onSaveFile?: (name: string, content: string) => void;
  onCreateFile?: (name: string, content: string) => void;
  onRequestFileContent?: (name: string) => Promise<string>;
  onOpenFileTransfer?: () => void;
  onNotify?: (msg: string) => void;
}

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

export class VirtualDesktopEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private machine: DemoMachine;
  private callbacks: VirtualDesktopCallbacks;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  // 60fps render throttle (matches canvas.captureStream(60) on the host path).
  private frameInterval = 1000 / 60;
  private tick = 0;
  private renderScale = 1;

  public currentMonitor: 1 | 2 = 1;
  public locked = false;
  public rebootingUntil = 0;
  public showCadOverlay = false;
  public showRemoteCursor = true;
  public inputEnabled = true;

  private cursorX = LOGICAL_W * 0.52;
  private cursorY = LOGICAL_H * 0.46;
  private ripples: ClickRipple[] = [];

  private draggingWin: VirtualWindow | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private topZ = 10;
  private focusedWinId: VirtualWindow['id'] = 'terminal';

  private windows: VirtualWindow[];

  // App States
  private remoteFiles: RemoteFileEntry[] = [];
  private fileContents = new Map<string, string>();
  private selectedFileIndex = 0;

  private termLines: string[] = [];
  private termInput = '';
  private termHistory: string[] = [];
  private termHistIdx = -1;

  private editorFileName = 'deploy-notes.md';
  private editorContent =
    '# Q4 Release Notes\n\nWelcome! Click inside this editor and start typing.\nPress Ctrl+S to save directly to the remote server.\n\n- SwiftDesk Relay: ACTIVE (TLS 1.3)\n- Codec Engine: VP9 Ultra-Low Latency\n- Privacy Shield: READY\n';
  private editorDirty = false;
  private editorSavedAt = 0;

  // Live Telemetry series
  private cpuSeries: number[] = [];
  private memSeries: number[] = [];
  private netSeries: number[] = [];
  private liveLogs: string[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    machine: DemoMachine,
    callbacks: VirtualDesktopCallbacks = {}
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.machine = machine;
    this.callbacks = callbacks;

    this.applyScale(1);

    for (let i = 0; i < 48; i++) {
      this.cpuSeries.push(18 + Math.sin(i * 0.35) * 9 + Math.random() * 6);
      this.memSeries.push(42 + Math.cos(i * 0.2) * 4 + Math.random() * 2);
      this.netSeries.push(12 + Math.sin(i * 0.5) * 8 + Math.random() * 10);
    }

    const host = machine.name.toLowerCase();
    this.termLines = [
      `SwiftDesk Secure Shell — ${machine.osLabel}`,
      `Host: ${machine.name} (${machine.ip}) · Desk ID: ${machine.id}`,
      `Type "help" for commands, "ls" to list remote files, or "neofetch".`,
      '',
      `remote@${host}:~/Desktop$ uname -sr`,
      machine.os === 'macos' ? 'Darwin 24.2.0 arm64' : 'Linux 6.8.0-49-generic x86_64',
    ];

    this.liveLogs = [
      `[INFO] swiftdesk-daemon: E2EE session channel initialized (X25519 + AES-GCM)`,
      `[INFO] encoder: hardware VP9 pipeline warmed at 60Hz`,
      `[INFO] display-1: ${machine.resolution} active primary output`,
      `[INFO] display-2: 1920x1080 extended output ready`,
      `[OK]   unattended-guard: scrypt vault loaded · profile active`,
      `[INFO] relay-edge: ${machine.location}`,
    ];

    this.windows = [
      {
        id: 'terminal',
        title: `Terminal — remote@${host}:~/Desktop`,
        monitor: 1,
        x: 132,
        y: 66,
        w: 585,
        h: 368,
        open: true,
        minimized: false,
        z: 5,
      },
      {
        id: 'monitor',
        title: 'System Monitor — Live Resources',
        monitor: 1,
        x: 745,
        y: 88,
        w: 448,
        h: 332,
        open: true,
        minimized: false,
        z: 4,
      },
      {
        id: 'files',
        title: 'Files — /home/remote/Desktop',
        monitor: 1,
        x: 210,
        y: 268,
        w: 520,
        h: 345,
        open: false,
        minimized: false,
        z: 3,
      },
      {
        id: 'editor',
        title: 'Notes Editor — deploy-notes.md',
        monitor: 1,
        x: 420,
        y: 120,
        w: 560,
        h: 410,
        open: false,
        minimized: false,
        z: 2,
      },
      {
        id: 'info',
        title: `About ${machine.name}`,
        monitor: 1,
        x: 430,
        y: 155,
        w: 430,
        h: 315,
        open: false,
        minimized: false,
        z: 1,
      },
      {
        id: 'logs',
        title: 'Display 2 — Live Relay & Audit Stream',
        monitor: 2,
        x: 110,
        y: 78,
        w: 1060,
        h: 515,
        open: true,
        minimized: false,
        z: 6,
      },
    ];
  }

  public setQuality(mode: 'ultra_fast' | 'balanced' | 'best_quality' | 'auto') {
    if (mode === 'ultra_fast') {
      this.frameInterval = 1000 / 24;
      this.applyScale(0.75);
    } else if (mode === 'best_quality') {
      this.frameInterval = 1000 / 60;
      this.applyScale(1.25);
    } else {
      this.frameInterval = 1000 / 30;
      this.applyScale(1);
    }
  }

  private applyScale(scale: number) {
    this.renderScale = scale;
    this.canvas.width = Math.round(LOGICAL_W * scale);
    this.canvas.height = Math.round(LOGICAL_H * scale);
  }

  public setRemoteFiles(files: RemoteFileEntry[]) {
    this.remoteFiles = files;
    if (this.selectedFileIndex >= files.length) {
      this.selectedFileIndex = Math.max(0, files.length - 1);
    }
  }

  public setFileContent(name: string, content: string) {
    this.fileContents.set(name, content);
    if (this.editorFileName === name && !this.editorDirty) {
      this.editorContent = content;
    }
  }

  public pasteText(text: string) {
    if (!this.inputEnabled || this.locked || !text) return;
    if (this.focusedWinId === 'terminal') {
      this.termInput += text.replace(/[\r\n]+/g, ' ');
    } else if (this.focusedWinId === 'editor') {
      this.editorContent += text;
      this.editorDirty = true;
    } else {
      this.termInput += text.replace(/[\r\n]+/g, ' ');
      this.openWindow('terminal');
    }
  }

  public getSelectedText(): string {
    if (this.focusedWinId === 'editor') return this.editorContent;
    return this.termLines.slice(-6).join('\n');
  }

  public switchMonitor(mon: 1 | 2) {
    this.currentMonitor = mon;
    this.liveLogs.push(`[DISPLAY] Active viewport switched to Display ${mon}`);
    if (this.liveLogs.length > 26) this.liveLogs.shift();
  }

  public triggerLock() {
    this.locked = true;
    this.showCadOverlay = false;
  }

  public triggerReboot() {
    this.rebootingUntil = performance.now() + 3400;
    this.showCadOverlay = false;
    this.locked = false;
    this.liveLogs.push(`[SYS] Remote reboot completed cleanly`);
  }

  public triggerCtrlAltDel() {
    if (this.rebootingUntil > performance.now()) return;
    this.showCadOverlay = !this.showCadOverlay;
  }

  public openWindow(id: VirtualWindow['id']) {
    const win = this.windows.find((w) => w.id === id);
    if (!win) return;
    if (win.monitor !== this.currentMonitor) {
      this.currentMonitor = win.monitor;
    }
    win.open = true;
    win.minimized = false;
    win.z = ++this.topZ;
    this.focusedWinId = win.id;
  }

  public start() {
    if (this.rafId !== null) return;
    const loop = (now: number) => {
      this.rafId = requestAnimationFrame(loop);
      if (now - this.lastFrameTime < this.frameInterval) return;
      this.lastFrameTime = now;
      this.tick++;

      if (this.tick % 16 === 0) {
        const lastCpu = this.cpuSeries[this.cpuSeries.length - 1] ?? 22;
        const nextCpu = Math.max(6, Math.min(92, lastCpu + (Math.random() - 0.48) * 14));
        this.cpuSeries.push(nextCpu);
        this.cpuSeries.shift();

        const lastMem = this.memSeries[this.memSeries.length - 1] ?? 42;
        const nextMem = Math.max(25, Math.min(82, lastMem + (Math.random() - 0.5) * 3));
        this.memSeries.push(nextMem);
        this.memSeries.shift();

        const nextNet = Math.max(1.2, Math.min(68, 8 + Math.random() * 24));
        this.netSeries.push(nextNet);
        this.netSeries.shift();
      }

      if (this.tick % 90 === 0) {
        const ts = new Date().toTimeString().slice(0, 8);
        const rtt = 5 + Math.floor(Math.random() * 7);
        const fps = 58 + Math.floor(Math.random() * 3);
        this.liveLogs.push(
          `[${ts}] heartbeat: ok · rtt=${rtt}ms · encode=${fps}fps · pkt_loss=0.00%`
        );
        if (this.liveLogs.length > 26) this.liveLogs.shift();
      }

      this.render(now);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  // Normalized coordinates (0..1) from pointer events
  public handlePointerMove(nx: number, ny: number) {
    this.cursorX = Math.max(0, Math.min(LOGICAL_W, nx * LOGICAL_W));
    this.cursorY = Math.max(0, Math.min(LOGICAL_H, ny * LOGICAL_H));
    if (this.draggingWin && this.inputEnabled) {
      this.draggingWin.x = Math.max(
        -this.draggingWin.w + 100,
        Math.min(LOGICAL_W - 100, this.cursorX - this.dragOffsetX)
      );
      this.draggingWin.y = Math.max(32, Math.min(LOGICAL_H - 96, this.cursorY - this.dragOffsetY));
    }
  }

  public handlePointerDown(nx: number, ny: number) {
    const x = nx * LOGICAL_W;
    const y = ny * LOGICAL_H;
    this.cursorX = x;
    this.cursorY = y;
    this.ripples.push({ x, y, t: performance.now() });
    if (!this.inputEnabled) return;
    if (this.rebootingUntil > performance.now()) return;

    // Lock screen click to unlock
    if (this.locked) {
      if (x > 520 && x < 760 && y > 410 && y < 472) {
        this.locked = false;
      }
      return;
    }

    // Ctrl+Alt+Del overlay buttons
    if (this.showCadOverlay) {
      if (x > 490 && x < 790) {
        if (y > 260 && y < 306) {
          this.locked = true;
          this.showCadOverlay = false;
        } else if (y > 320 && y < 366) {
          this.openWindow('monitor');
          this.showCadOverlay = false;
        } else if (y > 380 && y < 426) {
          this.triggerReboot();
        } else if (y > 440 && y < 486) {
          this.showCadOverlay = false;
        }
      } else {
        this.showCadOverlay = false;
      }
      return;
    }

    // Bottom Dock clicks
    const dockItems = this.getDockRects();
    for (const item of dockItems) {
      if (x >= item.x && x <= item.x + item.w && y >= item.y && y <= item.y + item.h) {
        if (item.id === 'transfer') {
          this.callbacks.onOpenFileTransfer?.();
          return;
        }
        const win = this.windows.find((w) => w.id === item.id);
        if (win) {
          if (win.open && !win.minimized && this.focusedWinId === win.id) {
            win.minimized = true;
          } else {
            this.openWindow(win.id);
          }
        }
        return;
      }
    }

    // Check open windows top-to-bottom
    const visibleWins = this.windows
      .filter((w) => w.monitor === this.currentMonitor && w.open && !w.minimized)
      .sort((a, b) => b.z - a.z);

    for (const w of visibleWins) {
      if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) {
        w.z = ++this.topZ;
        this.focusedWinId = w.id;

        // Titlebar interactions
        if (y <= w.y + 36) {
          // Close dot
          if (Math.hypot(x - (w.x + 18), y - (w.y + 18)) <= 9) {
            w.open = false;
            return;
          }
          // Minimize dot
          if (Math.hypot(x - (w.x + 38), y - (w.y + 18)) <= 9) {
            w.minimized = true;
            return;
          }
          // Start dragging
          this.draggingWin = w;
          this.dragOffsetX = x - w.x;
          this.dragOffsetY = y - w.y;
          return;
        }

        // File manager row clicks
        if (w.id === 'files') {
          // Upload button inside file manager header
          if (x >= w.x + w.w - 118 && x <= w.x + w.w - 14 && y >= w.y + 44 && y <= w.y + 70) {
            this.callbacks.onOpenFileTransfer?.();
            return;
          }
          const listTop = w.y + 82;
          const rowH = 34;
          const idx = Math.floor((y - listTop) / rowH);
          if (idx >= 0 && idx < this.remoteFiles.length) {
            this.selectedFileIndex = idx;
            const entry = this.remoteFiles[idx];
            if (!entry.isDir) {
              this.openFileInEditor(entry.name);
            }
          }
        }

        // Editor save button click
        if (w.id === 'editor') {
          if (x >= w.x + w.w - 92 && x <= w.x + w.w - 14 && y >= w.y + 42 && y <= w.y + 68) {
            this.saveEditorFile();
          }
        }

        return;
      }
    }

    // Desktop icons (only on monitor 1)
    if (this.currentMonitor === 1) {
      const icons = this.getDesktopIcons();
      for (const ic of icons) {
        if (x >= ic.x && x <= ic.x + 84 && y >= ic.y && y <= ic.y + 84) {
          if (ic.id === 'transfer') {
            this.callbacks.onOpenFileTransfer?.();
          } else {
            this.openWindow(ic.id as VirtualWindow['id']);
          }
          return;
        }
      }
    }
  }

  public handlePointerUp() {
    this.draggingWin = null;
  }

  private async openFileInEditor(name: string) {
    this.editorFileName = name;
    this.editorDirty = false;
    const editorWin = this.windows.find((w) => w.id === 'editor');
    if (editorWin) editorWin.title = `Notes Editor — ${name}`;
    if (this.fileContents.has(name)) {
      this.editorContent = this.fileContents.get(name)!;
    } else if (this.callbacks.onRequestFileContent) {
      try {
        const text = await this.callbacks.onRequestFileContent(name);
        this.fileContents.set(name, text);
        this.editorContent = text;
      } catch {
        this.editorContent = `(Unable to preview binary file: ${name})`;
      }
    }
    this.openWindow('editor');
  }

  private saveEditorFile() {
    this.fileContents.set(this.editorFileName, this.editorContent);
    this.editorDirty = false;
    this.editorSavedAt = performance.now();
    this.callbacks.onSaveFile?.(this.editorFileName, this.editorContent);
  }

  public handleKeyDown(key: string, ctrlKey: boolean, metaKey: boolean) {
    if (!this.inputEnabled) return;
    if (this.rebootingUntil > performance.now()) return;

    if (this.locked) {
      if (key === 'Enter' || key === ' ') this.locked = false;
      return;
    }

    if (this.showCadOverlay) {
      if (key === 'Escape') this.showCadOverlay = false;
      return;
    }

    if ((ctrlKey || metaKey) && key.toLowerCase() === 's' && this.focusedWinId === 'editor') {
      this.saveEditorFile();
      return;
    }

    if (this.focusedWinId === 'terminal') {
      const termWin = this.windows.find((w) => w.id === 'terminal');
      if (!termWin?.open || termWin.minimized) return;

      if (key === 'Enter') {
        const cmd = this.termInput.trim();
        this.termInput = '';
        this.executeTerminalCommand(cmd);
      } else if (key === 'Backspace') {
        this.termInput = this.termInput.slice(0, -1);
      } else if (key === 'ArrowUp') {
        if (this.termHistory.length > 0) {
          this.termHistIdx = Math.min(this.termHistory.length - 1, this.termHistIdx + 1);
          this.termInput = this.termHistory[this.termHistory.length - 1 - this.termHistIdx] || '';
        }
      } else if (key === 'ArrowDown') {
        if (this.termHistIdx > 0) {
          this.termHistIdx--;
          this.termInput = this.termHistory[this.termHistory.length - 1 - this.termHistIdx] || '';
        } else {
          this.termHistIdx = -1;
          this.termInput = '';
        }
      } else if (ctrlKey && key.toLowerCase() === 'l') {
        this.termLines = [];
      } else if (key.length === 1 && !ctrlKey && !metaKey) {
        this.termInput += key;
      }
      return;
    }

    if (this.focusedWinId === 'editor') {
      const edWin = this.windows.find((w) => w.id === 'editor');
      if (!edWin?.open || edWin.minimized) return;
      if (key === 'Enter') {
        this.editorContent += '\n';
        this.editorDirty = true;
      } else if (key === 'Backspace') {
        this.editorContent = this.editorContent.slice(0, -1);
        this.editorDirty = true;
      } else if (key === 'Tab') {
        this.editorContent += '  ';
        this.editorDirty = true;
      } else if (key.length === 1 && !ctrlKey && !metaKey) {
        this.editorContent += key;
        this.editorDirty = true;
      }
    }
  }

  private async executeTerminalCommand(cmd: string) {
    const host = this.machine.name.toLowerCase();
    this.termLines.push(`remote@${host}:~/Desktop$ ${cmd}`);
    if (cmd) {
      this.termHistory.push(cmd);
      this.termHistIdx = -1;
    }

    const parts = cmd.split(/\s+/).filter(Boolean);
    const bin = (parts[0] || '').toLowerCase();
    const arg = parts.slice(1).join(' ');

    switch (bin) {
      case '':
        break;
      case 'help':
        this.termLines.push(
          'Available commands:',
          '  ls               List files in ~/Desktop (synced with File Transfer)',
          '  cat <file>       Read a remote file',
          '  touch <file>     Create a new remote file',
          '  edit <file>      Open file in Notes Editor',
          '  neofetch         Show system hardware summary',
          '  ping <host>      Simulate ultra-fast relay latency check',
          '  ip / ifconfig    Show network interfaces',
          '  uptime | date | whoami | hostname | pwd | uname -a',
          '  top              Open live System Monitor window',
          '  lock             Lock remote desktop session',
          '  clear            Clear terminal output'
        );
        break;
      case 'clear':
        this.termLines = [];
        return;
      case 'pwd':
        this.termLines.push('/home/remote/Desktop');
        break;
      case 'whoami':
        this.termLines.push('remote (sudo, swiftdesk-operator)');
        break;
      case 'hostname':
        this.termLines.push(this.machine.name);
        break;
      case 'date':
        this.termLines.push(new Date().toString());
        break;
      case 'uptime':
        this.termLines.push(' 16:42:08 up 14 days,  6:19,  1 user,  load average: 0.24, 0.19, 0.14');
        break;
      case 'uname':
        this.termLines.push(
          this.machine.os === 'macos'
            ? `Darwin ${this.machine.name} 24.2.0 arm64`
            : `Linux ${this.machine.name} 6.8.0-49-generic #49-Ubuntu SMP x86_64 GNU/Linux`
        );
        break;
      case 'ls':
        if (this.remoteFiles.length === 0) {
          this.termLines.push('(empty directory)');
        } else {
          for (const f of this.remoteFiles) {
            const tag = f.isDir ? 'DIR ' : 'FILE';
            const size = f.isDir ? '     -' : formatBytes(f.size).padStart(7);
            this.termLines.push(`  [${tag}] ${size}  ${f.name}`);
          }
        }
        break;
      case 'cat': {
        if (!arg) {
          this.termLines.push('usage: cat <filename>');
          break;
        }
        let content = this.fileContents.get(arg);
        if (content === undefined && this.callbacks.onRequestFileContent) {
          try {
            content = await this.callbacks.onRequestFileContent(arg);
            this.fileContents.set(arg, content);
          } catch {
            this.termLines.push(`cat: ${arg}: No such file`);
            break;
          }
        }
        if (content !== undefined) {
          const lines = content.split('\n').slice(0, 14);
          this.termLines.push(...lines);
        }
        break;
      }
      case 'touch': {
        if (!arg) {
          this.termLines.push('usage: touch <filename>');
          break;
        }
        const safe = arg.replace(/[^a-zA-Z0-9._-]/g, '_');
        this.callbacks.onCreateFile?.(safe, `Created via remote terminal on ${new Date().toISOString()}\n`);
        this.termLines.push(`Created ${safe} in ~/Desktop`);
        break;
      }
      case 'edit':
        if (!arg) {
          this.openWindow('editor');
        } else {
          this.openFileInEditor(arg);
        }
        break;
      case 'echo':
        this.termLines.push(arg);
        break;
      case 'top':
      case 'htop':
        this.openWindow('monitor');
        this.termLines.push('Launched System Monitor window.');
        break;
      case 'lock':
        this.triggerLock();
        break;
      case 'ip':
      case 'ifconfig':
        this.termLines.push(
          `eth0: UP  inet ${this.machine.ip}/24  mtu 1500`,
          `sd0:  UP  SwiftDesk Wire-Relay (TLS 1.3 · E2EE)  desk=${this.machine.id}`
        );
        break;
      case 'ping': {
        const target = arg || 'relay.swiftdesk.io';
        this.termLines.push(
          `PING ${target}: 56 data bytes`,
          `64 bytes from ${target}: icmp_seq=1 ttl=58 time=6.1 ms`,
          `64 bytes from ${target}: icmp_seq=2 ttl=58 time=5.8 ms`,
          `64 bytes from ${target}: icmp_seq=3 ttl=58 time=6.3 ms`,
          `--- 3 packets transmitted, 3 received, 0.0% packet loss ---`
        );
        break;
      }
      case 'neofetch':
        this.termLines.push(
          `   /\\  /\\    remote@${this.machine.name}`,
          `  /  \\/  \\   OS: ${this.machine.osLabel}`,
          `  \\  /\\  /   Desk ID: ${this.machine.id} (${this.machine.alias})`,
          `   \\/  \\/    CPU: ${this.machine.cpu}`,
          `  SwiftDesk  RAM: ${this.machine.ram} · GPU: ${this.machine.gpu}`,
          `             Res: ${this.machine.resolution} (${this.machine.monitors} Displays)`
        );
        break;
      default:
        this.termLines.push(`bash: ${bin}: command not found (try "help")`);
    }

    if (this.termLines.length > 80) {
      this.termLines = this.termLines.slice(-80);
    }
  }

  private getDesktopIcons() {
    return [
      { id: 'terminal', label: 'Terminal', color: '#1e293b', glyph: '>_', x: 24, y: 58 },
      { id: 'files', label: 'Files', color: '#2563eb', glyph: 'DIR', x: 24, y: 154 },
      { id: 'editor', label: 'Notes.md', color: '#f59e0b', glyph: 'TXT', x: 24, y: 250 },
      { id: 'monitor', label: 'Monitor', color: '#10b981', glyph: 'CPU', x: 24, y: 346 },
      { id: 'info', label: 'System Info', color: '#6366f1', glyph: 'SYS', x: 24, y: 442 },
      { id: 'transfer', label: 'Transfer', color: '#ef443b', glyph: '⇄', x: 24, y: 538 },
    ];
  }

  private getDockRects() {
    const items = [
      { id: 'terminal', label: 'Terminal', color: '#0f172a', glyph: '>_' },
      { id: 'files', label: 'Files', color: '#2563eb', glyph: 'F' },
      { id: 'editor', label: 'Editor', color: '#d97706', glyph: 'E' },
      { id: 'monitor', label: 'Monitor', color: '#059669', glyph: 'M' },
      { id: 'info', label: 'About', color: '#4f46e5', glyph: 'i' },
      { id: 'logs', label: 'Logs D2', color: '#0891b2', glyph: 'L' },
      { id: 'transfer', label: 'Files ⇄', color: '#ef443b', glyph: '⇄' },
    ];
    const size = 44;
    const gap = 10;
    const totalW = items.length * size + (items.length - 1) * gap;
    const startX = (LOGICAL_W - totalW) / 2;
    const y = LOGICAL_H - 58;
    return items.map((it, i) => ({
      ...it,
      x: startX + i * (size + gap),
      y,
      w: size,
      h: size,
    }));
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  private render(now: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.renderScale, this.renderScale);

    // Reboot animation screen
    if (this.rebootingUntil > now) {
      const rem = ((this.rebootingUntil - now) / 1000).toFixed(1);
      ctx.fillStyle = '#05070b';
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
      ctx.fillStyle = '#ef443b';
      ctx.font = '700 26px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Rebooting ${this.machine.name}...`, LOGICAL_W / 2, LOGICAL_H / 2 - 22);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px "JetBrains Mono", monospace';
      ctx.fillText(
        `SwiftDesk Unattended Daemon will auto-reconnect in ${rem}s`,
        LOGICAL_W / 2,
        LOGICAL_H / 2 + 16
      );
      const pct = 1 - (this.rebootingUntil - now) / 3400;
      ctx.fillStyle = '#1e293b';
      this.roundRect(LOGICAL_W / 2 - 160, LOGICAL_H / 2 + 44, 320, 6, 3);
      ctx.fill();
      ctx.fillStyle = '#ef443b';
      this.roundRect(LOGICAL_W / 2 - 160, LOGICAL_H / 2 + 44, 320 * Math.max(0.05, pct), 6, 3);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.restore();
      return;
    }

    // 1. Wallpaper gradient
    this.drawWallpaper();

    // 2. Top OS Menu Bar
    this.drawTopMenuBar();

    // 3. Desktop Icons on Monitor 1
    if (this.currentMonitor === 1) {
      this.drawDesktopIcons();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText('DISPLAY 2 · EXTENDED 1920×1080 @ 60Hz', 28, 56);
    }

    // 4. Open Windows sorted by z-index
    const visibleWins = this.windows
      .filter((w) => w.monitor === this.currentMonitor && w.open && !w.minimized)
      .sort((a, b) => a.z - b.z);
    for (const w of visibleWins) {
      this.drawWindow(w, now);
    }

    // 5. Bottom Dock
    this.drawDock();

    // 6. Lock screen overlay
    if (this.locked) {
      this.drawLockScreen();
    }

    // 7. Ctrl+Alt+Del overlay
    if (this.showCadOverlay) {
      this.drawCadOverlay();
    }

    // 8. Click Ripples
    this.ripples = this.ripples.filter((r) => now - r.t < 420);
    for (const r of this.ripples) {
      const p = (now - r.t) / 420;
      ctx.strokeStyle = `rgba(239, 68, 59, ${(1 - p) * 0.85})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 6 + p * 22, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 9. Crisp Remote Cursor
    if (this.showRemoteCursor) {
      this.drawCursor(this.cursorX, this.cursorY);
    }

    ctx.restore();
  }

  private drawWallpaper() {
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(0, 0, LOGICAL_W, LOGICAL_H);
    if (this.machine.theme === 'emerald') {
      g.addColorStop(0, '#071917');
      g.addColorStop(0.5, '#0c2927');
      g.addColorStop(1, '#09141d');
    } else if (this.machine.theme === 'aurora') {
      g.addColorStop(0, '#17153b');
      g.addColorStop(0.5, '#2b2054');
      g.addColorStop(1, '#111a2e');
    } else {
      g.addColorStop(0, '#0f172a');
      g.addColorStop(0.55, '#162238');
      g.addColorStop(1, '#1e1b2e');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Soft geometric glow orbs
    const orb1 = ctx.createRadialGradient(
      LOGICAL_W * 0.78,
      LOGICAL_H * 0.24,
      20,
      LOGICAL_W * 0.78,
      LOGICAL_H * 0.24,
      440
    );
    orb1.addColorStop(
      0,
      this.machine.theme === 'emerald'
        ? 'rgba(16, 185, 129, 0.22)'
        : this.machine.theme === 'aurora'
        ? 'rgba(239, 68, 59, 0.22)'
        : 'rgba(59, 130, 246, 0.2)'
    );
    orb1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    const orb2 = ctx.createRadialGradient(
      LOGICAL_W * 0.22,
      LOGICAL_H * 0.82,
      20,
      LOGICAL_W * 0.22,
      LOGICAL_H * 0.82,
      380
    );
    orb2.addColorStop(0, 'rgba(239, 68, 59, 0.13)');
    orb2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.025)';
    ctx.lineWidth = 1;
    for (let x = 0; x < LOGICAL_W; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_H);
      ctx.stroke();
    }
    for (let y = 0; y < LOGICAL_H; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_W, y);
      ctx.stroke();
    }

    // Subtle bottom-right watermark (positioned clear of HUD pill)
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(
      `${this.machine.name} · ${this.machine.alias} · Display ${this.currentMonitor}/${this.machine.monitors}`,
      LOGICAL_W - 22,
      LOGICAL_H - 42
    );
    ctx.textAlign = 'left';
  }

  private drawTopMenuBar() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
    ctx.fillRect(0, 0, LOGICAL_W, 30);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 29, LOGICAL_W, 1);

    // OS label
    ctx.fillStyle = '#ef443b';
    ctx.beginPath();
    ctx.arc(18, 15, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 12px Inter, sans-serif';
    ctx.fillText(this.machine.name, 31, 19);

    ctx.fillStyle = 'rgba(226,232,240,0.65)';
    ctx.font = '500 11.5px Inter, sans-serif';
    ctx.fillText('Activities   Files   Terminal   Network   Window', 175, 19);

    // Right clock & status
    const nowStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const cpu = Math.round(this.cpuSeries[this.cpuSeries.length - 1] ?? 20);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#10b981';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(`● SwiftDesk Agent`, LOGICAL_W - 210, 19);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`CPU ${cpu}%   ${nowStr}`, LOGICAL_W - 14, 19);
    ctx.textAlign = 'left';
  }

  private drawDesktopIcons() {
    const ctx = this.ctx;
    for (const ic of this.getDesktopIcons()) {
      const hovered =
        this.cursorX >= ic.x &&
        this.cursorX <= ic.x + 84 &&
        this.cursorY >= ic.y &&
        this.cursorY <= ic.y + 84;
      if (hovered) {
        ctx.fillStyle = 'rgba(255,255,255,0.09)';
        this.roundRect(ic.x, ic.y, 84, 80, 10);
        ctx.fill();
      }
      ctx.fillStyle = ic.color;
      this.roundRect(ic.x + 19, ic.y + 8, 46, 44, 11);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(ic.glyph, ic.x + 42, ic.y + 35);

      ctx.fillStyle = '#f1f5f9';
      ctx.font = '500 11px Inter, sans-serif';
      ctx.fillText(ic.label, ic.x + 42, ic.y + 68);
      ctx.textAlign = 'left';
    }
  }

  private drawWindow(w: VirtualWindow, now: number) {
    const ctx = this.ctx;
    const focused = w.id === this.focusedWinId;

    // Drop shadow
    ctx.save();
    ctx.shadowColor = focused ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.32)';
    ctx.shadowBlur = focused ? 28 : 16;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = '#0f141e';
    this.roundRect(w.x, w.y, w.w, w.h, 12);
    ctx.fill();
    ctx.restore();

    // Window clip
    ctx.save();
    this.roundRect(w.x, w.y, w.w, w.h, 12);
    ctx.clip();

    // Titlebar
    ctx.fillStyle = focused ? '#1c2333' : '#151a26';
    ctx.fillRect(w.x, w.y, w.w, 36);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(w.x, w.y + 35, w.w, 1);

    // Traffic light dots
    const dots = [
      { cx: w.x + 18, color: '#ef4444' },
      { cx: w.x + 38, color: '#f59e0b' },
      { cx: w.x + 58, color: '#10b981' },
    ];
    for (const d of dots) {
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.cx, w.y + 18, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = focused ? '#f8fafc' : '#94a3b8';
    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(w.title, w.x + w.w / 2, w.y + 22);
    ctx.textAlign = 'left';

    // Window body
    const bx = w.x;
    const by = w.y + 36;
    const bw = w.w;
    const bh = w.h - 36;

    if (w.id === 'terminal') this.drawTerminalBody(bx, by, bw, bh, focused, now);
    else if (w.id === 'monitor') this.drawMonitorBody(bx, by, bw, bh);
    else if (w.id === 'files') this.drawFilesBody(bx, by, bw, bh);
    else if (w.id === 'editor') this.drawEditorBody(bx, by, bw, bh, focused, now);
    else if (w.id === 'info') this.drawInfoBody(bx, by, bw, bh);
    else if (w.id === 'logs') this.drawLogsBody(bx, by, bw, bh);

    ctx.restore();

    // Outer hairline border
    ctx.strokeStyle = focused ? 'rgba(239, 68, 59, 0.45)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    this.roundRect(w.x, w.y, w.w, w.h, 12);
    ctx.stroke();
  }

  private drawTerminalBody(
    x: number,
    y: number,
    w: number,
    h: number,
    focused: boolean,
    now: number
  ) {
    const ctx = this.ctx;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(x, y, w, h);

    ctx.font = '12.5px "JetBrains Mono", monospace';
    const lineH = 18.5;
    const maxLines = Math.floor((h - 34) / lineH);
    const slice = this.termLines.slice(-Math.max(1, maxLines));

    let cy = y + 22;
    for (const line of slice) {
      if (line.startsWith('remote@')) ctx.fillStyle = '#38bdf8';
      else if (line.startsWith('SwiftDesk') || line.startsWith('Available')) ctx.fillStyle = '#f87171';
      else if (line.includes('[DIR')) ctx.fillStyle = '#60a5fa';
      else if (line.includes('icmp_seq=')) ctx.fillStyle = '#34d399';
      else ctx.fillStyle = '#cbd5e1';
      ctx.fillText(line.slice(0, 74), x + 14, cy);
      cy += lineH;
    }

    // Active prompt
    const prompt = `remote@${this.machine.name.toLowerCase()}:~/Desktop$ `;
    ctx.fillStyle = '#10b981';
    ctx.fillText(prompt, x + 14, cy);
    const pw = ctx.measureText(prompt).width;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(this.termInput, x + 14 + pw, cy);
    if (focused && Math.floor(now / 520) % 2 === 0) {
      const iw = ctx.measureText(this.termInput).width;
      ctx.fillStyle = '#ef443b';
      ctx.fillRect(x + 15 + pw + iw, cy - 12, 7.5, 15);
    }
  }

  private drawMonitorBody(x: number, y: number, w: number, h: number) {
    const ctx = this.ctx;
    ctx.fillStyle = '#0d121b';
    ctx.fillRect(x, y, w, h);

    const cpu = this.cpuSeries[this.cpuSeries.length - 1] ?? 20;
    const mem = this.memSeries[this.memSeries.length - 1] ?? 42;
    const net = this.netSeries[this.netSeries.length - 1] ?? 12;

    const cards = [
      { label: 'CPU', val: `${cpu.toFixed(0)}%`, color: '#ef443b', series: this.cpuSeries, max: 100 },
      { label: 'MEMORY', val: `${mem.toFixed(0)}%`, color: '#3b82f6', series: this.memSeries, max: 100 },
      { label: 'RELAY NET', val: `${net.toFixed(1)} Mb/s`, color: '#10b981', series: this.netSeries, max: 70 },
    ];

    const cw = (w - 40) / 3;
    cards.forEach((c, i) => {
      const cx = x + 12 + i * (cw + 8);
      const cy = y + 12;
      ctx.fillStyle = '#151c29';
      this.roundRect(cx, cy, cw, 62, 8);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 10px Inter, sans-serif';
      ctx.fillText(c.label, cx + 10, cy + 20);
      ctx.fillStyle = c.color;
      ctx.font = '700 18px "JetBrains Mono", monospace';
      ctx.fillText(c.val, cx + 10, cy + 46);
    });

    // Sparkline chart box
    const gx = x + 12;
    const gy = y + 86;
    const gw = w - 24;
    const gh = 110;
    ctx.fillStyle = '#131926';
    this.roundRect(gx, gy, gw, gh, 8);
    ctx.fill();

    const drawSeries = (arr: number[], max: number, stroke: string, fill: string) => {
      ctx.beginPath();
      arr.forEach((v, idx) => {
        const px = gx + (idx / (arr.length - 1)) * gw;
        const py = gy + gh - (v / max) * (gh - 18) - 6;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineTo(gx + gw, gy + gh);
      ctx.lineTo(gx, gy + gh);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    drawSeries(this.memSeries, 100, '#3b82f6', 'rgba(59,130,246,0.12)');
    drawSeries(this.cpuSeries, 100, '#ef443b', 'rgba(239,68,59,0.16)');
    drawSeries(this.netSeries, 70, '#10b981', 'rgba(16,185,129,0.10)');

    // Top processes
    ctx.fillStyle = '#64748b';
    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.fillText('PROCESS                 CPU      MEM     STATUS', x + 16, y + 216);
    const procs = [
      ['swiftdesk-encoder', `${(cpu * 0.36).toFixed(1)}%`, '218 MB', 'VP9-60'],
      ['webrtc-relay-svc', `${(cpu * 0.14).toFixed(1)}%`, '94 MB', 'E2EE'],
      ['systemd-journald', '1.2%', '62 MB', 'OK'],
      ['docker-engine', `${(cpu * 0.22).toFixed(1)}%`, '1.4 GB', 'RUN'],
    ];
    procs.forEach((p, idx) => {
      const py = y + 236 + idx * 19;
      ctx.fillStyle = idx === 0 ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(p[0].padEnd(22), x + 16, py);
      ctx.fillStyle = '#f87171';
      ctx.fillText(p[1].padStart(6), x + 190, py);
      ctx.fillStyle = '#93c5fd';
      ctx.fillText(p[2].padStart(8), x + 256, py);
      ctx.fillStyle = '#34d399';
      ctx.fillText(p[3], x + 344, py);
    });
  }

  private drawFilesBody(x: number, y: number, w: number, h: number) {
    const ctx = this.ctx;
    ctx.fillStyle = '#0e131d';
    ctx.fillRect(x, y, w, h);

    // Header strip
    ctx.fillStyle = '#151c2a';
    ctx.fillRect(x, y, w, 40);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px "JetBrains Mono", monospace';
    ctx.fillText('/home/remote/Desktop', x + 14, y + 24);

    // Upload / Transfer button
    ctx.fillStyle = '#ef443b';
    this.roundRect(x + w - 118, y + 8, 104, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⇄ Transfer', x + w - 66, y + 24);
    ctx.textAlign = 'left';

    if (this.remoteFiles.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px Inter, sans-serif';
      ctx.fillText('No files yet — upload via File Transfer!', x + 20, y + 76);
      return;
    }

    this.remoteFiles.slice(0, 7).forEach((f, idx) => {
      const ry = y + 46 + idx * 34;
      if (idx === this.selectedFileIndex) {
        ctx.fillStyle = 'rgba(239, 68, 59, 0.14)';
        this.roundRect(x + 8, ry, w - 16, 30, 6);
        ctx.fill();
      }
      ctx.fillStyle = f.isDir ? '#60a5fa' : '#f8fafc';
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.fillText(f.isDir ? '[DIR]' : '[TXT]', x + 18, ry + 19);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '500 12.5px Inter, sans-serif';
      ctx.fillText(f.name.slice(0, 32), x + 70, ry + 19);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11.5px "JetBrains Mono", monospace';
      ctx.fillText(f.isDir ? 'Folder' : formatBytes(f.size), x + w - 20, ry + 19);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = '#64748b';
    ctx.font = '11px Inter, sans-serif';
    ctx.fillText('Click any text file to edit live · Synced with SwiftDesk File Manager', x + 14, y + h - 12);
  }

  private drawEditorBody(
    x: number,
    y: number,
    w: number,
    h: number,
    focused: boolean,
    now: number
  ) {
    const ctx = this.ctx;
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(x, y, w, h);

    // Toolbar
    ctx.fillStyle = '#151c2a';
    ctx.fillRect(x, y, w, 36);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText(
      `${this.editorFileName}${this.editorDirty ? ' •' : ''}`,
      x + 14,
      y + 22
    );

    if (now - this.editorSavedAt < 2500) {
      ctx.fillStyle = '#34d399';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText('Saved to server ✓', x + 230, y + 22);
    }

    ctx.fillStyle = this.editorDirty ? '#ef443b' : '#2563eb';
    this.roundRect(x + w - 92, y + 6, 78, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Save ^S', x + w - 53, y + 22);
    ctx.textAlign = 'left';

    const lines = this.editorContent.split('\n');
    ctx.font = '13px "JetBrains Mono", monospace';
    const lh = 20;
    const maxL = Math.floor((h - 54) / lh);
    const startIdx = Math.max(0, lines.length - maxL);
    lines.slice(startIdx).forEach((ln, i) => {
      const ly = y + 58 + i * lh;
      ctx.fillStyle = '#475569';
      ctx.fillText(String(startIdx + i + 1).padStart(2), x + 10, ly);
      ctx.fillStyle = ln.startsWith('#') ? '#f87171' : ln.startsWith('-') ? '#93c5fd' : '#e2e8f0';
      ctx.fillText(ln.slice(0, 62), x + 40, ly);
      if (focused && startIdx + i === lines.length - 1 && Math.floor(now / 500) % 2 === 0) {
        const lw = ctx.measureText(ln.slice(0, 62)).width;
        ctx.fillStyle = '#ef443b';
        ctx.fillRect(x + 41 + lw, ly - 13, 2, 16);
      }
    });
  }

  private drawInfoBody(x: number, y: number, w: number, h: number) {
    const ctx = this.ctx;
    ctx.fillStyle = '#0e131d';
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = '#ef443b';
    this.roundRect(x + 24, y + 24, 52, 52, 12);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '800 22px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SD', x + 50, y + 58);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px Inter, sans-serif';
    ctx.fillText(this.machine.name, x + 90, y + 46);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12.5px Inter, sans-serif';
    ctx.fillText(this.machine.osLabel, x + 90, y + 66);

    const rows = [
      ['Desk ID', this.machine.id],
      ['Alias', this.machine.alias],
      ['Processor', this.machine.cpu],
      ['Memory', this.machine.ram],
      ['Graphics', this.machine.gpu],
      ['Display', `${this.machine.resolution} (${this.machine.monitors} monitors)`],
      ['Network', `${this.machine.ip} · ${this.machine.location}`],
      ['Unattended', this.machine.requiresPassword ? 'Enabled (scrypt PIN)' : 'Enabled (Open Demo)'],
    ];
    rows.forEach(([k, v], i) => {
      const ry = y + 106 + i * 21;
      ctx.fillStyle = '#64748b';
      ctx.font = '600 11.5px Inter, sans-serif';
      ctx.fillText(k, x + 24, ry);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '500 11.5px "JetBrains Mono", monospace';
      ctx.fillText(v, x + 124, ry);
    });
  }

  private drawLogsBody(x: number, y: number, w: number, h: number) {
    const ctx = this.ctx;
    ctx.fillStyle = '#080b12';
    ctx.fillRect(x, y, w, h);
    ctx.font = '12.5px "JetBrains Mono", monospace';
    this.liveLogs.slice(-22).forEach((ln, i) => {
      const ly = y + 26 + i * 20;
      ctx.fillStyle = ln.includes('[OK]') || ln.includes('ok')
        ? '#34d399'
        : ln.includes('[DISPLAY]')
        ? '#f59e0b'
        : '#93c5fd';
      ctx.fillText(ln, x + 18, ly);
    });
  }

  private drawDock() {
    const ctx = this.ctx;
    const rects = this.getDockRects();
    const padX = 12;
    const left = rects[0].x - padX;
    const width = rects[rects.length - 1].x + rects[0].w - rects[0].x + padX * 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    this.roundRect(left, LOGICAL_H - 66, width, 58, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    for (const r of rects) {
      const hovered =
        this.cursorX >= r.x &&
        this.cursorX <= r.x + r.w &&
        this.cursorY >= r.y &&
        this.cursorY <= r.y + r.h;
      const win = this.windows.find((w) => w.id === r.id);
      ctx.fillStyle = r.color;
      this.roundRect(r.x, hovered ? r.y - 4 : r.y, r.w, r.h, 11);
      ctx.fill();
      ctx.strokeStyle = hovered ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.2)';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '700 15px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(r.glyph, r.x + r.w / 2, (hovered ? r.y - 4 : r.y) + 28);
      if (win?.open) {
        ctx.fillStyle = win.minimized ? '#94a3b8' : '#ef443b';
        ctx.beginPath();
        ctx.arc(r.x + r.w / 2, LOGICAL_H - 11, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.textAlign = 'left';
    }
  }

  private drawLockScreen() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(5, 8, 14, 0.88)';
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 58px Inter, sans-serif';
    ctx.fillText(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      LOGICAL_W / 2,
      270
    );
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 17px Inter, sans-serif';
    ctx.fillText(`${this.machine.name} — Session Locked`, LOGICAL_W / 2, 312);

    ctx.fillStyle = '#1e293b';
    this.roundRect(520, 412, 240, 50, 12);
    ctx.fill();
    ctx.strokeStyle = '#ef443b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 15px Inter, sans-serif';
    ctx.fillText('Click or press Enter to Unlock', LOGICAL_W / 2, 443);
    ctx.textAlign = 'left';
  }

  private drawCadOverlay() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(4, 7, 13, 0.86)';
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillText('Security Options (Ctrl + Alt + Del)', LOGICAL_W / 2, 224);

    const opts = [
      { y: 260, label: 'Lock Remote Account', bg: '#1e293b' },
      { y: 320, label: 'Open System Monitor', bg: '#1e293b' },
      { y: 380, label: 'Restart Remote Machine', bg: '#7f1d1d' },
      { y: 440, label: 'Cancel (Esc)', bg: '#0f172a' },
    ];
    for (const o of opts) {
      ctx.fillStyle = o.bg;
      this.roundRect(490, o.y, 300, 46, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 14px Inter, sans-serif';
      ctx.fillText(o.label, LOGICAL_W / 2, o.y + 28);
    }
    ctx.textAlign = 'left';
  }

  private drawCursor(x: number, y: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 17);
    ctx.lineTo(4.5, 13);
    ctx.lineTo(8, 20);
    ctx.lineTo(10.5, 18.8);
    ctx.lineTo(7, 12);
    ctx.lineTo(13, 12);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }
}
