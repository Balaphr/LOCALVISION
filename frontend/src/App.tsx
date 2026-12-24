import { useCallback, useEffect, useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { CameraForm } from "./components/CameraForm";
import { authApi, cameraApi } from "./services/api";
import type { Camera, CameraInput } from "./types/camera";
import { CamerasPage } from "./pages/CamerasPage";
import { Dashboard } from "./pages/Dashboard";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { RecordingsPage } from "./pages/RecordingsPage";
import { ZoneEditor } from "./pages/ZoneEditor";
import { LivePage } from "./pages/LivePage";
import { AIHub } from "./pages/AIHub";
import { EventsPage } from "./pages/EventsPage";
import { CameraStatusPage } from "./pages/CameraStatusPage";
import { HeatmapPage } from "./pages/HeatmapPage";
import { AlertsPage } from "./pages/AlertsPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { SystemPage } from "./pages/SystemPage";
import { RemoteDeskPage } from "./pages/RemoteDeskPage";
import { LandingPage } from "./pages/LandingPage";
import { AccountSettings } from "./pages/AccountSettings";
import { SharingPage } from "./pages/SharingPage";
import { StoragePage } from "./pages/StoragePage";
import { UsersPage } from "./pages/UsersPage";
import { MoiBookPage } from "./pages/MoiBookPage";
import { LoginPage } from "./pages/LoginPage";
import type { User } from "./types/auth";
import { useRealtime } from "./hooks/useRealtime";
import type { RealtimeMessage } from "./hooks/useRealtime";
import "./styles.css";
import "./moiBookTheme.css";

const labels: Record<string, [string, string]> = { live: ["Live View", "Low-latency playback is provided by the configured media gateway."], events: ["Events", "Review local AI and system events."], alerts: ["Alerts", "Review and configure optional notification providers."], storage: ["Storage", "Review local volume and retention health."], users: ["Users", "Manage users and roles."], integrations: ["API Integrations", "Configure optional encrypted webhook integrations."], settings: ["Settings", "Configure LocalVision runtime settings."], system: ["System", "Review service and host health."] };
const roleRank: Record<string, number> = { viewer: 1, operator: 2, admin: 3 };
const isMoiPath = () => window.location.pathname.replace(/\/+$/, "").endsWith("/moibook");

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showLanding, setShowLanding] = useState(true);
  const [page, setPage] = useState<string>(() => {
    // balasoftware.in/moibook lands straight on the Moi Book workspace.
    if (isMoiPath()) return "moi";
    const persisted = localStorage.getItem("page");
    return persisted && persisted !== "driveself" && persisted !== "moi" ? String(persisted) : "dashboard";
  });
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Camera | null>(null);
  const [notice, setNotice] = useState("");
  const [detections, setDetections] = useState<RealtimeMessage[]>([]);

  useEffect(() => {
    let active = true;
    void cameraApi.list().then(list => { if (active) setCameras(list); }).catch(() => undefined);
    void authApi.me().then(nextUser => {
      if (!active) return;
      setUser(nextUser);
      setShowLanding(false);
    }).catch(() => {
      if (active) setUser(null);
    }).finally(() => {
      if (active) setAuthLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (page) {
      try { localStorage.setItem("page", page); } catch {}
    }
  }, [page]);

  const handleRealtime = useCallback((message: RealtimeMessage) => {
    if (message.type === "detection") setDetections(current => [message, ...current].slice(0, 16));
    if (["alert", "storage_warning", "recording_error"].includes(message.type)) setNotice(String(message.message ?? message.type).replaceAll("_", " "));
  }, []);
  useRealtime(handleRealtime, { enabled: Boolean(user), maxAttempts: 10 });

  const refresh = async () => {
    try {
      setCameras(await cameraApi.list());
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "API is unavailable");
    }
  };

  useEffect(() => { if (user) void refresh(); }, [user]);

  const canWrite = (roleRank[user?.role ?? ""] ?? 0) >= roleRank.operator;
  const canManageUsers = user?.role === "admin";
  const denyWrite = () => {
    setNotice("Your role has read-only access");
    return false;
  };

  const save = async (input: CameraInput) => {
    if (!canWrite) {
      denyWrite();
      throw new Error("Your role has read-only access");
    }
    try {
      if (editing) await cameraApi.update(editing.id, input);
      else await cameraApi.create(input);
      setFormOpen(false);
      setEditing(null);
      setNotice("Camera saved");
      await refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save camera";
      setNotice(message);
      throw error;
    }
  };

  const remove = async (camera: Camera) => {
    if (!canWrite) return denyWrite();
    if (!window.confirm(`Delete ${camera.name}?`)) return;
    try {
      await cameraApi.remove(camera.id);
      setNotice("Camera deleted");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not delete camera");
    }
  };

  const completeLogin = (nextUser: User) => {
    setUser(nextUser);
    setShowLanding(false);
    setPage(isMoiPath() ? "moi" : "dashboard");
  };

  if (authLoading) return <div className={`loading-screen${isMoiPath() ? " moi-loading-screen" : ""}`}>Checking secure session…</div>;
  // A direct Moi Book visit must ask for a session instead of reloading the
  // public gateway forever. After login, return to the Moi Book workspace.
  if (!user && isMoiPath()) return <LoginPage variant="moi" onAuthenticated={completeLogin} />;
  if (showLanding || !user) return <LandingPage onAuthenticated={completeLogin} />;
  // Moi Book is a separate project/workspace, not part of the LocalVision AI shell.
  if (isMoiPath()) return <MoiBookPage user={user} />;

  const content = page === "dashboard" ? <Dashboard cameras={cameras} user={user} />
    : page === "remote" ? <RemoteDeskPage cameras={cameras} onNavigate={setPage} />
    : page === "live" ? <LivePage cameras={cameras} detections={detections} />
    : page === "cameras" ? <CamerasPage cameras={cameras} canWrite={canWrite} onAdd={() => { if (!canWrite) return denyWrite(); setEditing(null); setFormOpen(true); }} onEdit={camera => { if (!canWrite) return denyWrite(); setEditing(camera); setFormOpen(true); }} onDelete={remove} />
    : page === "recordings" ? <RecordingsPage cameras={cameras} />
    : page === "ai" ? <AIHub cameras={cameras} canWrite={canWrite} />
    : page === "events" ? <EventsPage cameras={cameras} />
    : page === "camera-status" ? <CameraStatusPage cameras={cameras} />
    : page === "heatmap" ? <HeatmapPage cameras={cameras} />
    : page === "alerts" ? <AlertsPage canWrite={canWrite} />
    : page === "sharing" ? <SharingPage canWrite={canWrite} />
    : page === "storage" ? (user.role === "admin" ? <StoragePage /> : <PlaceholderPage title="Storage access restricted" description="Only administrators can review global storage capacity and server connections." />)
    : page === "users" ? (user.role === "admin" ? <UsersPage currentUser={user} /> : <PlaceholderPage title="User management restricted" description="Only administrators can manage accounts and permissions." />)
    : page === "integrations" ? <IntegrationsPage canWrite={canWrite} />
    : page === "settings" ? <AccountSettings user={user} canManageUsers={canManageUsers} onLogout={async () => { try { await authApi.logout(); } finally { setUser(null); setPage("dashboard"); } }} />
    : page === "system" ? (user.role === "admin" ? <SystemPage role={user.role} /> : <PlaceholderPage title="System monitoring restricted" description="Only administrators can view global activity, camera, recording, and storage reports." />)
    : <PlaceholderPage title={labels[page]?.[0] ?? page} description={labels[page]?.[1] ?? "This area is ready for the next implementation phase."} />;

    return <div className="app"><Sidebar active={page} role={user.role} onNavigate={setPage} /><main className="main">
<header className="topbar"><button className="mobile-menu" onClick={() => document.querySelector('.sidebar')?.classList.toggle('open')}>☰</button><div className="user-area"><span className="connection"><i /> {user.role.toUpperCase()} · session active</span><button className="avatar" aria-label="Open account settings" onClick={() => setPage("settings")}>{user.username.slice(0, 2).toUpperCase()}</button></div></header>{notice && <div className="notice" onClick={() => setNotice("")}>{notice} <b>×</b></div>}{content}</main>{formOpen && <div className="modal-backdrop"><CameraForm camera={editing} onSave={save} onCancel={() => { setFormOpen(false); setEditing(null); }} /></div>}</div>;
}
