import { useCallback, useEffect, useRef, useState } from "react";
import type { Camera } from "../types/camera";
import { cameraApi } from "../services/api";

interface Props {
  cameras: Camera[];
  onNavigate: (page: string) => void;
}

type Mode = "idle" | "host" | "client";
type Tab = "chat" | "files" | "control" | "log";

interface ChatMsg { id: number; from: "me" | "peer"; text: string; at: string; }
interface FileItem { id: string; name: string; size: number; progress: number; direction: "out" | "in"; url?: string; done: boolean; }
interface LogItem { id: number; text: string; at: string; }

const ID_KEY = "lv_remote_id";
const PASS_KEY = "lv_remote_pass";

function makeId(): string {
  const digits = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join("");
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function now(): string {
  return new Date().toLocaleTimeString();
}

export function RemoteDeskPage({ cameras, onNavigate }: Props) {
  const [myId, setMyId] = useState<string>(() => localStorage.getItem(ID_KEY) || makeId());
  const [partnerId, setPartnerId] = useState<string>(() => localStorage.getItem("lv_remote_partner") || "");
  const [partnerPass, setPartnerPass] = useState("");
  const [unattendedPass, setUnattendedPass] = useState<string>(() => localStorage.getItem(PASS_KEY) || "");
  const [requirePass, setRequirePass] = useState<boolean>(() => !!localStorage.getItem(PASS_KEY));
  const [mode, setMode] = useState<Mode>("idle");
  const [status, setStatus] = useState("Ready");
  const [tab, setTab] = useState<Tab>("chat");
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [log, setLog] = useState<LogItem[]>([]);
  const [chatText, setChatText] = useState("");
  const [quality, setQuality] = useState("balanced");
  const [controlOn, setControlOn] = useState(true);
  const [copied, setCopied] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [remoteCursor, setRemoteCursor] = useState<{ x: number; y: number; label: string } | null>(null);
  const [selectedCamera, setSelectedCamera] = useState<number | null>(null);
  const [offerText, setOfferText] = useState("");
  const [answerText, setAnswerText] = useState("");
  const [showSdp, setShowSdp] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionStartRef = useRef<number | null>(null);
  const incomingRef = useRef<Map<string, { name: string; size: number; type: string; chunks: ArrayBuffer[]; received: number }>>(new Map());
  const msgIdRef = useRef(1);
  const logIdRef = useRef(1);

  const enabledCameras = cameras.filter(c => c.enabled);
  const activeCamera = cameras.find(c => c.id === selectedCamera) ?? enabledCameras[0] ?? cameras[0] ?? null;

  const addLog = useCallback((text: string) => {
    setLog(prev => [...prev.slice(-60), { id: logIdRef.current++, text, at: now() }]);
  }, []);

  useEffect(() => {
    localStorage.setItem(ID_KEY, myId);
  }, [myId]);

  useEffect(() => {
    if (requirePass && unattendedPass) localStorage.setItem(PASS_KEY, unattendedPass);
    else if (!requirePass) localStorage.removeItem(PASS_KEY);
  }, [requirePass, unattendedPass]);

  useEffect(() => {
    if (sessionStartRef.current === null) return;
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - (sessionStartRef.current ?? Date.now())) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [mode]);

  const cleanup = useCallback(() => {
    dcRef.current?.close();
    pcRef.current?.close();
    pcRef.current = null;
    dcRef.current = null;
    bcRef.current?.close();
    bcRef.current = null;
    localStreamRef.current?.getTracks().forEach(t => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    sessionStartRef.current = null;
    setElapsed(0);
    setRemoteCursor(null);
  }, []);

  const disconnect = useCallback(() => {
    cleanup();
    setMode("idle");
    setStatus("Disconnected");
    addLog("Session ended");
  }, [cleanup, addLog]);

  useEffect(() => () => cleanup(), [cleanup]);

  const sendDc = useCallback((payload: unknown) => {
    const dc = dcRef.current;
    if (dc && dc.readyState === "open") dc.send(JSON.stringify(payload));
  }, []);

  const handleDcMessage = useCallback((raw: string | ArrayBuffer) => {
    if (typeof raw !== "string") {
      // Binary file chunk — attach to the single incoming file in progress.
      const pending = [...incomingRef.current.values()][0];
      if (!pending) return;
      pending.chunks.push(raw);
      pending.received += raw.byteLength;
      const id = [...incomingRef.current.keys()][0];
      setFiles(prev => prev.map(f => f.id === id ? { ...f, progress: pending.size ? Math.round(pending.received / pending.size * 100) : 0 } : f));
      return;
    }
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    if (msg.kind === "chat") {
      setChat(prev => [...prev, { id: msgIdRef.current++, from: "peer", text: String(msg.text ?? ""), at: now() }]);
      addLog("Chat message received");
    } else if (msg.kind === "file-meta") {
      const id = String(msg.id);
      incomingRef.current.set(id, { name: String(msg.name), size: Number(msg.size), type: String(msg.type || "application/octet-stream"), chunks: [], received: 0 });
      setFiles(prev => [...prev, { id, name: String(msg.name), size: Number(msg.size), progress: 0, direction: "in", done: false }]);
      addLog(`Receiving file: ${String(msg.name)}`);
    } else if (msg.kind === "file-done") {
      const id = String(msg.id);
      const pending = incomingRef.current.get(id);
      if (pending) {
        const blob = new Blob(pending.chunks, { type: pending.type });
        const url = URL.createObjectURL(blob);
        setFiles(prev => prev.map(f => f.id === id ? { ...f, progress: 100, done: true, url } : f));
        incomingRef.current.delete(id);
        addLog(`File received: ${pending.name}`);
      }
    } else if (msg.kind === "control") {
      const x = Number(msg.x); const y = Number(msg.y);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        setRemoteCursor({ x, y, label: msg.event === "click" ? "click" : msg.event === "keydown" ? String(msg.key ?? "") : "move" });
        if (msg.event === "click") addLog(`Remote click at ${Math.round(x)}%, ${Math.round(y)}%`);
        if (msg.event === "keydown") addLog(`Remote key: ${String(msg.key ?? "")}`);
      }
    } else if (msg.kind === "bye") {
      addLog("Peer disconnected");
      disconnect();
    }
  }, [addLog, disconnect]);

  const wirePeer = useCallback((pc: RTCPeerConnection, bc: BroadcastChannel | null) => {
    pc.onicecandidate = (e) => {
      if (e.candidate) bc?.postMessage({ type: "ice", candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = e.streams[0];
      setStatus("Connected — remote screen live");
      addLog("Remote video track received");
    };
    pc.onconnectionstatechange = () => {
      addLog(`Peer connection: ${pc.connectionState}`);
      if (pc.connectionState === "connected") {
        setStatus("Connected");
        if (sessionStartRef.current === null) sessionStartRef.current = Date.now();
      }
      if (pc.connectionState === "disconnected" || pc.connectionState === "failed" || pc.connectionState === "closed") {
        setStatus("Connection lost");
      }
    };
    pc.ondatachannel = (e) => {
      dcRef.current = e.channel;
      e.channel.onmessage = (ev) => handleDcMessage(ev.data as string | ArrayBuffer);
      e.channel.onopen = () => addLog("Data channel open (chat / files / control)");
    };
  }, [addLog, handleDcMessage]);

  const applyQuality = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc) return;
    const bitrate = quality === "high" ? 2500000 : quality === "low" ? 400000 : 1200000;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== "video") continue;
      const params = sender.getParameters();
      params.encodings = [{ maxBitrate: bitrate }];
      try { await sender.setParameters(params); } catch { /* browser may reject */ }
    }
    addLog(`Quality set to ${quality} (${Math.round(bitrate / 1000)} kbps)`);
  }, [quality, addLog]);

  useEffect(() => { void applyQuality(); }, [applyQuality]);

  // ---- Host: share my screen ----
  const startSharing = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => { addLog("Screen share stopped by browser"); disconnect(); });

      const bc = new BroadcastChannel(`lv-remote-${digitsOnly(myId)}`);
      bcRef.current = bc;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      pcRef.current = pc;
      wirePeer(pc, bc);
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      const dc = pc.createDataChannel("lv-remote");
      dcRef.current = dc;
      dc.onmessage = (ev) => handleDcMessage(ev.data as string | ArrayBuffer);
      dc.onopen = () => addLog("Data channel open (chat / files / control)");

      bc.onmessage = async (ev) => {
        const msg = ev.data as Record<string, unknown>;
        if (msg.type === "hello") {
          if (requirePass && String(msg.password ?? "") !== unattendedPass) {
            bc.postMessage({ type: "denied", reason: "Wrong unattended password" });
            addLog("Incoming request denied (wrong password)");
            return;
          }
          addLog("Incoming connection request — creating offer");
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          setOfferText(JSON.stringify(offer));
          bc.postMessage({ type: "offer", sdp: offer });
        } else if (msg.type === "answer") {
          await pc.setRemoteDescription(msg.sdp as RTCSessionDescriptionInit);
          addLog("Answer received — session starting");
        } else if (msg.type === "ice") {
          try { await pc.addIceCandidate(msg.candidate as RTCIceCandidateInit); } catch { /* ignore */ }
        }
      };

      setMode("host");
      setStatus(`Sharing — waiting for partner to connect with ID ${myId}`);
      if (sessionStartRef.current === null) sessionStartRef.current = Date.now();
      addLog(`Host started. Your Address: ${myId}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Screen share failed");
      addLog("Screen share failed — permission denied or unsupported");
    }
  };

  // ---- Client: connect to partner ----
  const connectToPartner = async () => {
    const target = digitsOnly(partnerId);
    if (target.length < 6) { setStatus("Enter a valid partner ID (9 digits)"); return; }
    try {
      const bc = new BroadcastChannel(`lv-remote-${target}`);
      bcRef.current = bc;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      pcRef.current = pc;
      wirePeer(pc, bc);

      bc.onmessage = async (ev) => {
        const msg = ev.data as Record<string, unknown>;
        if (msg.type === "offer") {
          addLog("Offer received — creating answer");
          await pc.setRemoteDescription(msg.sdp as RTCSessionDescriptionInit);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          setAnswerText(JSON.stringify(answer));
          bc.postMessage({ type: "answer", sdp: answer });
        } else if (msg.type === "ice") {
          try { await pc.addIceCandidate(msg.candidate as RTCIceCandidateInit); } catch { /* ignore */ }
        } else if (msg.type === "denied") {
          setStatus(String(msg.reason ?? "Connection denied"));
          addLog("Connection denied by host");
          disconnect();
        }
      };

      bc.postMessage({ type: "hello", password: partnerPass });
      setMode("client");
      setStatus(`Connecting to ${partnerId}… (host tab must be sharing)`);
      addLog(`Connecting to partner ${partnerId}`);
      if (sessionStartRef.current === null) sessionStartRef.current = Date.now();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Connection failed");
    }
  };

  // ---- Manual SDP fallback (cross-device without signaling server) ----
  const manualAnswer = async () => {
    try {
      const offer = JSON.parse(offerText) as RTCSessionDescriptionInit;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      pcRef.current = pc;
      wirePeer(pc, null);
      await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      setAnswerText(JSON.stringify(answer));
      setMode("client");
      setStatus("Answer ready — send it back to the host");
      addLog("Manual SDP answer created");
    } catch {
      setStatus("Invalid offer SDP");
    }
  };

  const manualAccept = async () => {
    try {
      const answer = JSON.parse(answerText) as RTCSessionDescriptionInit;
      await pcRef.current?.setRemoteDescription(answer);
      setStatus("Manual SDP accepted — session starting");
      addLog("Manual SDP answer accepted");
    } catch {
      setStatus("Invalid answer SDP");
    }
  };

  const sendChat = () => {
    const text = chatText.trim();
    if (!text) return;
    sendDc({ kind: "chat", text });
    setChat(prev => [...prev, { id: msgIdRef.current++, from: "me", text, at: now() }]);
    setChatText("");
  };

  const sendFile = async (file: File) => {
    const id = `f${Date.now()}`;
    sendDc({ kind: "file-meta", id, name: file.name, size: file.size, type: file.type });
    setFiles(prev => [...prev, { id, name: file.name, size: file.size, progress: 0, direction: "out", done: false }]);
    const CHUNK = 16 * 1024;
    let offset = 0;
    while (offset < file.size) {
      const slice = await file.slice(offset, offset + CHUNK).arrayBuffer();
      const dc = dcRef.current;
      if (!dc || dc.readyState !== "open") break;
      dc.send(slice);
      offset += slice.byteLength;
      const pct = Math.round(offset / file.size * 100);
      setFiles(prev => prev.map(f => f.id === id ? { ...f, progress: pct } : f));
      // Backpressure: pause if buffer is full.
      while (dc.bufferedAmount > 4 * 1024 * 1024) {
        await new Promise(r => setTimeout(r, 50));
      }
    }
    sendDc({ kind: "file-done", id });
    setFiles(prev => prev.map(f => f.id === id ? { ...f, progress: 100, done: true } : f));
    addLog(`File sent: ${file.name}`);
  };

  const sendControl = (event: string, x: number, y: number, key?: string) => {
    if (!controlOn || mode !== "client") return;
    sendDc({ kind: "control", event, x, y, key });
  };

  const onVideoMouse = (e: React.MouseEvent<HTMLVideoElement>, event: string) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width * 100;
    const y = (e.clientY - rect.top) / rect.height * 100;
    sendControl(event, x, y);
  };

  const copyId = async () => {
    try { await navigator.clipboard.writeText(myId); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard unavailable */ }
  };

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Remote access / AnyDesk-style</span>
          <h1>Remote Desk</h1>
          <p>Share your screen, connect by ID, transfer files and chat — right inside LocalVision.</p>
        </div>
        <span className="dashboard-refresh">{status} · {mm}:{ss}</span>
      </div>

      {/* Browser screen-sharing is temporary by design — point people at the native agent */}
      <section className="swiftdesk-banner">
        <div>
          <strong>Need real remote control instead of a screen-share call?</strong>
          <p>
            A browser can only mirror pixels through the “Entire screen / Window / Tab” picker, and it cannot
            move the other machine’s mouse or keyboard. Install the SwiftDesk agent on Windows, macOS or
            Ubuntu once and that device is reachable by Desk ID at any time — including phones.
          </p>
        </div>
        <a className="swiftdesk-banner-cta" href="/swiftdesk/?nav=download" target="_blank" rel="noreferrer">
          Download SwiftDesk → Install Apps
        </a>
      </section>

      {/* Your Address + Connect */}
      <div className="remote-top">
        <section className="panel remote-id-card">
          <div className="section-title"><h2>Your Address</h2><span>{mode === "host" ? "● Sharing" : "○ Idle"}</span></div>
          <div className="remote-id">{myId}</div>
          <div className="remote-id-actions">
            <button className="primary" onClick={() => void copyId()}>{copied ? "Copied!" : "Copy ID"}</button>
            <button onClick={() => setMyId(makeId())}>New ID</button>
            {mode === "idle" && <button className="primary" onClick={() => void startSharing()}>Share my screen</button>}
            {mode !== "idle" && <button className="danger-btn" onClick={disconnect}>Disconnect</button>}
          </div>
          <label className="remote-check"><input type="checkbox" checked={requirePass} onChange={e => setRequirePass(e.target.checked)} /> Unattended access (password required)</label>
          {requirePass && <input className="remote-input" type="password" placeholder="Unattended password" value={unattendedPass} onChange={e => setUnattendedPass(e.target.value)} />}
          <p className="remote-hint">Partner opens Remote Desk in another tab, enters your ID above, and connects. Same-browser tabs connect instantly; for other devices use the manual SDP panel below.</p>
        </section>

        <section className="panel remote-id-card">
          <div className="section-title"><h2>Connect to Partner</h2><span>Enter ID</span></div>
          <input className="remote-input remote-id-input" placeholder="123 456 789" value={partnerId} onChange={e => setPartnerId(e.target.value)} inputMode="numeric" />
          <input className="remote-input" type="password" placeholder="Partner password (if required)" value={partnerPass} onChange={e => setPartnerPass(e.target.value)} />
          <div className="remote-id-actions">
            <button className="primary" disabled={mode !== "idle"} onClick={() => void connectToPartner()}>Connect</button>
            <button onClick={() => setShowSdp(v => !v)}>{showSdp ? "Hide" : "Manual SDP"} (other devices)</button>
          </div>
          {showSdp && (
            <div className="remote-sdp">
              <textarea placeholder="Paste host offer SDP here (client)" value={offerText} onChange={e => setOfferText(e.target.value)} rows={3} />
              <button onClick={() => void manualAnswer()}>Create answer</button>
              <textarea placeholder="Answer SDP (copy to host)" value={answerText} onChange={e => setAnswerText(e.target.value)} rows={3} />
              <button onClick={() => void manualAccept()}>Accept answer (host)</button>
            </div>
          )}
        </section>
      </div>

      {/* Main 3-pane: Camera | Remote session | Quick actions */}
      <div className="remote-layout">
        <aside className="panel remote-side">
          <div className="section-title"><h2>📷 Camera</h2><span>side panel</span></div>
          {activeCamera ? (
            <>
              <select className="remote-input" value={activeCamera.id} onChange={e => setSelectedCamera(Number(e.target.value))}>
                {cameras.map(c => <option key={c.id} value={c.id}>{c.name} · {c.location || c.host}</option>)}
              </select>
              <div className="remote-cam-wrap">
                <img src={cameraApi.streamUrl(activeCamera.id)} alt={activeCamera.name} />
                <span className="live-badge">● {activeCamera.enabled ? "LIVE" : "OFFLINE"}</span>
              </div>
              <p className="remote-hint">{activeCamera.protocol} · {activeCamera.host}:{activeCamera.port}</p>
              <button className="primary" onClick={() => onNavigate("live")}>Open Live View</button>
            </>
          ) : <p className="remote-hint">No cameras configured yet. <button onClick={() => onNavigate("cameras")}>Add camera</button></p>}
        </aside>

        <section className="panel remote-stage">
          <div className="section-title">
            <h2>{mode === "client" ? "Partner screen" : mode === "host" ? "Your screen (shared)" : "Remote screen"}</h2>
            <span>{status}</span>
          </div>
          <div className="remote-video-wrap">
            {mode === "host" ? (
              <video ref={localVideoRef} autoPlay muted playsInline className="remote-video" />
            ) : (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="remote-video"
                onMouseMove={e => onVideoMouse(e, "mousemove")}
                onClick={e => onVideoMouse(e, "click")}
                onKeyDown={e => sendControl("keydown", 50, 50, e.key)}
                tabIndex={0}
              />
            )}
            {mode === "idle" && <div className="remote-empty">🖥️<br />Share your screen or connect to a partner ID to start a session.</div>}
            {remoteCursor && mode === "host" && (
              <div className="remote-cursor" style={{ left: `${remoteCursor.x}%`, top: `${remoteCursor.y}%` }}>
                ➤ <small>{remoteCursor.label}</small>
              </div>
            )}
          </div>
          <div className="remote-toolbar">
            <label>Quality
              <select value={quality} onChange={e => setQuality(e.target.value)}>
                <option value="low">Low · 400 kbps</option>
                <option value="balanced">Balanced · 1.2 Mbps</option>
                <option value="high">High · 2.5 Mbps</option>
              </select>
            </label>
            <label className="remote-check"><input type="checkbox" checked={controlOn} onChange={e => setControlOn(e.target.checked)} /> Remote control</label>
            <button onClick={() => remoteVideoRef.current?.requestFullscreen?.().catch(() => undefined)}>Fullscreen</button>
            <button onClick={() => { sendDc({ kind: "bye" }); disconnect(); }}>End session</button>
          </div>

          <div className="remote-tabs">
            {(["chat", "files", "control", "log"] as Tab[]).map(t => (
              <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t === "chat" ? "💬 Chat" : t === "files" ? "📁 Files" : t === "control" ? "🖱️ Control" : "📋 Log"}</button>
            ))}
          </div>

          {tab === "chat" && (
            <div className="remote-tab-body">
              <div className="remote-chat-list">
                {chat.map(m => <div key={m.id} className={`remote-chat ${m.from}`}><b>{m.from === "me" ? "You" : "Partner"}</b><span>{m.text}</span><small>{m.at}</small></div>)}
                {!chat.length && <p className="remote-hint">No messages yet. Chat works over the encrypted data channel.</p>}
              </div>
              <div className="remote-chat-input">
                <input placeholder="Type a message…" value={chatText} onChange={e => setChatText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") sendChat(); }} />
                <button className="primary" onClick={sendChat}>Send</button>
              </div>
            </div>
          )}

          {tab === "files" && (
            <div className="remote-tab-body">
              <input ref={fileInputRef} type="file" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void sendFile(f); e.target.value = ""; }} />
              <button className="primary" onClick={() => fileInputRef.current?.click()}>Send file to partner</button>
              <div className="remote-file-list">
                {files.map(f => (
                  <div key={f.id} className="remote-file">
                    <span>{f.direction === "out" ? "⬆" : "⬇"} {f.name} · {formatBytes(f.size)}</span>
                    <i><b style={{ width: `${f.progress}%` }} /></i>
                    <small>{f.done ? "Done" : `${f.progress}%`}</small>
                    {f.url && <a href={f.url} download={f.name}>Download</a>}
                  </div>
                ))}
                {!files.length && <p className="remote-hint">Files transfer in 16 KB chunks over WebRTC — no server upload needed.</p>}
              </div>
            </div>
          )}

          {tab === "control" && (
            <div className="remote-tab-body">
              <p className="remote-hint">
                As the client, move/click on the remote video or press keys (focus the video first) — events stream to the host, which shows a remote cursor overlay and logs each action.
                Browser pages cannot drive the host OS directly; for full OS-level control use the AnyDesk agent on the host machine.
              </p>
              <label className="remote-check"><input type="checkbox" checked={controlOn} onChange={e => setControlOn(e.target.checked)} /> Control enabled</label>
              {remoteCursor && <p className="remote-hint">Last remote input: {remoteCursor.label} at {Math.round(remoteCursor.x)}%, {Math.round(remoteCursor.y)}%</p>}
            </div>
          )}

          {tab === "log" && (
            <div className="remote-tab-body remote-log">
              {log.map(l => <div key={l.id}><small>{l.at}</small> {l.text}</div>)}
              {!log.length && <p className="remote-hint">Session events will appear here.</p>}
            </div>
          )}
        </section>

        <aside className="panel remote-side">
          <div className="section-title"><h2>Quick actions</h2><span>Workspace</span></div>
          <div className="remote-quick">
            <button onClick={() => onNavigate("live")}>📷 Live cameras</button>
            <button onClick={() => onNavigate("recordings")}>⏺ Recordings</button>
            <button onClick={() => onNavigate("dashboard")}>⌂ Dashboard</button>
          </div>
        </aside>
      </div>
    </>
  );
}
