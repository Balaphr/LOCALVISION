import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Monitor, ExternalLink } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { HomeView } from './components/HomeView';
import { AddressBookView } from './components/AddressBookView';
import { UnattendedView } from './components/UnattendedView';
import { RecordingsView } from './components/RecordingsView';
import { FileTransferView } from './components/FileTransferView';
import { AgentDownloadView } from './components/AgentDownloadView';
import { DownloadCenter } from './components/DownloadCenter';
import { SettingsView, type SettingsTabId } from './components/SettingsView';
import { SessionViewer } from './components/SessionViewer';
import { IncomingCallModal } from './components/IncomingCallModal';
import { PasswordPromptModal } from './components/PasswordPromptModal';
import { PrivacyCurtain } from './components/PrivacyCurtain';
import { AuthModal } from './components/AuthModal';
import { ToastContainer } from './components/ToastContainer';
import { VirtualDesktopEngine } from './components/VirtualDesktop';
import { api } from './lib/api';
import { buildIceServers } from './lib/basePath';
import { applyBrandColor } from './lib/theme';
import { signaling } from './lib/signaling';
import {
  detectBrowserOs,
  formatBytes,
  formatDeskId,
  generateRandomDeskId,
  getOrCreateLocalDeskId,
  normalizeDeskId,
} from './lib/format';
import type {
  AppSettings,
  AuditLogEntry,
  BrandingConfig,
  DemoMachine,
  DeviceRecord,
  IncomingCall,
  LangCode,
  NavSection,
  OnlinePeer,
  PermissionProfile,
  PermissionSet,
  RecordingItem,
  RecordingStorageConfig,
  SessionTab,
  ToastItem,
  UnattendedConfig,
  UserProfile,
} from './types';

// Browsers refuse getDisplayMedia inside a cross-origin/embedded frame unless
// the host page sets allow="display-capture". Detecting it lets us explain the
// blank screen instead of failing silently.
const IS_EMBEDDED = typeof window !== 'undefined' && window.self !== window.top;

const DEFAULT_BRANDING: BrandingConfig = {
  appName: 'SwiftDesk',
  companyName: 'Bala Software',
  tagline: 'Ultra-Fast Remote Desktop',
  accentColor: '#ef443b',
  logoDataUrl: '',
  publicDomain: 'https://balasoftware.in/swiftdesk',
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  language: 'en',
  requireLogin: false,
  branding: DEFAULT_BRANDING,
  qualityMode: 'balanced',
  targetFps: 60,
  codec: 'VP9',
  viewMode: 'shrink',
  showRemoteCursor: true,
  showTelemetryHud: true,
  hardwareAcceleration: true,
  lowLatencyMode: true,
  audioEnabled: true,
  autoRecordOutgoing: false,
  autoRecordIncoming: false,
  recordingQuality: 'high',
  defaultPrivacyOnUnattended: true,
  privacyCurtainMessage:
    'Screen hidden by authorized SwiftDesk operator. Press Ctrl+Alt+P for emergency unlock.',
  blockLocalInputInPrivacy: true,
  lockRemoteOnDisconnect: false,
  requireTwoStepForUnknown: false,
  enableDiscovery: true,
  enableDirectP2P: true,
  stunServers: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
  turnEnabled: false,
  turnUrl: 'turn:balasoftware.in:3478',
  turnUsername: 'swiftdesk',
  turnCredential: '',
  defaultPermissionProfile: 'default',
};

// All WebRTC permissions ON by default (full remote access session).
const DEFAULT_PERMS: PermissionSet = {
  audio: true,
  keyboardMouse: true,
  clipboard: true,
  fileManager: true,
  privacyMode: true,
  recordSession: true,
  lockOnEnd: true,
  blockUserInput: true,
  whiteboard: true,
};

const ALL_PERMS_ON = (...sets: Array<Partial<PermissionSet> | undefined>): PermissionSet =>
  sets.reduce<PermissionSet>(
    (acc, s) => ({ ...acc, ...(s || {}) }),
    { ...DEFAULT_PERMS }
  );

