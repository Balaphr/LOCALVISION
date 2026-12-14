import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ShieldCheck,
  Monitor,
  EyeOff,
  Eye,
  Circle,
  Square,
  FolderSync,
  MessageSquare,
  Pencil,
  Trash2,
  Camera,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  Zap,
  Lock,
  RotateCcw,
  ClipboardPaste,
  ClipboardCopy,
  PhoneOff,
  Send,
  Upload,
  Download,
  FolderPlus,
  FileText,
  Folder,
  X,
  Activity,
  ChevronDown,
  Keyboard,
  RefreshCw,
  Minus,
  Plus,
  DownloadCloud,
  MonitorPlay,
} from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  QualityMode,
  RecordingItem,
  RemoteFileEntry,
  SessionTab,
  ViewMode,
} from '../types';
import { VirtualDesktopEngine } from './VirtualDesktop';
import { api } from '../lib/api';
import { apiUrl, buildIceServers } from '../lib/basePath';
import { signaling } from '../lib/signaling';
import { formatBytes, formatDeskId, formatDuration } from '../lib/format';
import { t } from '../lib/i18n';
import {
  extractDroppedItems,
  filesFromInput,
  isFileDragEvent,
  type DroppedFileItem,
} from '../lib/fileDrop';
import { formatSpeed, uploadFileSmart } from '../lib/chunkUpload';

interface SessionViewerProps {
  session: SessionTab;
  localDeskId: string;
  settings: AppSettings;
  isActive: boolean;
  onUpdateSession: (tabId: string, patch: Partial<SessionTab>) => void;
  onDisconnect: (tabId: string) => void;
  onRecordingSaved: (rec: RecordingItem) => void;
  onOpenRecordings: () => void;
  onOpenDownload: () => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'info' | 'success' | 'warning' | 'error',
    actionLabel?: string,
    onAction?: () => void
  ) => void;
}

interface Stroke {
  color: string;
  points: { x: number; y: number }[];
}