export default function App() {
  const [localDeskId, setLocalDeskId] = useState<string>(() => getOrCreateLocalDeskId());
  const [nav, setNav] = useState<NavSection>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('display');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Deep links: /swiftdesk/?nav=download (used by the LocalVision Remote Desk
  // page) opens the install/download section directly.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const navParam = params.get('nav') || (window.location.hash === '#download' ? 'download' : '');
    if (navParam === 'download' || navParam === 'agent') {
      setNav(navParam as NavSection);
    }
  }, []);

  // Auth / User Accounts
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authRequiredGate, setAuthRequiredGate] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Server state
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [demoMachines, setDemoMachines] = useState<DemoMachine[]>([]);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [storageConfig, setStorageConfig] = useState<RecordingStorageConfig | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [profiles, setProfiles] = useState<PermissionProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [unattendedConfig, setUnattendedConfig] = useState<UnattendedConfig | null>(null);
  const [onlinePeers, setOnlinePeers] = useState<OnlinePeer[]>([]);
  const [relayWsUrl, setRelayWsUrl] = useState('');

  // Relay status
  const [relayStatus, setRelayStatus] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [rttMs, setRttMs] = useState<number | null>(null);

  // Multi-tab remote sessions
  const [sessions, setSessions] = useState<SessionTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<'home' | string>('home');

  // Incoming WebRTC host call
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [hostingPeerId, setHostingPeerId] = useState<string | null>(null);
  const [hostPrivacyActive, setHostPrivacyActive] = useState(false);
  const [hostPrivacyMsg, setHostPrivacyMsg] = useState('');
  const [hostRemoteCursor, setHostRemoteCursor] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0.5,
    y: 0.5,
    visible: false,
  });

  // Unattended password prompt state
  const [passwordModal, setPasswordModal] = useState<{
    targetId: string;
    targetName: string;
    kind: 'demo' | 'peer' | 'agent';
    mode: 'control' | 'screen_only' | 'file_transfer';
    hint?: string;
    error?: string;
    loading?: boolean;
    lookupData: any;
  } | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Host WebRTC refs
  const hostPcRef = useRef<RTCPeerConnection | null>(null);
  const hostStreamRef = useRef<MediaStream | null>(null);
  const hostVirtualCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostVirtualEngineRef = useRef<VirtualDesktopEngine | null>(null);
  const hostPeerIdRef = useRef<string | null>(null);
  const hostIncomingFiles = useRef<
    Map<string, { name: string; size: number; mime: string; chunks: string[]; received: number }>
  >(new Map());
  const autoConnectDoneRef = useRef(false);

  const notify = useCallback(
    (
      title: string,
      description?: string,
      tone: 'info' | 'success' | 'warning' | 'error' = 'info',
      actionLabel?: string,
      onAction?: () => void
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone, actionLabel, onAction }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4800);
    },
    []
  );

  // Apply light/dark mode + dynamic brand accent color + page title
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');

    const b = settings.branding || DEFAULT_BRANDING;
    applyBrandColor(b.accentColor || '#ef443b');
    document.title = `${b.appName || 'SwiftDesk'} — ${b.tagline || 'Ultra-Fast Remote Desktop'} · ${b.companyName || 'Bala Software'}`;
  }, [settings.theme, settings.branding]);

  // Bootstrap from backend API
  const loadBootstrap = useCallback(
    async (deskId: string) => {
      try {
        const data = await api.bootstrap(deskId);
        const mergedSettings: AppSettings = {
          ...DEFAULT_SETTINGS,
          ...(data.settings || {}),
          branding: {
            ...DEFAULT_BRANDING,
            ...(data.settings?.branding || {}),
          },
        };
        setSettings(mergedSettings);
        setUser(data.user || null);
        setRelayWsUrl(data.relayWsUrl || '');

        if (data.authRequired) {
          setAuthRequiredGate(true);
          return;
        }
        setAuthRequiredGate(false);
        setDevices(data.devices);
        setDemoMachines(data.demoMachines);
        setRecordings(data.recordings);
        if (data.recordingStorage) setStorageConfig(data.recordingStorage);
        setProfiles(data.permissionProfiles);
        setAuditLogs(data.auditLogs);
        setUnattendedConfig(data.unattendedConfig);
        setOnlinePeers(data.onlinePeers);
      } catch (err: any) {
        notify('Backend connection issue', err.message, 'error');
      }
    },
    [notify]
  );

  useEffect(() => {
    loadBootstrap(localDeskId);
  }, [localDeskId, loadBootstrap]);

  // Stop hosting screen share
  const stopHosting = useCallback((sendSignal = true) => {
    const peer = hostPeerIdRef.current;
    if (sendSignal && peer) {
      signaling.send({ type: 'call-end', to: peer });
    }
    hostPcRef.current?.close();
    hostPcRef.current = null;
    hostStreamRef.current?.getTracks().forEach((t) => t.stop());
    hostStreamRef.current = null;
    hostVirtualEngineRef.current?.stop();
    hostVirtualEngineRef.current = null;
    hostVirtualCanvasRef.current = null;
    hostPeerIdRef.current = null;
    setHostingPeerId(null);
    setHostPrivacyActive(false);
    setHostRemoteCursor((c) => ({ ...c, visible: false }));
  }, []);

  // Connect WebSocket signaling client (only after login gate passes)
  useEffect(() => {
    if (authRequiredGate) return;
    const info = detectBrowserOs();
    signaling.connect({
      deskId: localDeskId,
      alias: unattendedConfig?.alias || '',
      name: user ? `${user.name} (${info.name})` : info.name,
      os: info.os,
      osLabel: info.osLabel,
    });

    const unsubStatus = signaling.onStatus((st, rtt) => {
      setRelayStatus(st);
      setRttMs(rtt);
    });

    const unsubMsg = signaling.onMessage(async (msg) => {
      if (msg.type === 'presence-update' || msg.type === 'registered') {
        if (Array.isArray(msg.peers)) {
          setOnlinePeers(msg.peers);
          const onlineIds = new Set(msg.peers.map((p: OnlinePeer) => p.id));
          setDevices((prev) =>
            prev.map((d) => ({ ...d, online: Boolean(d.isDemo || onlineIds.has(d.id)) }))
          );
        }
        return;
      }

      if (msg.type === 'incoming-call') {
        const call: IncomingCall = {
          sessionId: msg.sessionId,
          from: msg.from,
          fromName: msg.fromName || `Desk ${msg.from}`,
          fromAlias: msg.fromAlias || '',
          fromOs: msg.fromOs || 'Web Browser',
          requestedMode: msg.requestedMode || 'control',
          unattendedAuthorized: Boolean(msg.unattendedAuthorized),
          autoPrivacy: Boolean(msg.autoPrivacy),
          autoRecord: Boolean(msg.autoRecord),
          profileId: msg.profileId || 'default',
        };
        // AUTO-CONNECT: server already verified this caller (trusted Desk ID
        // in Unattended settings, or correct unattended PIN). Skip the modal
        // and go straight to the real-screen accept — no extra click, no
        // demo fallback. Untrusted callers still get the confirm modal.
        // NOTE: the browser's own Entire Screen/Window/Tab picker still
        // appears (Chrome security, cannot be bypassed by any webpage).
        // For zero-prompt unattended access use the native SwiftDesk Agent.
        if (call.unattendedAuthorized && call.requestedMode !== 'screen_only') {
          setIncomingCall(call);
          queueMicrotask(() => void handleAcceptCall(ALL_PERMS_ON(), 'screen', call));
        } else {
          setIncomingCall(call);
        }
        return;
      }

      if (msg.type === 'rtc-offer' && hostPeerIdRef.current === msg.from && hostStreamRef.current) {
        const pc = new RTCPeerConnection({
          iceServers: buildIceServers(settings),
          iceCandidatePoolSize: 8,
          bundlePolicy: 'max-bundle',
          rtcpMuxPolicy: 'require',
        });
        hostPcRef.current = pc;

        // Direct P2P data channels for zero-lag input & unrestricted binary file transfers
        pc.ondatachannel = (ev) => {
          const ch = ev.channel;
          if (ch.label === 'swiftdesk-input') {
            ch.onmessage = (mEv) => {
              try {
                const p = JSON.parse(typeof mEv.data === 'string' ? mEv.data : '');
                if (typeof p.x === 'number' && typeof p.y === 'number') {
                  setHostRemoteCursor({ x: p.x, y: p.y, visible: true });
                  if (hostVirtualEngineRef.current) {
                    if (p.action === 'move') hostVirtualEngineRef.current.handlePointerMove(p.x, p.y);
                    else if (p.action === 'mousedown') hostVirtualEngineRef.current.handlePointerDown(p.x, p.y);
                    else if (p.action === 'mouseup') hostVirtualEngineRef.current.handlePointerUp();
                  }
                }
                if (p.action === 'keydown' && hostVirtualEngineRef.current) {
                  hostVirtualEngineRef.current.handleKeyDown(p.key, Boolean(p.ctrlKey), Boolean(p.metaKey));
                }
              } catch {
                // ignore malformed input packet
              }
            };
          } else if (ch.label === 'swiftdesk-files') {
            ch.binaryType = 'arraybuffer';
            let cur: { name: string; size: number; mime: string; parts: BlobPart[] } | null = null;
            ch.onmessage = (mEv) => {
              if (typeof mEv.data === 'string') {
                try {
                  const meta = JSON.parse(mEv.data);
                  if (meta.kind === 'file-start') {
                    cur = {
                      name: meta.name || 'received.bin',
                      size: Number(meta.size || 0),
                      mime: meta.mime || 'application/octet-stream',
                      parts: [],
                    };
                  } else if (meta.kind === 'file-end' && cur) {
                    const done = cur;
                    cur = null;
                    const blob = new Blob(done.parts, { type: done.mime });
                    const url = URL.createObjectURL(blob);
                    notify(
                      'P2P file received',
                      `${done.name} (${formatBytes(blob.size || done.size)})`,
                      'success',
                      'Download File',
                      () => {
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = done.name.split('/').pop() || done.name;
                        a.click();
                      }
                    );
                  }
                } catch {
                  // ignore
                }
              } else if (cur && mEv.data instanceof ArrayBuffer) {
                cur.parts.push(mEv.data);
              }
            };
          }
        };

        hostStreamRef.current.getTracks().forEach((track) => {
          if (track.kind === 'video' && 'contentHint' in track) {
            try {
              (track as any).contentHint = settings.qualityMode === 'best_quality' ? 'detail' : 'motion';
            } catch {
              // ignore
            }
          }
          const sender = pc.addTrack(track, hostStreamRef.current!);
          if (track.kind === 'video' && typeof sender.getParameters === 'function') {
            try {
              const params = sender.getParameters();
              if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
              // High-speed ladder: favour frame-rate, keep text crisp at 1080p.
              // 'prioritize' is Chrome-supported but not in lib.dom types yet.
              (params as any).degradationPreference = 'prioritize';
              const enc = params.encodings[0] as any;
              enc.maxBitrate =
                settings.qualityMode === 'best_quality'
                  ? 8_000_000
                  : settings.qualityMode === 'ultra_fast'
                  ? 2_000_000
                  : 4_000_000;
              enc.maxFramerate = settings.qualityMode === 'ultra_fast' ? 30 : 60;
              sender.setParameters(params).catch(() => {});
            } catch {
              // ignore unsupported browser params
            }
          }
        });

        pc.onicecandidate = (evt) => {
          if (evt.candidate) {
            signaling.send({ type: 'rtc-ice', to: msg.from, candidate: evt.candidate });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
            stopHosting(false);
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        signaling.send({ type: 'rtc-answer', to: msg.from, sdp: answer });
        return;
      }

      if (msg.type === 'rtc-ice' && hostPeerIdRef.current === msg.from && hostPcRef.current && msg.candidate) {
        try {
          await hostPcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // ignore
        }
        return;
      }

      if (msg.type === 'call-end' && hostPeerIdRef.current === msg.from) {
        notify('Remote operator disconnected', formatDeskId(msg.from), 'info');
        stopHosting(false);
        return;
      }

      if (msg.type === 'privacy-toggle' && hostPeerIdRef.current === msg.from) {
        setHostPrivacyActive(Boolean(msg.enabled));
        setHostPrivacyMsg(msg.message || settings.privacyCurtainMessage);
        return;
      }

      if (msg.type === 'remote-input' && hostPeerIdRef.current === msg.from) {
        const p = msg.payload || {};
        if (typeof p.x === 'number' && typeof p.y === 'number') {
          setHostRemoteCursor({ x: p.x, y: p.y, visible: true });
          if (hostVirtualEngineRef.current) {
            if (p.action === 'move') hostVirtualEngineRef.current.handlePointerMove(p.x, p.y);
            else if (p.action === 'mousedown') hostVirtualEngineRef.current.handlePointerDown(p.x, p.y);
            else if (p.action === 'mouseup') hostVirtualEngineRef.current.handlePointerUp();
          }
        }
        if (p.action === 'keydown' && hostVirtualEngineRef.current) {
          hostVirtualEngineRef.current.handleKeyDown(p.key, Boolean(p.ctrlKey), Boolean(p.metaKey));
        }
        return;
      }

      if (msg.type === 'chat-message' && hostPeerIdRef.current === msg.from) {
        notify(`Chat from ${formatDeskId(msg.from)}`, msg.text, 'info');
        return;
      }

      if (msg.type === 'clipboard-sync' && hostPeerIdRef.current === msg.from && msg.text) {
        if (hostVirtualEngineRef.current) hostVirtualEngineRef.current.pasteText(msg.text);
        try {
          await navigator.clipboard.writeText(msg.text);
        } catch {
          // ignore
        }
        notify('Clipboard synced from operator', `${msg.text.slice(0, 60)}`, 'info');
        return;
      }

      if (msg.type === 'file-meta' && hostPeerIdRef.current === msg.from) {
        hostIncomingFiles.current.set(msg.transferId, {
          name: msg.name,
          size: msg.size,
          mime: msg.mime || 'application/octet-stream',
          chunks: new Array(msg.totalChunks),
          received: 0,
        });
        return;
      }

      if (msg.type === 'file-chunk' && hostPeerIdRef.current === msg.from) {
        const entry = hostIncomingFiles.current.get(msg.transferId);
        if (entry) {
          entry.chunks[msg.index] = msg.data;
          entry.received++;
          if (entry.received >= entry.chunks.length) {
            const parts = entry.chunks.map((b64) => {
              const bin = atob(b64);
              const arr = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
              return arr;
            });
            const blob = new Blob(parts, { type: entry.mime });
            const url = URL.createObjectURL(blob);
            hostIncomingFiles.current.delete(msg.transferId);
            notify(
              'Incoming file received',
              `${entry.name} (${formatBytes(entry.size)})`,
              'success',
              'Download File',
              () => {
                const a = document.createElement('a');
                a.href = url;
                a.download = entry.name;
                a.click();
              }
            );
          }
        }
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, [authRequiredGate, localDeskId, settings, user, stopHosting, notify]);

  const handleAcceptCall = async (
    perms: PermissionSet,
    source: 'screen' | 'virtual',
    callOverride?: IncomingCall
  ) => {
    const call = callOverride || incomingCall;
    if (!call) return;
    setIncomingCall(null);

    // Real Desk ID sessions MUST stream the host's actual screen
    // (getDisplayMedia). Virtual canvas is an explicit demo-test mode only —
    // never a silent fallback, otherwise the operator sees a demo desktop
    // instead of the target device. Picker cancel => reject the call.
    const startVirtualStream = (): MediaStream => {
      const cv = document.createElement('canvas');
      cv.width = 1280;
      cv.height = 720;
      hostVirtualCanvasRef.current = cv;
      const fakeMachine: DemoMachine = {
        id: localDeskId,
        alias: unattendedConfig?.alias || `peer-${localDeskId.slice(-3)}@sd`,
        name: `Peer-${localDeskId.slice(0, 3)}`,
        os: 'linux',
        osLabel: 'WebRTC Shared Canvas Desktop',
        theme: 'aurora',
        resolution: '1280 × 720',
        monitors: 1,
        cpu: 'WebRTC Live Stream',
        ram: 'Peer Browser Tab',
        gpu: 'HW Accelerated',
        ip: 'P2P ICE',
        location: 'Direct Browser Peer',
        requiresPassword: false,
        unattendedEnabled: true,
        tags: ['WebRTC'],
        favorite: false,
        description: '',
      };
      const eng = new VirtualDesktopEngine(cv, fakeMachine);
      eng.start();
      hostVirtualEngineRef.current = eng;
      // 60fps capture for a fluid high-speed session (engine throttles to ~60).
      return cv.captureStream(60);
    };

    try {
      let stream: MediaStream;
      let usedSource: 'virtual' | 'screen' = 'virtual';
      if (source === 'screen') {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error(
            'Screen capture is not available in this browser/context. Use Chrome/Edge on HTTPS, or the native SwiftDesk Agent for unattended machines.'
          );
        }
        // Browser forces source choice (Entire Screen / Window / Tab) — that
        // IS the permission step for real capture. No virtual fallback here:
        // cancelling must reject, never silently stream a demo desktop.
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 60, max: 60 },
          },
          audio: perms.audio,
        });
        usedSource = 'screen';
      } else {
        stream = startVirtualStream();
      }

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopHosting(true);
      });

      hostStreamRef.current = stream;
      hostPeerIdRef.current = call.from;
      setHostingPeerId(call.from);

      // All permissions ON (host toggles in modal already default ON; merge
      // is belt-and-braces so caller never receives a restricted set).
      const granted = ALL_PERMS_ON(perms);
      if (call.autoPrivacy && granted.privacyMode) {
        setHostPrivacyActive(true);
        setHostPrivacyMsg(settings.privacyCurtainMessage);
      }

      signaling.send({
        type: 'call-accept',
        to: call.from,
        sessionId: call.sessionId,
        mode: 'peer',
        sharedSource: usedSource,
        monitors: 1,
        permissions: granted,
        autoPrivacy: Boolean(call.autoPrivacy && granted.privacyMode),
      });

      notify(
        'Session started',
        usedSource === 'screen'
          ? `Sharing your real screen live via WebRTC to ${formatDeskId(call.from)}`
          : `Streaming virtual desktop via WebRTC to ${formatDeskId(call.from)}`,
        'success'
      );
    } catch (err: any) {
      signaling.send({ type: 'call-reject', to: call.from, reason: 'share_cancelled' });
      const detail = IS_EMBEDDED
        ? 'Screen capture is blocked inside an embedded preview. Open SwiftDesk in its own tab and accept again — or connect to an installed agent.'
        : err?.name === 'NotAllowedError'
        ? 'Screen share was cancelled or blocked. Choose “Entire Screen” to share the desktop, or install the agent for unattended access.'
        : err?.message || 'Please try again.';
      notify('Session start failed', detail, 'warning');
    }
  };

  const handleRejectCall = () => {
    if (!incomingCall) return;
    signaling.send({ type: 'call-reject', to: incomingCall.from, reason: 'declined' });
    setIncomingCall(null);
  };

  const openSessionTab = useCallback(
    (opts: {
      remoteId: string;
      remoteAlias: string;
      remoteName: string;
      kind: 'demo' | 'peer' | 'agent';
      mode: 'control' | 'screen_only' | 'file_transfer';
      os: string;
      osLabel: string;
      monitors: number;
      demoMachine?: DemoMachine;
      unattendedUsed?: boolean;
      initialPrivacy?: boolean;
      initialAutoRecord?: boolean;
      password?: string;
    }) => {
      const tabId = `sess-${opts.remoteId}-${Date.now()}`;
      const newTab: SessionTab = {
        tabId,
        remoteId: opts.remoteId,
        remoteAlias: opts.remoteAlias,
        remoteName: opts.remoteName,
        kind: opts.kind,
        mode: opts.mode,
        status: opts.kind === 'demo' ? 'connected' : 'connecting',
        startedAt: Date.now(),
        os: opts.os,
        osLabel: opts.osLabel,
        monitors: opts.monitors || 1,
        demoMachine: opts.demoMachine,
        unattendedUsed: opts.unattendedUsed,
        initialPrivacy: opts.initialPrivacy,
        initialAutoRecord: opts.initialAutoRecord,
        password: opts.password,
      };
      setSessions((prev) => [...prev, newTab]);
      setActiveTabId(tabId);
    },
    []
  );

  const handleConnect = useCallback(
    async (
      rawTarget: string,
      mode: 'control' | 'screen_only' | 'file_transfer' = 'control',
      extra?: { autoRecord?: boolean }
    ) => {
      const cleaned = rawTarget.trim();
      if (!cleaned) return;
      if (normalizeDeskId(cleaned) === normalizeDeskId(localDeskId)) {
        notify(
          'That is this tab’s own Desk ID',
          'Click "2nd Peer Tab" to test real WebRTC screen sharing between two tabs!',
          'warning'
        );
        return;
      }

      try {
        const res = await api.lookup(cleaned);
        if (!res.found) {
          notify(
            'Desk ID not found online',
            'Try an Instant Demo ID (901 442 810, 734 218 509, 615 883 204) or open a 2nd Peer Tab.',
            'warning'
          );
          return;
        }
        if (!res.online || res.kind === 'saved_offline') {
          notify(
            `${res.name || cleaned} is offline`,
            'Start SwiftDesk in a browser or run swiftdesk_agent.py on that machine to bring it online.',
            'warning'
          );
          return;
        }

        if (res.requiresPassword) {
          setPasswordModal({
            targetId: res.id!,
            targetName: res.name || res.id!,
            kind: res.kind!,
            mode,
            hint: res.passwordHint,
            lookupData: { ...res, autoRecord: extra?.autoRecord },
          });
          return;
        }

        openSessionTab({
          remoteId: res.id!,
          remoteAlias: res.alias || '',
          remoteName: res.name || res.id!,
          kind: res.kind!,
          mode,
          os: res.os || 'linux',
          osLabel: res.osLabel || 'Remote Desk',
          monitors: res.monitors || 1,
          demoMachine: res.machine,
          initialPrivacy: Boolean(res.autoPrivacy),
          initialAutoRecord: Boolean(extra?.autoRecord),
        });
      } catch (err: any) {
        notify('Connection lookup failed', err.message, 'error');
      }
    },
    [localDeskId, notify, openSessionTab]
  );

  useEffect(() => {
    if (autoConnectDoneRef.current || authRequiredGate || demoMachines.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const target = params.get('connect');
    if (target) {
      autoConnectDoneRef.current = true;
      handleConnect(target, 'control');
    }
  }, [authRequiredGate, demoMachines.length, handleConnect]);

  const handleSubmitPassword = async (password: string) => {
    if (!passwordModal) return;
    setPasswordModal((m) => (m ? { ...m, loading: true, error: undefined } : null));
    try {
      const check = await api.verifyUnattended(passwordModal.targetId, password, localDeskId);
      if (!check.authorized) {
        setPasswordModal((m) =>
          m ? { ...m, loading: false, error: 'Incorrect password / PIN. Please try again.' } : null
        );
        return;
      }
      const d = passwordModal.lookupData;
      const shouldPrivacy = Boolean(
        d.autoPrivacy || check.config?.autoPrivacy || settings.defaultPrivacyOnUnattended
      );
      openSessionTab({
        remoteId: passwordModal.targetId,
        remoteAlias: d.alias || '',
        remoteName: passwordModal.targetName,
        kind: passwordModal.kind,
        mode: passwordModal.mode,
        os: d.os || 'linux',
        osLabel: d.osLabel || 'Remote Desk',
        monitors: d.monitors || 1,
        demoMachine: d.machine,
        unattendedUsed: true,
        initialPrivacy: shouldPrivacy,
        initialAutoRecord: Boolean(d.autoRecord || check.config?.autoRecord),
        password,
      });
      setPasswordModal(null);
      notify(
        'Unattended access verified',
        `Authenticated with scrypt password · ${shouldPrivacy ? 'Privacy Mode enabled' : 'Ready'}`,
        'success'
      );
    } catch (err: any) {
      setPasswordModal((m) => (m ? { ...m, loading: false, error: err.message } : null));
    }
  };

  const handleUpdateSession = useCallback((tabId: string, patch: Partial<SessionTab>) => {
    setSessions((prev) => prev.map((s) => (s.tabId === tabId ? { ...s, ...patch } : s)));
  }, []);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setSessions((prev) => {
        const next = prev.filter((s) => s.tabId !== tabId);
        if (activeTabId === tabId) {
          setActiveTabId(next.length > 0 ? next[next.length - 1].tabId : 'home');
        }
        return next;
      });
    },
    [activeTabId]
  );

  const handleRegenerateId = () => {
    const newId = generateRandomDeskId();
    const params = new URLSearchParams(window.location.search);
    if (params.get('newpeer') === '1') sessionStorage.setItem('swiftdesk_tab_peer_id', newId);
    else localStorage.setItem('swiftdesk_local_id', newId);
    setLocalDeskId(newId);
    notify('Fresh Desk ID generated', formatDeskId(newId), 'success');
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const prev = settings;
    setSettings((cur) => ({
      ...cur,
      ...patch,
      branding: patch.branding ? { ...cur.branding, ...patch.branding } : cur.branding,
    }));
    try {
      const updated = await api.updateSettings(patch);
      setSettings(updated);
    } catch (err: any) {
      setSettings(prev);
      notify('Settings update failed', err.message, 'error');
    }
  };

  const lang: LangCode = settings.language === 'ta' ? 'ta' : 'en';
  const branding: BrandingConfig = settings.branding || DEFAULT_BRANDING;

  const toggleLanguage = () => {
    const next: LangCode = lang === 'en' ? 'ta' : 'en';
    if (authRequiredGate) {
      setSettings((s) => ({ ...s, language: next }));
    } else {
      handleUpdateSettings({ language: next });
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    notify('Signed out', undefined, 'info');
    if (settings.requireLogin) {
      setAuthRequiredGate(true);
      setSessions([]);
      setActiveTabId('home');
    }
  };

  // Full-screen private server login gate when requireLogin === true
  if (authRequiredGate) {
    return (
      <>
        <AuthModal
          isGate
          user={null}
          branding={branding}
          lang={lang}
          onToggleLang={toggleLanguage}
          onAuthSuccess={(u) => {
            setUser(u);
            setAuthRequiredGate(false);
            loadBootstrap(localDeskId);
          }}
          onLogout={handleLogout}
          onNotify={notify}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  // All permissions ON by default — profile acts as an overlay, never a restriction.
  const activeProfilePerms = ALL_PERMS_ON(
    profiles.find((p) => p.id === (incomingCall?.profileId || unattendedConfig?.profileId))
      ?.permissions
  );

  const liveAgentsCount = onlinePeers.filter((p) => p.role === 'agent').length;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#f4f6f9] dark:bg-[#0b0e14]">
      <TopBar
        sessions={sessions}
        activeTabId={activeTabId}
        onSelectTab={setActiveTabId}
        onCloseTab={handleCloseTab}
        onOpenSettings={() => {
          setActiveTabId('home');
          setNav('settings');
        }}
        relayStatus={relayStatus}
        rttMs={rttMs}
        onlineCount={onlinePeers.length}
        theme={settings.theme}
        onToggleTheme={() =>
          handleUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
        lang={lang}
        onToggleLang={toggleLanguage}
        branding={branding}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)}
        hostingPeerId={hostingPeerId}
        onStopHosting={() => stopHosting(true)}
      />

      {IS_EMBEDDED && (
        <div className="px-3 py-1.5 bg-amber-500/15 border-b border-amber-500/30 text-[11px] text-amber-200 flex items-center justify-between gap-2 shrink-0">
          <span className="flex items-center gap-1.5 min-w-0">
            <Monitor className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">
              <strong>Preview mode:</strong> browsers block screen capture inside an embedded
              frame. Use an installed agent for real control, or open in a new tab to test
              browser screen sharing.
            </span>
          </span>
          <button
            onClick={() => window.open(window.location.href, '_blank', 'noopener')}
            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold text-[10.5px] hover:bg-amber-300"
          >
            <ExternalLink className="w-3 h-3" />
            Open in new tab
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <div className={`flex-1 flex min-h-0 w-full ${activeTabId === 'home' ? 'flex' : 'hidden'}`}>
          <Sidebar
            active={nav}
            onSelect={setNav}
            recordingsCount={recordings.length}
            devicesCount={devices.length}
            unattendedEnabled={Boolean(unattendedConfig?.enabled)}
            agentsCount={liveAgentsCount}
            lang={lang}
            branding={branding}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
          />

          <main className="flex-1 min-w-0 h-full overflow-hidden">
            {nav === 'home' && (
              <HomeView
                localDeskId={localDeskId}
                unattendedConfig={unattendedConfig}
                demoMachines={demoMachines}
                devices={devices}
                onlinePeers={settings.enableDiscovery ? onlinePeers : []}
                lang={lang}
                onConnect={(target, m) => handleConnect(target, m)}
                onToggleFavorite={async (d) => {
                  const upd = await api.updateDevice(d.id, { favorite: !d.favorite });
                  setDevices((prev) =>
                    prev.map((x) => (x.id === d.id ? { ...x, favorite: upd.favorite } : x))
                  );
                }}
                onNavigate={setNav}
                onRegenerateId={handleRegenerateId}
                onNotify={notify}
                recordingsCount={recordings.length}
              />
            )}

            {nav === 'address-book' && (
              <AddressBookView
                devices={devices}
                onConnect={(target, m) => handleConnect(target, m)}
                onAddDevice={async (payload) => {
                  const created = await api.addDevice(payload);
                  setDevices((prev) => [created, ...prev.filter((d) => d.id !== created.id)]);
                  notify('Device saved', `${created.name} added to Address Book`, 'success');
                }}
                onUpdateDevice={async (id, payload) => {
                  const updated = await api.updateDevice(id, payload);
                  setDevices((prev) =>
                    prev.map((d) => (d.id === id ? { ...d, ...updated } : d))
                  );
                }}
                onDeleteDevice={async (id) => {
                  await api.deleteDevice(id);
                  setDevices((prev) => prev.filter((d) => d.id !== id));
                  notify('Device removed', formatDeskId(id), 'info');
                }}
              />
            )}

            {nav === 'unattended' && (
              <UnattendedView
                localDeskId={localDeskId}
                config={unattendedConfig}
                profiles={profiles}
                onSave={async (patch) => {
                  const saved = await api.saveUnattended(localDeskId, patch);
                  setUnattendedConfig(saved);
                  signaling.updateRegistration({ alias: saved.alias });
                }}
                onTestDemoUnattended={() => handleConnect('734218509', 'control')}
                onNotify={notify}
              />
            )}

            {nav === 'recordings' && (
              <RecordingsView
                recordings={recordings}
                storageConfig={storageConfig}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onDeleteRecording={async (id) => {
                  await api.deleteRecording(id);
                  setRecordings((prev) => prev.filter((r) => r.id !== id));
                  notify('Recording deleted', undefined, 'info');
                }}
                onRefreshRecordings={async () => {
                  const list = await api.listRecordings();
                  setRecordings(list);
                }}
                onOpenStorageSettings={() => {
                  setSettingsTab('storage');
                  setNav('settings');
                }}
                onLaunchAndRecordDemo={() =>
                  handleConnect('901442810', 'control', { autoRecord: true })
                }
                onNotify={notify}
              />
            )}

            {nav === 'files' && (
              <FileTransferView
                demoMachines={demoMachines}
                localDeskId={localDeskId}
                onNotify={notify}
              />
            )}

            {nav === 'download' && (
              <DownloadCenter
                localDeskId={localDeskId}
                relayWsUrl={relayWsUrl}
                onlinePeers={onlinePeers}
                unattendedConfig={unattendedConfig}
                branding={branding}
                lang={lang}
                onConnect={(target, m) => handleConnect(target, m)}
                onOpenUnattended={() => setNav('unattended')}
                onNotify={notify}
              />
            )}

            {nav === 'agent' && (
              <AgentDownloadView
                relayWsUrl={relayWsUrl}
                onlinePeers={onlinePeers}
                lang={lang}
                onConnect={(target, m) => handleConnect(target, m)}
                onNotify={notify}
              />
            )}

            {nav === 'settings' && (
              <SettingsView
                settings={settings}
                storageConfig={storageConfig}
                initialTab={settingsTab}
                auditLogs={auditLogs}
                user={user}
                lang={lang}
                onUpdateSettings={handleUpdateSettings}
                onStorageConfigChanged={(cfg) => setStorageConfig(cfg)}
                onRefreshRecordings={async () => setRecordings(await api.listRecordings())}
                onRefreshAudit={async () => setAuditLogs(await api.listAudit())}
                onClearAudit={async () => {
                  await api.clearAudit();
                  setAuditLogs([]);
                  notify('Audit logs cleared', undefined, 'info');
                }}
                onOpenAuth={() => setAuthModalOpen(true)}
                onNotify={notify}
              />
            )}
          </main>
        </div>

        {sessions.map((s) => (
          <SessionViewer
            key={s.tabId}
            session={s}
            localDeskId={localDeskId}
            settings={settings}
            isActive={activeTabId === s.tabId}
            onUpdateSession={handleUpdateSession}
            onDisconnect={handleCloseTab}
            onRecordingSaved={(rec) => setRecordings((prev) => [rec, ...prev])}
            onOpenRecordings={() => {
              setActiveTabId('home');
              setNav('recordings');
            }}
            onNotify={notify}
            onOpenDownload={() => {
              setActiveTabId('home');
              setNav('download');
            }}
          />
        ))}
      </div>

      {/* Host-side floating remote operator cursor laser indicator */}
      {hostingPeerId && hostRemoteCursor.visible && !hostPrivacyActive && (
        <div
          className="pointer-events-none fixed z-[70] transition-transform duration-75"
          style={{ left: `${hostRemoteCursor.x * 100}%`, top: `${hostRemoteCursor.y * 100}%` }}
        >
          <div className="w-4 h-4 -ml-2 -mt-2 rounded-full bg-brand-500/80 ring-4 ring-brand-500/30 shadow-lg" />
          <span className="ml-3 px-1.5 py-0.5 rounded bg-brand-500 text-white text-[9.5px] font-mono font-bold shadow">
            {formatDeskId(hostingPeerId)}
          </span>
        </div>
      )}

      {/* Host-side Privacy Curtain */}
      <PrivacyCurtain
        active={hostPrivacyActive}
        operatorId={hostingPeerId || ''}
        message={hostPrivacyMsg}
        branding={branding}
        onUnlock={() => {
          setHostPrivacyActive(false);
          if (hostingPeerId) {
            signaling.send({ type: 'privacy-toggle', to: hostingPeerId, enabled: false });
          }
        }}
      />

      {/* User Account / Login Modal */}
      {authModalOpen && (
        <AuthModal
          user={user}
          branding={branding}
          lang={lang}
          onToggleLang={toggleLanguage}
          onAuthSuccess={(u) => {
            setUser(u);
            loadBootstrap(localDeskId);
          }}
          onLogout={handleLogout}
          onClose={() => setAuthModalOpen(false)}
          onNotify={notify}
        />
      )}

      {/* Incoming Call Modal */}
      {incomingCall && (
        <IncomingCallModal
          call={incomingCall}
          initialPermissions={activeProfilePerms}
          onAccept={handleAcceptCall}
          onReject={handleRejectCall}
        />
      )}

      {/* Unattended Password Auth Modal */}
      {passwordModal && (
        <PasswordPromptModal
          targetId={passwordModal.targetId}
          targetName={passwordModal.targetName}
          hint={passwordModal.hint}
          error={passwordModal.error}
          loading={passwordModal.loading}
          onSubmit={handleSubmitPassword}
          onCancel={() => setPasswordModal(null)}
          onInteractiveFallback={
            passwordModal.kind === 'peer'
              ? () => {
                  const d = passwordModal.lookupData;
                  openSessionTab({
                    remoteId: passwordModal.targetId,
                    remoteAlias: d.alias || '',
                    remoteName: passwordModal.targetName,
                    kind: 'peer',
                    mode: passwordModal.mode,
                    os: d.os || 'browser',
                    osLabel: d.osLabel || 'Web Browser',
                    monitors: 1,
                  });
                  setPasswordModal(null);
                }
              : undefined
          }
        />
      )}

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