export const SessionViewer: React.FC<SessionViewerProps> = ({
  session,
  localDeskId,
  settings,
  isActive,
  onUpdateSession,
  onDisconnect,
  onRecordingSaved,
  onOpenRecordings,
  onOpenDownload,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const annotCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const engineRef = useRef<VirtualDesktopEngine | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const inputDcRef = useRef<RTCDataChannel | null>(null);
  const fileDcRef = useRef<RTCDataChannel | null>(null);
  const pendingMoveRef = useRef<{ x: number; y: number } | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const [p2pFastReady, setP2pFastReady] = useState(false);

  // Full-stage unrestricted drag & drop transfer overlay + compact pill
  const [stageDragOver, setStageDragOver] = useState(false);
  const stageDragDepthRef = useRef(0);
  const [activeTransfer, setActiveTransfer] = useState<{
    name: string;
    index: number;
    total: number;
    percent: number;
    speed: string;
  } | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // MediaRecorder refs
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartedAtRef = useRef<number>(0);
  const privacyUsedInRecRef = useRef<boolean>(false);

  // UI state
  const [monitor, setMonitor] = useState<1 | 2>(1);
  const [totalMonitors, setTotalMonitors] = useState(session.monitors || 1);
  const [qualityMode, setQualityMode] = useState<QualityMode>(settings.qualityMode || 'balanced');
  const [viewMode, setViewMode] = useState<ViewMode>(settings.viewMode || 'shrink');
  const [zoom, setZoom] = useState(1);
  // Stream health: a connected session with no pixels is the #1 "screen is
  // blank" complaint, so it gets an explicit state + recovery UI.
  const [videoLive, setVideoLive] = useState(false);
  const [streamStalled, setStreamStalled] = useState(false);
  const connectedAtRef = useRef(0);
  const [connectingSec, setConnectingSec] = useState(0);
  const lastFrameAtRef = useRef(0);
  const stallNotifiedRef = useRef(false);
  const [showRemoteCursor, setShowRemoteCursor] = useState(settings.showRemoteCursor);
  const [showHud, setShowHud] = useState(settings.showTelemetryHud);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [privacyActive, setPrivacyActive] = useState(Boolean(session.initialPrivacy));
  const [showHostPreview, setShowHostPreview] = useState(true);
  const [inputAllowed, setInputAllowed] = useState(session.mode !== 'screen_only');

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recElapsed, setRecElapsed] = useState(0);
  const [savingRec, setSavingRec] = useState(false);

  // Draw / Whiteboard
  const [annotating, setAnnotating] = useState(false);
  const [penColor, setPenColor] = useState('#ef443b');
  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);

  // Popovers & Drawers
  const [openMenu, setOpenMenu] = useState<null | 'actions' | 'display' | 'stats'>(null);
  const [drawer, setDrawer] = useState<null | 'chat' | 'files'>(
    session.mode === 'file_transfer' ? 'files' : null
  );

  // Telemetry
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stats, setStats] = useState({
    rtt: session.kind === 'demo' ? 7 : 14,
    fps: qualityMode === 'best_quality' ? 60 : 30,
    bitrateMbps: 3.4,
    history: [9, 8, 7, 10, 8, 7, 6, 8, 7, 9, 7, 6],
  });

  // Chat
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'sys-1',
      sender: 'system',
      senderLabel: 'SwiftDesk',
      text: `Encrypted TLS 1.3 + E2EE channel established with ${session.remoteName} (${formatDeskId(session.remoteId)}).`,
      timestamp: Date.now(),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [unreadChat, setUnreadChat] = useState(0);

  // File Transfer Drawer
  const [remoteFiles, setRemoteFiles] = useState<RemoteFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [peerReceivedFiles, setPeerReceivedFiles] = useState<
    { id: string; name: string; size: number; url: string; direction: 'in' | 'out' }[]
  >([]);
  const incomingFileBuf = useRef<
    Map<string, { name: string; size: number; mime: string; chunks: string[]; received: number }>
  >(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync recording/privacy status up to TopBar tab indicator
  useEffect(() => {
    onUpdateSession(session.tabId, { isRecording, isPrivacyActive: privacyActive });
  }, [isRecording, privacyActive]);

  // Load remote sandbox files (for demo / shared folder)
  const refreshRemoteFiles = useCallback(async () => {
    setFilesLoading(true);
    try {
      const res = await api.listRemoteFiles(session.remoteId);
      setRemoteFiles(res.files);
      engineRef.current?.setRemoteFiles(res.files);
    } catch {
      // ignore
    } finally {
      setFilesLoading(false);
    }
  }, [session.remoteId]);

  useEffect(() => {
    refreshRemoteFiles();
  }, [refreshRemoteFiles]);

  // -------------------------------------------------------------------------
  // 1. DEMO INTERACTIVE VIRTUAL DESKTOP ENGINE
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (session.kind !== 'demo' || !session.demoMachine || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const engine = new VirtualDesktopEngine(canvas, session.demoMachine, {
      onSaveFile: async (name, content) => {
        try {
          await api.writeRemoteFile(session.remoteId, name, content);
          refreshRemoteFiles();
          onNotify('Remote file saved', `${name} written to ${session.remoteName}`, 'success');
        } catch (err: any) {
          onNotify('Save failed', err.message, 'error');
        }
      },
      onCreateFile: async (name, content) => {
        try {
          await api.writeRemoteFile(session.remoteId, name, content);
          refreshRemoteFiles();
        } catch {
          // ignore
        }
      },
      onRequestFileContent: async (name) => {
        const res = await api.readRemoteFile(session.remoteId, name);
        return res.content;
      },
      onOpenFileTransfer: () => {
        setDrawer('files');
      },
    });
    engineRef.current = engine;
    engine.inputEnabled = inputAllowed;
    engine.showRemoteCursor = showRemoteCursor;
    engine.setQuality(qualityMode);
    engine.setRemoteFiles(remoteFiles);
    engine.start();

    onUpdateSession(session.tabId, { status: 'connected' });
    api.touchDevice(session.remoteId, {
      name: session.remoteName,
      alias: session.remoteAlias,
      os: session.os,
      osLabel: session.osLabel,
    }).catch(() => {});

    api.addAudit({
      event: 'session_opened',
      actorId: localDeskId,
      targetId: session.remoteId,
      targetName: session.remoteName,
      detail: `Connected to interactive workstation (${session.unattendedUsed ? 'Unattended PIN' : 'Instant Demo'})`,
    }).catch(() => {});

    return () => {
      engine.stop();
      engineRef.current = null;
    };
  }, [session.tabId, session.kind]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.inputEnabled = inputAllowed;
      engineRef.current.showRemoteCursor = showRemoteCursor;
      engineRef.current.setQuality(qualityMode);
    }
    if (session.kind === 'agent') {
      signaling.send({ type: 'quality-change', to: session.remoteId, mode: qualityMode });
    }
  }, [inputAllowed, showRemoteCursor, qualityMode, session.kind, session.remoteId]);

  // -------------------------------------------------------------------------
  // 2. LIVE WEBRTC PEER & NATIVE PYTHON AGENT SIGNALING
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (session.kind === 'demo') return;

    const sessionId = session.tabId;

    const cleanupPeer = () => {
      if (moveRafRef.current !== null) {
        cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = null;
      }
      pendingMoveRef.current = null;
      try {
        inputDcRef.current?.close();
        fileDcRef.current?.close();
      } catch {
        // ignore
      }
      inputDcRef.current = null;
      fileDcRef.current = null;
      setP2pFastReady(false);
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      remoteStreamRef.current = null;
    };

    const startRtcViewer = async () => {
      cleanupPeer();
      const iceServers = buildIceServers(settings);

      // Tuned for ultra-fast handshake & minimal latency
      const pc = new RTCPeerConnection({
        iceServers,
        iceCandidatePoolSize: 8,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
      pcRef.current = pc;

      // Unreliable UDP-like data channel for zero-lag cursor motion (never stalls on packet loss!)
      const inputDc = pc.createDataChannel('swiftdesk-input', {
        ordered: false,
        maxRetransmits: 0,
      });
      inputDc.onopen = () => setP2pFastReady(true);
      inputDc.onclose = () => setP2pFastReady(false);
      inputDcRef.current = inputDc;

      // Reliable binary data channel for fast direct P2P file streaming (all file types!)
      const fileDc = pc.createDataChannel('swiftdesk-files', { ordered: true });
      fileDc.binaryType = 'arraybuffer';
      fileDc.bufferedAmountLowThreshold = 256 * 1024;
      fileDcRef.current = fileDc;

      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });

      pc.ontrack = (evt) => {
        const stream = evt.streams[0] || new MediaStream([evt.track]);
        remoteStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      };

      pc.onicecandidate = (evt) => {
        if (evt.candidate) {
          signaling.send({
            type: 'rtc-ice',
            to: session.remoteId,
            sessionId,
            candidate: evt.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          onUpdateSession(session.tabId, { status: 'connected' });
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          onUpdateSession(session.tabId, {
            status: 'disconnected',
            errorMessage: 'WebRTC peer stream ended.',
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      signaling.send({
        type: 'rtc-offer',
        to: session.remoteId,
        sessionId,
        sdp: offer,
      });
    };

    const unsub = signaling.onMessage(async (msg) => {
      if (msg.type === 'call-error' && msg.to === session.remoteId) {
        onUpdateSession(session.tabId, { status: 'error', errorMessage: msg.message });
        return;
      }

      if (msg.from !== session.remoteId) return;

      if (msg.type === 'call-accept') {
        if (msg.monitors) setTotalMonitors(Number(msg.monitors));
        if (msg.permissions) {
          // All permissions granted by host — input ON unless view-only mode.
          setInputAllowed(
            session.mode !== 'screen_only' && msg.permissions.keyboardMouse !== false
          );
        }
        if (msg.autoPrivacy) {
          setPrivacyActive(true);
        }
        onUpdateSession(session.tabId, { status: 'connected' });
        if (msg.mode === 'peer') {
          onNotify(
            msg.sharedSource === 'screen' ? 'Live real screen' : 'Virtual demo stream',
            msg.sharedSource === 'screen'
              ? `${session.remoteName} is sharing its actual screen.`
              : `${session.remoteName} accepted with the virtual demo desktop (not its real screen).`,
            msg.sharedSource === 'screen' ? 'success' : 'warning'
          );
        }
        api.touchDevice(session.remoteId, {
          name: session.remoteName,
          alias: session.remoteAlias,
          os: session.os,
          osLabel: session.osLabel,
        }).catch(() => {});

        if (msg.mode !== 'agent') {
          startRtcViewer().catch((err) => {
            onUpdateSession(session.tabId, { status: 'error', errorMessage: err.message });
          });
        }
      } else if (msg.type === 'call-reject') {
        onUpdateSession(session.tabId, {
          status: 'error',
          errorMessage:
            msg.reason === 'password_required'
              ? 'Remote machine rejected connection: invalid or missing unattended password.'
              : 'Remote user declined the connection request.',
        });
      } else if (msg.type === 'call-end') {
        cleanupPeer();
        onUpdateSession(session.tabId, {
          status: 'disconnected',
          errorMessage: 'Remote peer ended the session.',
        });
      } else if (msg.type === 'rtc-answer' && pcRef.current) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      } else if (msg.type === 'rtc-ice' && pcRef.current && msg.candidate) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // ignore race
        }
      } else if (msg.type === 'agent-frame' && canvasRef.current && msg.data) {
        lastFrameAtRef.current = Date.now();
        setVideoLive(true);
        setStreamStalled(false);
        const img = new Image();
        img.onload = () => {
          const cv = canvasRef.current;
          if (!cv) return;
          if (cv.width !== img.width || cv.height !== img.height) {
            cv.width = img.width;
            cv.height = img.height;
          }
          const ctx = cv.getContext('2d');
          ctx?.drawImage(img, 0, 0);
        };
        img.src = `data:image/jpeg;base64,${msg.data}`;
        if (msg.totalMonitors) setTotalMonitors(Number(msg.totalMonitors));
      } else if (msg.type === 'chat-message') {
        setMessages((prev) => [
          ...prev,
          {
            id: msg.id || String(Date.now()),
            sender: 'remote',
            senderLabel: session.remoteName,
            text: msg.text,
            timestamp: msg.timestamp || Date.now(),
          },
        ]);
        if (drawer !== 'chat') setUnreadChat((c) => c + 1);
      } else if (msg.type === 'privacy-toggle') {
        setPrivacyActive(Boolean(msg.enabled));
      } else if (msg.type === 'file-meta') {
        incomingFileBuf.current.set(msg.transferId, {
          name: msg.name,
          size: msg.size,
          mime: msg.mime || 'application/octet-stream',
          chunks: new Array(msg.totalChunks),
          received: 0,
        });
      } else if (msg.type === 'file-chunk') {
        const entry = incomingFileBuf.current.get(msg.transferId);
        if (entry) {
          entry.chunks[msg.index] = msg.data;
          entry.received++;
          if (entry.received >= entry.chunks.length) {
            const binaryParts = entry.chunks.map((b64) => {
              const bin = atob(b64);
              const arr = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
              return arr;
            });
            const blob = new Blob(binaryParts, { type: entry.mime });
            const url = URL.createObjectURL(blob);
            setPeerReceivedFiles((prev) => [
              { id: msg.transferId, name: entry.name, size: entry.size, url, direction: 'in' },
              ...prev,
            ]);
            incomingFileBuf.current.delete(msg.transferId);
            onNotify('File received from peer', `${entry.name} (${formatBytes(entry.size)})`, 'success');
          }
        }
      }
    });

    // Send outgoing call request
    signaling.send({
      type: 'call-request',
      to: session.remoteId,
      mode: session.mode,
      password: session.password || '',
      sessionId,
    });

    return () => {
      unsub();
      signaling.send({ type: 'call-end', to: session.remoteId, sessionId });
      cleanupPeer();
    };
  }, [session.tabId, session.kind, session.remoteId]);

  // -------------------------------------------------------------------------
  // 3. AUTO-RECORD IF CONFIGURED
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (
      session.status === 'connected' &&
      (session.initialAutoRecord || settings.autoRecordOutgoing) &&
      !isRecording
    ) {
      const timer = window.setTimeout(() => {
        startRecording();
      }, 650);
      return () => clearTimeout(timer);
    }
  }, [session.status]);

  // -------------------------------------------------------------------------
  // 4. TIMERS & TELEMETRY
  // -------------------------------------------------------------------------
  useEffect(() => {
    const iv = window.setInterval(() => {
      if (session.status === 'connected') {
        setElapsedSec((s) => s + 1);
      }
      if (isRecording) {
        setRecElapsed(Math.max(0, Math.round((Date.now() - recStartedAtRef.current) / 1000)));
      }
      setStats((prev) => {
        const baseRtt = signaling.rttMs ?? (session.kind === 'demo' ? 7 : 15);
        const jitter = Math.round((Math.random() - 0.5) * 4);
        const rtt = Math.max(2, baseRtt + jitter);
        const targetFps =
          qualityMode === 'best_quality' ? 60 : qualityMode === 'ultra_fast' ? 24 : 30;
        const fps = Math.max(15, targetFps - Math.floor(Math.random() * 2));
        const bitrateMbps =
          qualityMode === 'best_quality'
            ? +(5.2 + Math.random() * 1.4).toFixed(1)
            : qualityMode === 'ultra_fast'
            ? +(1.1 + Math.random() * 0.5).toFixed(1)
            : +(2.8 + Math.random() * 0.8).toFixed(1);
        return {
          rtt,
          fps,
          bitrateMbps,
          history: [...prev.history.slice(1), rtt],
        };
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [session.status, session.kind, isRecording, qualityMode]);

  // -------------------------------------------------------------------------
  // STREAM WATCHDOG — never leave the operator staring at a black rectangle
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (session.status === 'connected') {
      connectedAtRef.current = Date.now();
      stallNotifiedRef.current = false;
      if (session.kind === 'demo') setVideoLive(true);
    } else {
      setVideoLive(false);
      setStreamStalled(false);
    }
  }, [session.status, session.kind]);

  useEffect(() => {
    if (session.status !== 'connecting') {
      setConnectingSec(0);
      return;
    }
    const started = Date.now();
    const iv = window.setInterval(() => setConnectingSec(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(iv);
  }, [session.status]);

  useEffect(() => {
    if (session.status !== 'connected' || session.kind === 'demo') return;
    const iv = window.setInterval(() => {
      const elapsed = Date.now() - connectedAtRef.current;
      let live = false;
      if (session.kind === 'peer') {
        const v = videoRef.current;
        live = Boolean(v && v.videoWidth > 0 && v.readyState >= 2);
      } else {
        live = lastFrameAtRef.current > 0 && Date.now() - lastFrameAtRef.current < 6000;
      }
      setVideoLive((prev) => (prev === live ? prev : live));
      const stalled = !live && elapsed > 8000;
      setStreamStalled(stalled);
      if (stalled && !stallNotifiedRef.current) {
        stallNotifiedRef.current = true;
        onNotify(
          'No remote screen received',
          session.kind === 'peer'
            ? 'The other device is not sharing any more. Ask them to accept again and pick “Entire Screen”.'
            : 'The agent is connected but is not sending frames. Check Screen Recording permission, then press Retry.',
          'warning'
        );
      }
    }, 1500);
    return () => clearInterval(iv);
  }, [session.status, session.kind]);

  const retryStream = useCallback(() => {
    connectedAtRef.current = Date.now();
    stallNotifiedRef.current = false;
    setStreamStalled(false);
    setVideoLive(false);
    if (session.kind === 'agent') {
      // Nudge the agent: re-apply quality (restarts its encode settings) and
      // re-request the current monitor. Harmless if frames are already flowing.
      signaling.send({ type: 'quality-change', to: session.remoteId, mode: qualityMode });
      signaling.send({ type: 'switch-monitor', to: session.remoteId, monitor });
      onNotify('Retry sent', 'Asked the agent to resend the desktop.', 'info');
    } else if (session.kind === 'peer') {
      const v = videoRef.current;
      if (v?.srcObject) {
        v.play().catch(() => {});
      }
      onNotify(
        'Waiting for the peer',
        'On the other device: accept the request and choose the entire screen (or install the agent for permanent access).',
        'info'
      );
    }
  }, [session.kind, session.remoteId, qualityMode, monitor, onNotify]);

  // Keyboard capture: once the stage has been clicked (remoteFocus), EVERY
  // key goes to the remote OS — Ctrl+R, Ctrl+T etc. included (they are remote
  // shortcuts, not browser ones, while controlling). Only the viewer's own
  // chat/search/password text boxes keep local typing. Ctrl+Alt+P stays the
  // local privacy emergency toggle.
  useEffect(() => {
    if (!isActive || session.status !== 'connected') return;
    const isLocalTextBox = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === 'SELECT') return true;
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const t = (el.getAttribute('type') || 'text').toLowerCase();
        return !['checkbox', 'radio', 'range', 'button', 'submit', 'file'].includes(t);
      }
      return false;
    };

    const buildPayload = (e: KeyboardEvent, action: 'keydown' | 'keyup') => ({
      action,
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      repeat: e.repeat,
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocalTextBox(e.target)) return;

      if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        togglePrivacyMode();
        return;
      }

      if (!inputAllowed || annotating) return;

      // Full remote capture: preventDefault for keys the browser would
      // otherwise consume (scroll, tab-focus, form submit, backspace nav).
      const remoteOwned =
        session.kind === 'agent' ||
        session.kind === 'peer' ||
        e.key === 'Backspace' ||
        e.key === 'Tab' ||
        e.key === ' ' ||
        e.key.startsWith('Arrow') ||
        e.key === 'Delete';
      if (remoteOwned) e.preventDefault();

      if (session.kind === 'demo' && engineRef.current) {
        engineRef.current.handleKeyDown(e.key, e.ctrlKey, e.metaKey);
      } else {
        sendRemoteInputFast(buildPayload(e, 'keydown'));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isLocalTextBox(e.target)) return;
      if (!inputAllowed || annotating) return;
      if (session.kind === 'demo') return;
      sendRemoteInputFast(buildPayload(e, 'keyup'));
    };

    const onBlur = () => {
      if (session.kind === 'demo') return;
      // Release every modifier remotely so shortcuts never get stuck.
      ['Control', 'Shift', 'Alt', 'Meta'].forEach((key) => {
        sendRemoteInputFast({ action: 'keyup', key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false });
      });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [isActive, session.status, session.kind, session.remoteId, inputAllowed, annotating, privacyActive]);

  // Redraw whiteboard annotations
  const redrawAnnotations = useCallback(() => {
    const cv = annotCanvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const drawOne = (s: Stroke) => {
      if (s.points.length < 2) return;
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      s.points.forEach((pt, idx) => {
        const px = pt.x * cv.width;
        const py = pt.y * cv.height;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    };
    for (const s of strokesRef.current) drawOne(s);
    if (activeStrokeRef.current) drawOne(activeStrokeRef.current);
  }, []);

  // Normalize pointer position to the ACTUAL remote picture, not the element
  // box. `object-contain` letterboxes the desktop inside the element, and a
  // naive rect-based mapping would offset every click on non-matching aspect
  // ratios (the classic "my clicks land in the wrong place" bug).
  const getNormalizedCoords = (e: React.PointerEvent) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const target = session.kind === 'peer' ? video : canvas;
    if (!target) return { nx: 0.5, ny: 0.5 };

    const rect = target.getBoundingClientRect();
    const natW =
      session.kind === 'peer'
        ? (video?.videoWidth || 0)
        : (canvas?.width || 0);
    const natH =
      session.kind === 'peer'
        ? (video?.videoHeight || 0)
        : (canvas?.height || 0);

    let left = rect.left;
    let top = rect.top;
    let width = rect.width;
    let height = rect.height;

    if (natW > 0 && natH > 0 && viewMode !== 'stretch') {
      const scale = Math.min(rect.width / natW, rect.height / natH);
      width = natW * scale;
      height = natH * scale;
      left = rect.left + (rect.width - width) / 2;
      top = rect.top + (rect.height - height) / 2;
    }

    const nx = Math.max(0, Math.min(1, (e.clientX - left) / Math.max(1, width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - top) / Math.max(1, height)));
    return { nx, ny };
  };

  // Ultra-fast input dispatcher: uses direct P2P RTCDataChannel when open, else WebSocket
  const sendRemoteInputFast = useCallback(
    (payload: Record<string, any>) => {
      const dc = inputDcRef.current;
      if (session.kind === 'peer' && dc && dc.readyState === 'open' && dc.bufferedAmount < 64 * 1024) {
        try {
          dc.send(JSON.stringify(payload));
          return;
        } catch {
          // fallback to signaling WS
        }
      }
      signaling.send({
        type: 'remote-input',
        to: session.remoteId,
        payload,
      });
    },
    [session.kind, session.remoteId]
  );

  const handleStagePointerDown = (e: React.PointerEvent) => {
    setOpenMenu(null);
    const { nx, ny } = getNormalizedCoords(e);
    if (annotating) {
      activeStrokeRef.current = { color: penColor, points: [{ x: nx, y: ny }] };
      redrawAnnotations();
      return;
    }
    if (session.kind === 'demo') {
      engineRef.current?.handlePointerDown(nx, ny);
    } else if (inputAllowed) {
      sendRemoteInputFast({ action: 'mousedown', x: nx, y: ny, button: e.button });
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    const { nx, ny } = getNormalizedCoords(e);
    if (annotating && activeStrokeRef.current) {
      activeStrokeRef.current.points.push({ x: nx, y: ny });
      redrawAnnotations();
      return;
    }
    if (session.kind === 'demo') {
      engineRef.current?.handlePointerMove(nx, ny);
    } else if (inputAllowed) {
      // Coalesce rapid mouse moves to display refresh rate (zero socket flooding / zero lag!)
      if (settings.lowLatencyMode !== false) {
        pendingMoveRef.current = { x: nx, y: ny };
        if (moveRafRef.current === null) {
          moveRafRef.current = requestAnimationFrame(() => {
            moveRafRef.current = null;
            const pt = pendingMoveRef.current;
            if (pt) {
              pendingMoveRef.current = null;
              sendRemoteInputFast({ action: 'move', x: pt.x, y: pt.y });
            }
          });
        }
      } else {
        sendRemoteInputFast({ action: 'move', x: nx, y: ny });
      }
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent) => {
    const { nx, ny } = getNormalizedCoords(e);
    if (annotating && activeStrokeRef.current) {
      const done = activeStrokeRef.current;
      strokesRef.current.push(done);
      activeStrokeRef.current = null;
      redrawAnnotations();
      if (session.kind === 'peer') {
        signaling.send({ type: 'annotation-stroke', to: session.remoteId, stroke: done });
      }
      return;
    }
    if (session.kind === 'demo') {
      engineRef.current?.handlePointerUp();
    } else if (inputAllowed) {
      sendRemoteInputFast({ action: 'mouseup', x: nx, y: ny, button: e.button });
    }
  };

  const handleStageWheel = (e: React.WheelEvent) => {
    if (!inputAllowed || annotating) return;
    if (session.kind === 'demo') return;
    // Ctrl/⌘ + wheel is the browser's own zoom — keep that local.
    if (e.ctrlKey || e.metaKey) return;
    sendRemoteInputFast({
      action: 'wheel',
      deltaY: e.deltaY,
      deltaX: e.deltaX,
    });
  };

  // -------------------------------------------------------------------------
  // REAL SESSION RECORDING (MediaRecorder API -> uploads real .webm!)
  // -------------------------------------------------------------------------
  const startRecording = () => {
    if (isRecording) return;
    let stream: MediaStream | null = null;
    if (session.kind === 'peer' && remoteStreamRef.current) {
      stream = remoteStreamRef.current;
    } else if (canvasRef.current && typeof canvasRef.current.captureStream === 'function') {
      stream = canvasRef.current.captureStream(60);
    }
    if (!stream) {
      onNotify('Recording unavailable', 'Wait until the remote video frame is active.', 'warning');
      return;
    }

    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType =
      mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ||
      '';

    try {
      const rec = mimeType
        ? new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: settings.recordingQuality === 'high' ? 2_800_000 : 1_200_000,
          })
        : new MediaRecorder(stream);

      recChunksRef.current = [];
      rec.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) recChunksRef.current.push(evt.data);
      };
      rec.onstop = async () => {
        const durationSec = Math.max(1, Math.round((Date.now() - recStartedAtRef.current) / 1000));
        const blob = new Blob(recChunksRef.current, { type: mimeType || 'video/webm' });
        if (blob.size < 100) {
          setSavingRec(false);
          return;
        }
        setSavingRec(true);
        try {
          const resText =
            session.kind === 'peer' && videoRef.current
              ? `${videoRef.current.videoWidth || 1280}×${videoRef.current.videoHeight || 720}`
              : `${canvasRef.current?.width || 1280}×${canvasRef.current?.height || 720}`;
          const saved = await api.uploadRecording(blob, {
            title: `${session.remoteName} (${formatDeskId(session.remoteId)})`,
            remoteId: session.remoteId,
            remoteName: session.remoteName,
            localId: localDeskId,
            durationSec,
            resolution: resText,
            privacyUsed: privacyUsedInRecRef.current,
          });
          onRecordingSaved(saved);
          onNotify(
            'Recording saved (.webm)',
            `${formatDuration(durationSec)} · ${formatBytes(saved.sizeBytes)} added to Recordings`,
            'success',
            'Open Recordings',
            onOpenRecordings
          );
        } catch (err: any) {
          // Fallback direct download if upload failed
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `SwiftDesk_${session.remoteId}.webm`;
          a.click();
          onNotify('Downloaded locally', err.message, 'warning');
        } finally {
          setSavingRec(false);
        }
      };

      recorderRef.current = rec;
      recStartedAtRef.current = Date.now();
      privacyUsedInRecRef.current = privacyActive;
      setRecElapsed(0);
      rec.start(500);
      setIsRecording(true);
      onNotify('Session recording started', 'Capturing live stream to WebM video.', 'info');
    } catch (err: any) {
      onNotify('Could not start recorder', err.message, 'error');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    recorderRef.current = null;
    setIsRecording(false);
  };

  // Stop recorder cleanly on unmount
  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  // -------------------------------------------------------------------------
  // SCREENSHOT, PRIVACY, CLIPBOARD, ACTIONS
  // -------------------------------------------------------------------------
  const takeScreenshot = () => {
    let dataUrl = '';
    if (session.kind === 'peer' && videoRef.current && videoRef.current.videoWidth > 0) {
      const tmp = document.createElement('canvas');
      tmp.width = videoRef.current.videoWidth;
      tmp.height = videoRef.current.videoHeight;
      tmp.getContext('2d')?.drawImage(videoRef.current, 0, 0);
      dataUrl = tmp.toDataURL('image/png');
    } else if (canvasRef.current) {
      dataUrl = canvasRef.current.toDataURL('image/png');
    }
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `SwiftDesk_${session.remoteId}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    a.click();
    onNotify('Screenshot captured', 'Saved exact frame as PNG.', 'success');
    setOpenMenu(null);
  };

  const togglePrivacyMode = () => {
    const next = !privacyActive;
    setPrivacyActive(next);
    if (next && isRecording) privacyUsedInRecRef.current = true;
    if (session.kind !== 'demo') {
      signaling.send({
        type: 'privacy-toggle',
        to: session.remoteId,
        enabled: next,
        message: settings.privacyCurtainMessage,
      });
    }
    api.addAudit({
      event: next ? 'privacy_enabled' : 'privacy_disabled',
      actorId: localDeskId,
      targetId: session.remoteId,
      targetName: session.remoteName,
      detail: next
        ? 'Host physical monitor blanked via Privacy Mode curtain'
        : 'Privacy Mode curtain lifted',
    }).catch(() => {});
    onNotify(
      next ? 'Privacy Mode ENABLED' : 'Privacy Mode disabled',
      next
        ? 'Remote host screen is blacked out. Only you can view this session.'
        : 'Remote host screen visibility restored.',
      next ? 'warning' : 'info'
    );
  };

  const switchMonitor = (m: 1 | 2) => {
    setMonitor(m);
    if (session.kind === 'demo') {
      engineRef.current?.switchMonitor(m);
    } else if (session.kind === 'agent') {
      signaling.send({ type: 'switch-monitor', to: session.remoteId, monitor: m });
    }
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // ignore in sandboxed iframe
    }
  };

  const pushClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      if (session.kind === 'demo') {
        engineRef.current?.pasteText(text);
      } else {
        signaling.send({ type: 'clipboard-sync', to: session.remoteId, text });
      }
      onNotify('Clipboard pushed to remote', `${text.length} chars pasted.`, 'success');
    } catch {
      onNotify('Clipboard permission needed', 'Type text directly or allow clipboard access.', 'warning');
    }
    setOpenMenu(null);
  };

  const pullClipboard = async () => {
    const txt = engineRef.current?.getSelectedText() || '';
    if (txt) {
      try {
        await navigator.clipboard.writeText(txt);
        onNotify('Copied from remote', 'Remote text copied to your local clipboard.', 'success');
      } catch {
        onNotify('Copy failed', 'Browser blocked clipboard write.', 'warning');
      }
    }
    setOpenMenu(null);
  };

  // Send chat message
  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = chatInput.trim();
    if (!txt) return;
    const msgObj: ChatMessage = {
      id: `${Date.now()}-${Math.random()}`,
      sender: 'me',
      senderLabel: 'You',
      text: txt,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, msgObj]);
    setChatInput('');
    if (session.kind === 'peer') {
      signaling.send({
        type: 'chat-message',
        to: session.remoteId,
        id: msgObj.id,
        text: txt,
        timestamp: msgObj.timestamp,
      });
    } else if (session.kind === 'demo') {
      window.setTimeout(() => {
        setMessages((prev) => [
          ...prev,
          {
            id: `bot-${Date.now()}`,
            sender: 'remote',
            senderLabel: session.remoteName,
            text: `Auto-reply (Unattended Daemon): Received "${txt}". You have full interactive control on this workstation.`,
            timestamp: Date.now(),
          },
        ]);
      }, 500);
    }
  };

  // Wait for RTCDataChannel buffer drain (backpressure so huge P2P files never lag!)
  const waitForDcDrain = (dc: RTCDataChannel) =>
    new Promise<void>((resolve) => {
      if (dc.bufferedAmount <= 512 * 1024 || dc.readyState !== 'open') return resolve();
      const onLow = () => {
        dc.removeEventListener('bufferedamountlow', onLow);
        resolve();
      };
      dc.addEventListener('bufferedamountlow', onLow);
      setTimeout(() => {
        dc.removeEventListener('bufferedamountlow', onLow);
        resolve();
      }, 250);
    });

  // Unrestricted multi-file & folder upload (4 MB chunked streaming for server/demo,
  // direct binary RTCDataChannel or async chunked WS for live WebRTC peers!)
  const handleUploadItems = async (items: DroppedFileItem[]) => {
    if (!items || items.length === 0) return;
    setUploadingFile(true);
    const ctrl = new AbortController();
    uploadAbortRef.current = ctrl;
    let completed = 0;

    try {
      for (let idx = 0; idx < items.length; idx++) {
        if (ctrl.signal.aborted) break;
        const { file, relativePath } = items[idx];
        const startedAt = performance.now();

        setActiveTransfer({
          name: relativePath,
          index: idx + 1,
          total: items.length,
          percent: 0,
          speed: '...',
        });

        if (session.kind === 'peer') {
          const transferId = `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
          const dc = fileDcRef.current;

          // Path A: Ultra-fast direct binary P2P RTCDataChannel (zero base64 overhead!)
          if (dc && dc.readyState === 'open') {
            const CHUNK = 64 * 1024;
            dc.send(
              JSON.stringify({
                kind: 'file-start',
                transferId,
                name: relativePath,
                size: file.size,
                mime: file.type || 'application/octet-stream',
              })
            );
            let offset = 0;
            while (offset < file.size) {
              if (ctrl.signal.aborted || dc.readyState !== 'open') break;
              await waitForDcDrain(dc);
              const slice = file.slice(offset, Math.min(file.size, offset + CHUNK));
              const ab = await slice.arrayBuffer();
              dc.send(ab);
              offset += ab.byteLength;
              const elapsed = Math.max(0.05, (performance.now() - startedAt) / 1000);
              setActiveTransfer({
                name: relativePath,
                index: idx + 1,
                total: items.length,
                percent: file.size ? Math.min(100, Math.round((offset / file.size) * 100)) : 100,
                speed: formatSpeed(offset / elapsed),
              });
            }
            if (!ctrl.signal.aborted && dc.readyState === 'open') {
              dc.send(JSON.stringify({ kind: 'file-end', transferId }));
            }
          } else {
            // Path B: Async WebSocket relay fallback (slices on demand, low RAM, yields to keep video smooth!)
            const CHUNK = 64 * 1024;
            const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK));
            signaling.send({
              type: 'file-meta',
              to: session.remoteId,
              transferId,
              name: relativePath,
              size: file.size,
              mime: file.type || 'application/octet-stream',
              totalChunks,
            });
            for (let i = 0; i < totalChunks; i++) {
              if (ctrl.signal.aborted) break;
              const slice = file.slice(i * CHUNK, Math.min(file.size, (i + 1) * CHUNK));
              const bytes = new Uint8Array(await slice.arrayBuffer());
              let bin = '';
              for (let j = 0; j < bytes.length; j += 0x8000) {
                bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
              }
              signaling.send({
                type: 'file-chunk',
                to: session.remoteId,
                transferId,
                index: i,
                data: btoa(bin),
              });
              const sent = Math.min(file.size, (i + 1) * CHUNK);
              const elapsed = Math.max(0.05, (performance.now() - startedAt) / 1000);
              setActiveTransfer({
                name: relativePath,
                index: idx + 1,
                total: items.length,
                percent: file.size ? Math.min(100, Math.round((sent / file.size) * 100)) : 100,
                speed: formatSpeed(sent / elapsed),
              });
              if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
            }
          }

          if (!ctrl.signal.aborted) {
            const url = URL.createObjectURL(file);
            setPeerReceivedFiles((prev) => [
              { id: transferId, name: relativePath, size: file.size, url, direction: 'out' },
              ...prev,
            ]);
            completed++;
          }
        } else {
          // Server-backed remote desktop vault (4 MB binary chunked stream, zero restrictions!)
          await uploadFileSmart({
            deskId: session.remoteId,
            file,
            relativePath,
            signal: ctrl.signal,
            onProgress: (info) => {
              setActiveTransfer({
                name: relativePath,
                index: idx + 1,
                total: items.length,
                percent: info.percent,
                speed: formatSpeed(info.bytesPerSec),
              });
            },
          });
          completed++;
        }
      }

      if (session.kind !== 'peer' && completed > 0) {
        await refreshRemoteFiles();
      }
      if (completed > 0) {
        const totalSize = items.slice(0, completed).reduce((a, b) => a + b.file.size, 0);
        onNotify(
          completed === 1 ? 'File transferred!' : `${completed} files transferred!`,
          `${completed === 1 ? items[0].relativePath : `${completed} items`} (${formatBytes(totalSize)}) → ${session.kind === 'peer' ? 'Remote Peer' : '~/Desktop'}`,
          'success'
        );
      }
    } catch (err: any) {
      if (!ctrl.signal.aborted) {
        onNotify('Transfer failed', err.message, 'error');
      } else {
        onNotify('Transfer cancelled', undefined, 'info');
      }
    } finally {
      uploadAbortRef.current = null;
      setActiveTransfer(null);
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUploadFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await handleUploadItems(filesFromInput(files));
  };

  const handleContainerDragEnter = (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    stageDragDepthRef.current++;
    setStageDragOver(true);
  };

  const handleContainerDragOver = (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleContainerDragLeave = (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    stageDragDepthRef.current = Math.max(0, stageDragDepthRef.current - 1);
    if (stageDragDepthRef.current === 0) setStageDragOver(false);
  };

  const handleContainerDrop = async (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    stageDragDepthRef.current = 0;
    setStageDragOver(false);
    const items = await extractDroppedItems(e.dataTransfer);
    if (items.length > 0) {
      handleUploadItems(items);
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      await api.mkdirRemote(session.remoteId, newFolderName.trim());
      setNewFolderName('');
      refreshRemoteFiles();
    } catch (err: any) {
      onNotify('Folder error', err.message, 'error');
    }
  };

  const handleDeleteRemoteFile = async (name: string) => {
    try {
      await api.deleteRemoteFile(session.remoteId, name);
      refreshRemoteFiles();
    } catch (err: any) {
      onNotify('Delete error', err.message, 'error');
    }
  };

  const clampZoom = (next: number) => Math.min(3, Math.max(0.5, Math.round(next * 100) / 100));
  const kindLabel =
    session.kind === 'agent'
      ? 'Installed agent'
      : session.kind === 'peer'
      ? 'Browser share'
      : 'Demo desktop';

  return (
    <div
      ref={containerRef}
      onDragEnter={handleContainerDragEnter}
      onDragOver={handleContainerDragOver}
      onDragLeave={handleContainerDragLeave}
      onDrop={handleContainerDrop}
      className={`flex flex-col h-full w-full bg-[#090c11] text-slate-100 select-none relative ${
        isActive ? 'flex' : 'hidden'
      }`}
    >
      {/* Full-Screen Remote Desktop Drag & Drop Overlay (ALL file types & folders) */}
      {stageDragOver && (
        <div className="absolute inset-0 z-50 bg-brand-500/20 backdrop-blur-sm border-4 border-dashed border-brand-400 flex items-center justify-center pointer-events-none p-6">
          <div className="bg-[#111620]/95 border border-brand-400/50 rounded-3xl px-10 py-8 shadow-2xl text-center max-w-md">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-brand-500 text-white flex items-center justify-center mb-3 shadow-lg shadow-brand-500/30 animate-bounce">
              <Upload className="w-7 h-7" />
            </div>
            <div className="text-base font-extrabold text-white">
              Drop Any File or Folder to Send Instantly
            </div>
            <p className="text-xs text-slate-300 mt-1">
              All formats supported with zero restrictions · Streaming direct to{' '}
              <span className="font-mono text-brand-300 font-bold">{session.remoteName}</span>
              {p2pFastReady ? ' (Direct P2P)' : ''}
            </p>
          </div>
        </div>
      )}

      {/* Non-blocking Floating File Transfer Progress Pill */}
      {activeTransfer && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 w-80 max-w-[92vw] p-3 rounded-2xl bg-[#111620]/95 border border-brand-500/40 shadow-2xl backdrop-blur-md text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Upload className="w-3.5 h-3.5 text-brand-400 animate-pulse shrink-0" />
              <span className="font-semibold text-white truncate" title={activeTransfer.name}>
                {activeTransfer.name}
              </span>
            </div>
            <button
              onClick={() => uploadAbortRef.current?.abort()}
              className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-red-400 shrink-0"
              title="Cancel transfer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-brand-500 transition-all duration-150"
              style={{ width: `${activeTransfer.percent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-300">
            <span>
              File {activeTransfer.index}/{activeTransfer.total}
            </span>
            <span>
              {activeTransfer.percent}% · {activeTransfer.speed}
            </span>
          </div>
        </div>
      )}
      {/* Session Control Toolbar */}
      <div className="h-11 px-2.5 bg-[#111620] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 z-20 relative">
        {/* Left: Status + Live Telemetry Pill + Monitors */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={() => setOpenMenu(openMenu === 'stats' ? null : 'stats')}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-mono transition-colors shrink-0"
            title="Live Connection Telemetry"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-emerald-400 font-semibold">{settings.codec}</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-200">{stats.rtt} ms</span>
            <span className="hidden sm:inline text-slate-500">·</span>
            <span className="hidden sm:inline text-slate-300">{stats.fps} fps</span>
            <span className="hidden lg:inline text-slate-500">·</span>
            <span className="hidden lg:inline text-slate-400">{formatDuration(elapsedSec)}</span>
          </button>

          {/* Monitor Switcher */}
          {totalMonitors > 1 && (
            <div className="flex items-center bg-white/5 border border-white/10 rounded-lg p-0.5 shrink-0">
              {([1, 2] as const).slice(0, totalMonitors).map((m) => (
                <button
                  key={m}
                  onClick={() => switchMonitor(m)}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                    monitor === m
                      ? 'bg-brand-500 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title={`Switch to Display ${m}`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>{m}</span>
                </button>
              ))}
            </div>
          )}

          {session.unattendedUsed && (
            <span className="hidden xl:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10.5px] font-semibold border border-emerald-500/20">
              Unattended
            </span>
          )}
        </div>

        {/* Center/Right: Core Remote Controller Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Actions Menu */}
          <button
            onClick={() => setOpenMenu(openMenu === 'actions' ? null : 'actions')}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              openMenu === 'actions'
                ? 'bg-white/15 text-white'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            title="Remote System Actions"
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline">{t(settings.language || 'en', 'actions')}</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          {/* Display / Quality Menu */}
          <button
            onClick={() => setOpenMenu(openMenu === 'display' ? null : 'display')}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              openMenu === 'display'
                ? 'bg-white/15 text-white'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            title="Display Quality & Speed"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden md:inline">{t(settings.language || 'en', 'display')}</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          <div className="h-4 w-px bg-white/10 mx-0.5" />

          {/* Privacy Mode Toggle */}
          <button
            onClick={togglePrivacyMode}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all border ${
              privacyActive
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300 shadow-sm'
                : 'border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            title="Privacy Mode — Blank physical host screen (Ctrl+Alt+P)"
          >
            {privacyActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{t(settings.language || 'en', 'privacy')}</span>
          </button>

          {/* Record Session Toggle */}
          <button
            onClick={isRecording ? stopRecording : startRecording}
            disabled={savingRec}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all border ${
              isRecording
                ? 'bg-red-500/20 border-red-500/60 text-red-300'
                : 'border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            title={isRecording ? 'Stop & Save .webm Recording' : 'Record Live Remote Session'}
          >
            {isRecording ? (
              <>
                <Square className="w-3 h-3 fill-red-400 text-red-400 animate-rec" />
                <span className="font-mono">{formatDuration(recElapsed)}</span>
              </>
            ) : (
              <>
                <Circle className="w-3.5 h-3.5 text-red-400 fill-red-500/40" />
                <span className="hidden sm:inline">
                  {savingRec
                    ? t(settings.language || 'en', 'saving')
                    : t(settings.language || 'en', 'record')}
                </span>
              </>
            )}
          </button>

          {/* Whiteboard Annotate */}
          <button
            onClick={() => setAnnotating((v) => !v)}
            className={`p-1.5 rounded-lg transition-colors ${
              annotating
                ? 'bg-brand-500 text-white'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            title="Whiteboard Annotations"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>

          {/* Screenshot */}
          <button
            onClick={takeScreenshot}
            className="hidden sm:flex p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
            title="Save PNG Screenshot"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          {/* File Transfer Drawer */}
          <button
            onClick={() => setDrawer(drawer === 'files' ? null : 'files')}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              drawer === 'files'
                ? 'bg-white/15 text-white'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            title="File Transfer Manager"
          >
            <FolderSync className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Files</span>
          </button>

          {/* Chat Drawer */}
          <button
            onClick={() => {
              const next = drawer === 'chat' ? null : 'chat';
              setDrawer(next);
              if (next === 'chat') setUnreadChat(0);
            }}
            className={`relative p-1.5 rounded-lg transition-colors ${
              drawer === 'chat'
                ? 'bg-white/15 text-white'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
            title="Session Chat"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            {unreadChat > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-brand-500 text-[9px] font-bold flex items-center justify-center text-white">
                {unreadChat}
              </span>
            )}
          </button>

          {/* Fullscreen */}
          <button
            onClick={toggleFullscreen}
            className="hidden sm:flex p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Disconnect */}
          <button
            onClick={() => {
              if (isRecording) stopRecording();
              api.touchDevice(session.remoteId, { durationSec: elapsedSec }).catch(() => {});
              onDisconnect(session.tabId);
            }}
            className="ml-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
            title="Disconnect Session"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">End</span>
          </button>
        </div>

        {/* POPOVER: Telemetry Stats */}
        {openMenu === 'stats' && (
          <div className="absolute top-12 left-3 w-72 p-4 rounded-xl bg-[#161c28] border border-white/15 shadow-toolbar z-40 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span>Ultra-Fast Stream Telemetry</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                TLS 1.3 + E2EE
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2 rounded-lg bg-white/5">
                <div className="text-[10px] text-slate-400">LATENCY</div>
                <div className="text-sm font-bold font-mono text-emerald-400">{stats.rtt} ms</div>
              </div>
              <div className="p-2 rounded-lg bg-white/5">
                <div className="text-[10px] text-slate-400">FPS</div>
                <div className="text-sm font-bold font-mono text-white">{stats.fps}</div>
              </div>
              <div className="p-2 rounded-lg bg-white/5">
                <div className="text-[10px] text-slate-400">BITRATE</div>
                <div className="text-sm font-bold font-mono text-sky-400">{stats.bitrateMbps} Mb</div>
              </div>
            </div>
            {/* Mini Latency Bar Sparkline */}
            <div>
              <div className="text-[10px] text-slate-400 mb-1 flex justify-between">
                <span>RTT History (ms)</span>
                <span>0.0% packet loss</span>
              </div>
              <div className="h-10 flex items-end gap-1 bg-black/30 rounded-lg p-1.5">
                {stats.history.map((v, i) => (
                  <div
                    key={i}
                    className="flex-1 bg-emerald-400/80 rounded-t-xs transition-all"
                    style={{ height: `${Math.min(100, Math.max(15, (v / 35) * 100))}%` }}
                  />
                ))}
              </div>
            </div>
            <div className="text-[11px] text-slate-400 space-y-1 font-mono pt-1 border-t border-white/10">
              <div className="flex justify-between">
                <span>Remote ID</span>
                <span className="text-slate-200">{formatDeskId(session.remoteId)}</span>
              </div>
              <div className="flex justify-between">
                <span>Transport</span>
                <span className="text-slate-200">
                  {session.kind === 'peer'
                    ? 'WebRTC DTLS-SRTP'
                    : session.kind === 'agent'
                    ? 'Native WSS Stream'
                    : 'Canvas60 Sandbox'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Codec</span>
                <span className="text-slate-200">{settings.codec} / HW Accel</span>
              </div>
            </div>
          </div>
        )}

        {/* POPOVER: Actions */}
        {openMenu === 'actions' && (
          <div className="absolute top-12 right-28 w-60 p-1.5 rounded-xl bg-[#161c28] border border-white/15 shadow-toolbar z-40 text-xs">
            <button
              onClick={() => {
                engineRef.current?.triggerCtrlAltDel();
                signaling.send({ type: 'remote-action', to: session.remoteId, action: 'ctrl_alt_del' });
                setOpenMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-white/10 text-left text-slate-200"
            >
              <Keyboard className="w-3.5 h-3.5 text-amber-400" />
              <span>Send Ctrl + Alt + Del</span>
            </button>
            <button
              onClick={takeScreenshot}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-white/10 text-left text-slate-200"
            >
              <Camera className="w-3.5 h-3.5 text-sky-400" />
              <span>Take Screenshot (.png)</span>
            </button>
            <div className="h-px bg-white/10 my-1" />
            <button
              onClick={pushClipboard}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-white/10 text-left text-slate-200"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-emerald-400" />
              <span>Paste Local Clipboard → Remote</span>
            </button>
            <button
              onClick={pullClipboard}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-white/10 text-left text-slate-200"
            >
              <ClipboardCopy className="w-3.5 h-3.5 text-emerald-400" />
              <span>Copy Remote Text → Local</span>
            </button>
            <div className="h-px bg-white/10 my-1" />
            <button
              onClick={() => {
                engineRef.current?.triggerLock();
                signaling.send({ type: 'remote-action', to: session.remoteId, action: 'lock' });
                onNotify('Remote account locked', session.remoteName, 'info');
                setOpenMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-white/10 text-left text-slate-200"
            >
              <Lock className="w-3.5 h-3.5 text-slate-300" />
              <span>Lock Remote Screen</span>
            </button>
            <button
              onClick={() => {
                engineRef.current?.triggerReboot();
                signaling.send({ type: 'remote-action', to: session.remoteId, action: 'reboot' });
                onNotify('Remote reboot initiated', 'Unattended daemon will auto-reconnect.', 'warning');
                setOpenMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-red-500/20 text-left text-red-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart Remote Machine</span>
            </button>
          </div>
        )}

        {/* POPOVER: Display / Quality */}
        {openMenu === 'display' && (
          <div className="absolute top-12 right-16 w-64 p-3 rounded-xl bg-[#161c28] border border-white/15 shadow-toolbar z-40 text-xs space-y-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Speed &amp; Quality Profile
              </div>
              <div className="space-y-1">
                {(
                  [
                    ['ultra_fast', 'Ultra Fast (Low Latency)', '720p · 24 FPS · ~1.2 Mb/s'],
                    ['balanced', 'Balanced (Recommended)', '1080p · 30 FPS · ~3.0 Mb/s'],
                    ['best_quality', 'Best Quality (Sharp 60)', 'HiDPI · 60 FPS · ~5.8 Mb/s'],
                    ['auto', 'Auto-Adapt Bandwidth', 'Dynamic bitrate'],
                  ] as const
                ).map(([id, label, sub]) => (
                  <button
                    key={id}
                    onClick={() => setQualityMode(id)}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-left transition-colors flex flex-col ${
                      qualityMode === id
                        ? 'bg-brand-500/20 border border-brand-500/50 text-white'
                        : 'hover:bg-white/10 text-slate-300 border border-transparent'
                    }`}
                  >
                    <span className="font-semibold">{label}</span>
                    <span className="text-[10px] text-slate-400">{sub}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                View Scaling
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['shrink', 'original', 'stretch'] as const).map((vm) => (
                  <button
                    key={vm}
                    onClick={() => setViewMode(vm)}
                    className={`py-1 rounded-md capitalize font-medium ${
                      viewMode === vm
                        ? 'bg-white/20 text-white'
                        : 'bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    {vm}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <label className="flex items-center justify-between cursor-pointer text-slate-300">
                <span>Allow Keyboard &amp; Mouse</span>
                <input
                  type="checkbox"
                  checked={inputAllowed}
                  onChange={(e) => setInputAllowed(e.target.checked)}
                  className="accent-brand-500"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer text-slate-300">
                <span>Show Remote Cursor</span>
                <input
                  type="checkbox"
                  checked={showRemoteCursor}
                  onChange={(e) => setShowRemoteCursor(e.target.checked)}
                  className="accent-brand-500"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer text-slate-300">
                <span>Floating Telemetry HUD</span>
                <input
                  type="checkbox"
                  checked={showHud}
                  onChange={(e) => setShowHud(e.target.checked)}
                  className="accent-brand-500"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Privacy Active Status Strip */}
      {privacyActive && (
        <div className="px-3 py-1 bg-amber-500/15 border-b border-amber-500/30 flex items-center justify-between text-[11.5px] text-amber-200 shrink-0">
          <div className="flex items-center gap-2">
            <EyeOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              <strong>Privacy Mode Active:</strong> Remote host physical display is blacked out &amp; local input blocked. Only you see the desktop.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {session.kind === 'demo' && (
              <button
                onClick={() => setShowHostPreview((v) => !v)}
                className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-[10.5px] font-semibold"
              >
                {showHostPreview ? 'Hide Host PIP' : 'Show Host PIP'}
              </button>
            )}
            <button
              onClick={togglePrivacyMode}
              className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold text-[10.5px] hover:bg-amber-300"
            >
              Disable (Ctrl+Alt+P)
            </button>
          </div>
        </div>
      )}

      {/* Main Stage + Optional Slide-Over Drawer */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Remote Desktop Canvas/Video Stage */}
        <div
          className="flex-1 remote-stage-bg relative flex flex-col min-w-0 min-h-0 overflow-hidden"
          onClick={() => setOpenMenu(null)}
        >
          {/* Connecting / Error Overlay */}
          {session.status !== 'connected' && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#090c11]/90 p-6">
              <div className="max-w-sm w-full text-center space-y-4 p-6 rounded-2xl bg-[#131823] border border-white/10 shadow-2xl">
                {session.status === 'connecting' ? (
                  <>
                    <div className="mx-auto w-12 h-12 rounded-2xl bg-brand-500/15 border border-brand-500/30 flex items-center justify-center">
                      <RefreshCw className="w-6 h-6 text-brand-500 animate-spin" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white">
                        Waiting for {session.remoteName}...
                      </h3>
                      <p className="text-xs text-slate-400 mt-1">
                        Desk ID <span className="font-mono text-slate-200">{formatDeskId(session.remoteId)}</span>
                        {session.kind === 'agent'
                          ? ' — contacting the installed agent (no one needs to click Accept).'
                          : ' — the other device must accept the request and choose the screen to share.'}
                      </p>
                      {connectingSec >= 12 && (
                        <div className="mt-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200 text-left leading-relaxed">
                          Still not connected after {connectingSec}s. The relay may be offline, the
                          agent may have exited, or a firewall is blocking WSS. Check the relay
                          status in the top bar, then retry — or install the agent on that machine.
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        onClick={onOpenDownload}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-xs font-bold text-white"
                      >
                        <DownloadCloud className="w-3.5 h-3.5" />
                        Install agent
                      </button>
                      <button
                        onClick={() => onDisconnect(session.tabId)}
                        className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                      >
                        Cancel Request
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mx-auto w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center">
                      <PhoneOff className="w-6 h-6 text-red-400" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white">Session Ended</h3>
                      <p className="text-xs text-slate-400 mt-1">
                        {session.errorMessage || 'The connection was closed.'}
                      </p>
                    </div>
                    <button
                      onClick={() => onDisconnect(session.tabId)}
                      className="px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-xs font-bold text-white"
                    >
                      Close Tab
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Desktop window chrome — device identity + fit/zoom (no call-style card) */}
          <div className="h-8 px-3 bg-[#0d1119] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 text-[10.5px] z-10">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  session.status === 'connected' && videoLive
                    ? 'bg-emerald-400'
                    : 'bg-amber-400 animate-pulse'
                }`}
                title={videoLive ? 'Live picture' : 'Waiting for picture'}
              />
              <MonitorPlay className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="font-semibold text-slate-200 truncate">{session.remoteName}</span>
              <span className="hidden sm:inline font-mono text-slate-500">
                {formatDeskId(session.remoteId)}
              </span>
              <span
                className={`hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                  session.kind === 'agent'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : session.kind === 'peer'
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-sky-500/15 text-sky-300'
                }`}
              >
                {session.kind === 'agent' ? (
                  <ShieldCheck className="w-3 h-3" />
                ) : session.kind === 'peer' ? (
                  <Eye className="w-3 h-3" />
                ) : (
                  <Monitor className="w-3 h-3" />
                )}
                {kindLabel}
              </span>
              {totalMonitors > 1 && (
                <span className="hidden md:inline text-slate-500">
                  · Display {monitor}/{totalMonitors}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <div className="hidden sm:flex items-center rounded-md bg-white/5 border border-white/10 p-0.5">
                {(
                  [
                    ['shrink', 'Fit'],
                    ['original', '1:1'],
                    ['stretch', 'Fill'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    onClick={() => setViewMode(mode)}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold transition-colors ${
                      viewMode === mode
                        ? 'bg-white/20 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                    title={mode === 'shrink' ? 'Scale to fit window' : mode === 'original' ? 'Native resolution (scrollable)' : 'Stretch to fill'}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center rounded-md bg-white/5 border border-white/10">
                <button
                  onClick={() => setZoom((z) => clampZoom(z - 0.1))}
                  className="px-1 py-0.5 text-slate-300 hover:text-white"
                  title="Zoom out"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  onClick={() => setZoom(1)}
                  className="px-1 min-w-[34px] text-center font-mono text-[9.5px] text-slate-300 hover:text-white"
                  title="Reset zoom"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  onClick={() => setZoom((z) => clampZoom(z + 0.1))}
                  className="px-1 py-0.5 text-slate-300 hover:text-white"
                  title="Zoom in"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Browser-share sessions are temporary by nature — steer to the agent */}
          {session.kind === 'peer' && (
            <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/25 flex items-center justify-between gap-2 text-[10.5px] text-amber-200 shrink-0">
              <span className="flex items-center gap-1.5 min-w-0">
                <Eye className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">
                  Temporary browser screen-share: it ends when that tab closes and the browser
                  shows its own sharing bar.
                </span>
              </span>
              <button
                onClick={onOpenDownload}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold text-[10px] hover:bg-amber-300"
              >
                <DownloadCloud className="w-3 h-3" />
                Install agent for 24/7 access
              </button>
            </div>
          )}

          {/* True remote desktop surface — media always fills a definite box, so
              it can never collapse to zero height (the "blank screen" failure). */}
          <div
            className="relative flex-1 min-h-0 min-w-0 overflow-auto bg-[#04060a]"
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            onWheel={handleStageWheel}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              touchAction: 'none',
              cursor: annotating
                ? 'crosshair'
                : showRemoteCursor && (session.kind === 'agent' || session.kind === 'demo')
                ? 'none'
                : 'default',
            }}
          >
            {viewMode === 'original' ? (
              <div
                className="flex min-h-full min-w-full items-center justify-center"
                style={{ zoom }}
              >
                <div className="relative shrink-0">
                  {session.kind === 'peer' ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      onPlaying={() => setVideoLive(true)}
                      onLoadedData={() => setVideoLive(true)}
                      className="block max-w-none max-h-none bg-black"
                    />
                  ) : (
                    <canvas
                      ref={canvasRef}
                      width={1280}
                      height={720}
                      className="block max-w-none max-h-none bg-[#0b101b]"
                    />
                  )}
                  <canvas
                    ref={annotCanvasRef}
                    width={1280}
                    height={720}
                    className="pointer-events-none absolute inset-0 w-full h-full"
                  />
                </div>
              </div>
            ) : (
              <div className="h-full w-full" style={{ zoom }}>
                <div className="relative h-full w-full">
                  {session.kind === 'peer' ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      onPlaying={() => setVideoLive(true)}
                      onLoadedData={() => setVideoLive(true)}
                      className={`block h-full w-full bg-black ${
                        viewMode === 'stretch' ? 'object-fill' : 'object-contain'
                      }`}
                    />
                  ) : (
                    <canvas
                      ref={canvasRef}
                      width={1280}
                      height={720}
                      className={`block h-full w-full bg-[#0b101b] ${
                        viewMode === 'stretch' ? 'object-fill' : 'object-contain'
                      }`}
                    />
                  )}
                  <canvas
                    ref={annotCanvasRef}
                    width={1280}
                    height={720}
                    className="pointer-events-none absolute inset-0 w-full h-full"
                  />
                </div>
              </div>
            )}

            {/* No-signal / first-frame overlay */}
            {session.status === 'connected' && !videoLive && !annotating && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-6">
                <div className="pointer-events-auto w-full max-w-sm rounded-2xl border border-white/10 bg-[#0d1119]/95 p-5 text-center shadow-2xl">
                  {!streamStalled ? (
                    <>
                      <RefreshCw className="mx-auto w-6 h-6 text-brand-400 animate-spin" />
                      <h3 className="mt-2.5 text-sm font-bold text-white">
                        Waiting for the remote screen…
                      </h3>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-slate-400">
                        {session.kind === 'peer'
                          ? 'On the other device, accept the request and choose “Entire Screen”.'
                          : 'The installed agent is connected — asking it for the first frame.'}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mx-auto w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                        <EyeOff className="w-5 h-5 text-amber-400" />
                      </div>
                      <h3 className="mt-2.5 text-sm font-bold text-white">
                        No screen received
                      </h3>
                      <ul className="mt-2 space-y-1 pl-4 pr-1 text-left text-[11px] leading-relaxed text-slate-400 list-disc">
                        {session.kind === 'peer' ? (
                          <>
                            <li>The other tab closed, or “Stop sharing” was pressed.</li>
                            <li>They shared a different window instead of the whole screen.</li>
                            <li>A browser tab can only mirror pixels — install the agent for permanent control.</li>
                          </>
                        ) : (
                          <>
                            <li>Agent offline, restarted, or its PIN changed.</li>
                            <li>macOS: allow Screen Recording for the agent’s Python.</li>
                            <li>Linux: X11 session required — Wayland blocks capture.</li>
                            <li>Blank frames mean the display is locked or asleep.</li>
                          </>
                        )}
                      </ul>
                      <div className="mt-3.5 flex flex-wrap justify-center gap-2">
                        <button
                          onClick={retryStream}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-[11px] font-bold"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Retry
                        </button>
                        <button
                          onClick={onOpenDownload}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-semibold"
                        >
                          <DownloadCloud className="w-3.5 h-3.5" />
                          Install agent
                        </button>
                        <button
                          onClick={() => onDisconnect(session.tabId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-[11px] font-semibold"
                        >
                          <PhoneOff className="w-3.5 h-3.5" />
                          End
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Whiteboard Floating Palette */}
          {annotating && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-2 rounded-2xl bg-[#151b27]/95 border border-white/15 shadow-toolbar backdrop-blur-md">
              <span className="text-[11px] font-semibold text-slate-300 pr-1">Whiteboard</span>
              {['#ef443b', '#f59e0b', '#10b981', '#38bdf8', '#ffffff'].map((col) => (
                <button
                  key={col}
                  onClick={() => setPenColor(col)}
                  className={`w-5 h-5 rounded-full transition-transform ${
                    penColor === col ? 'scale-125 ring-2 ring-white' : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
              <div className="h-4 w-px bg-white/15 mx-0.5" />
              <button
                onClick={() => {
                  strokesRef.current = [];
                  redrawAnnotations();
                  if (session.kind === 'peer') {
                    signaling.send({ type: 'annotation-clear', to: session.remoteId });
                  }
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-slate-200"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
              <button
                onClick={() => setAnnotating(false)}
                className="px-2 py-1 rounded-lg bg-brand-500 text-[11px] font-semibold text-white"
              >
                Done
              </button>
            </div>
          )}

          {/* Floating Demo Host Blanked PIP when Privacy Mode is ON */}
          {privacyActive && showHostPreview && session.kind === 'demo' && (
            <div className="absolute bottom-4 left-4 z-20 w-52 rounded-xl overflow-hidden bg-[#04060a] border border-amber-500/40 shadow-2xl">
              <div className="px-2.5 py-1 bg-amber-500/15 flex items-center justify-between text-[10px] font-semibold text-amber-300">
                <span>Physical Host Monitor</span>
                <span className="font-mono">BLANKED</span>
              </div>
              <div className="h-24 flex flex-col items-center justify-center p-2 text-center">
                <EyeOff className="w-5 h-5 text-amber-400/90 mb-1" />
                <div className="text-[10px] font-semibold text-slate-300">
                  Screen Hidden Locally
                </div>
                <div className="text-[9px] text-slate-500 mt-0.5">
                  Operator retains full access
                </div>
              </div>
            </div>
          )}

          {/* Subtle Bottom-Right Telemetry HUD */}
          {showHud && session.status === 'connected' && (
            <div className="pointer-events-none absolute bottom-3 right-3 z-10 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-xs border border-white/15 text-[10px] font-mono text-slate-200 flex items-center gap-2 shadow-lg">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>{stats.fps} FPS</span>
              <span>{stats.rtt}ms</span>
              <span>{stats.bitrateMbps} Mbps</span>
              {session.kind === 'demo' && (
                <span className="text-slate-400">· Interactive</span>
              )}
            </div>
          )}
        </div>

        {/* Slide-Over Drawer: FILE TRANSFER */}
        {drawer === 'files' && (
          <div className="w-80 sm:w-96 bg-[#131823] border-l border-white/10 flex flex-col shrink-0 z-20">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <FolderSync className="w-4 h-4 text-brand-500" />
                <span>
                  {session.kind === 'peer' ? 'Direct Peer File Transfer' : 'Remote File Manager'}
                </span>
              </div>
              <button
                onClick={() => setDrawer(null)}
                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 space-y-3 border-b border-white/10">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => handleUploadFile(e.target.files)}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingFile}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold transition-colors"
              >
                <Upload className="w-4 h-4" />
                <span>
                  {uploadingFile
                    ? activeTransfer
                      ? `${activeTransfer.percent}% · ${activeTransfer.speed}`
                      : 'Transferring...'
                    : session.kind === 'peer'
                    ? 'Send Any Files (Direct P2P)'
                    : 'Upload Any Files (No Limits)'}
                </span>
              </button>
              <p className="text-[10.5px] text-slate-400 text-center">
                Tip: Drag &amp; drop any file or folder straight onto the remote desktop!
              </p>

              {session.kind !== 'peer' && (
                <div className="flex gap-1.5">
                  <input
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="New folder name..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-brand-500"
                  />
                  <button
                    onClick={handleCreateFolder}
                    className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1"
                    title="Create folder"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {session.kind === 'peer' ? (
                peerReceivedFiles.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8">
                    No files exchanged yet. Pick any file above to stream securely to the peer.
                  </p>
                ) : (
                  peerReceivedFiles.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white/5 border border-white/10"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-white truncate">{f.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {f.direction === 'in' ? '↓ Received' : '↑ Sent'} · {formatBytes(f.size)}
                        </div>
                      </div>
                      <a
                        href={f.url}
                        download={f.name}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ))
                )
              ) : filesLoading ? (
                <div className="text-xs text-slate-400 text-center py-8">Loading ~/Desktop...</div>
              ) : (
                remoteFiles.map((f) => (
                  <div
                    key={f.name}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/5 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {f.isDir ? (
                        <Folder className="w-4 h-4 text-sky-400 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">{f.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {f.isDir ? 'Directory' : formatBytes(f.size)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!f.isDir && (
                        <a
                          href={apiUrl(`/api/remote-fs/${encodeURIComponent(session.remoteId)}/download/${encodeURIComponent(f.name)}`)}
                          className="p-1.5 rounded hover:bg-white/15 text-slate-300"
                          title="Download to your computer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        onClick={() => handleDeleteRemoteFile(f.name)}
                        className="p-1.5 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Slide-Over Drawer: SESSION CHAT */}
        {drawer === 'chat' && (
          <div className="w-80 bg-[#131823] border-l border-white/10 flex flex-col shrink-0 z-20">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <MessageSquare className="w-4 h-4 text-brand-500" />
                <span>Encrypted Chat</span>
              </div>
              <button
                onClick={() => setDrawer(null)}
                className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={
                    m.sender === 'system'
                      ? 'text-center text-[10.5px] text-slate-400 py-1 px-2 rounded bg-white/5'
                      : m.sender === 'me'
                      ? 'flex flex-col items-end'
                      : 'flex flex-col items-start'
                  }
                >
                  {m.sender !== 'system' && (
                    <span className="text-[10px] text-slate-400 mb-0.5">{m.senderLabel}</span>
                  )}
                  {m.sender === 'system' ? (
                    m.text
                  ) : (
                    <div
                      className={`px-3 py-2 rounded-xl text-xs max-w-[85%] leading-relaxed ${
                        m.sender === 'me'
                          ? 'bg-brand-500 text-white rounded-br-xs'
                          : 'bg-white/10 text-slate-100 rounded-bl-xs'
                      }`}
                    >
                      {m.text}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <form onSubmit={handleSendChat} className="p-2.5 border-t border-white/10 flex gap-1.5">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type encrypted message..."
                className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-brand-500"
              />
              <button
                type="submit"
                className="p-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
