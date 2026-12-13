export type NavSection =
  | 'home'
  | 'address-book'
  | 'unattended'
  | 'recordings'
  | 'files'
  | 'download'
  | 'agent'
  | 'settings';

export type QualityMode = 'ultra_fast' | 'balanced' | 'best_quality' | 'auto';
export type ViewMode = 'original' | 'shrink' | 'stretch';
export type LangCode = 'en' | 'ta';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'operator';
  createdAt: number;
  lastLoginAt?: number | null;
}

export interface BrandingConfig {
  appName: string;
  companyName: string;
  tagline: string;
  accentColor: string;
  logoDataUrl: string; // optional base64 PNG/SVG/JPG
  publicDomain: string; // e.g. https://balasoftware.in/swiftdesk
}

export interface PermissionSet {
  audio: boolean;
  keyboardMouse: boolean;
  clipboard: boolean;
  fileManager: boolean;
  privacyMode: boolean;
  recordSession: boolean;
  lockOnEnd: boolean;
  blockUserInput: boolean;
  whiteboard: boolean;
}

export interface PermissionProfile {
  id: string;
  name: string;
  description: string;
  color: string;
  permissions: PermissionSet;
}

export interface DeviceRecord {
  id: string;
  alias: string;
  name: string;
  os: 'windows' | 'macos' | 'linux' | 'browser' | string;
  osLabel: string;
  tags: string[];
  favorite: boolean;
  isDemo?: boolean;
  online?: boolean;
  unattendedEnabled: boolean;
  requiresPassword: boolean;
  passwordHint?: string;
  lastConnected: number | null;
  lastDurationSec: number;
  notes: string;
  createdAt: number;
}

export interface DemoMachine {
  id: string;
  alias: string;
  name: string;
  os: 'linux' | 'macos' | 'windows';
  osLabel: string;
  theme: 'obsidian' | 'emerald' | 'aurora';
  resolution: string;
  monitors: number;
  cpu: string;
  ram: string;
  gpu: string;
  ip: string;
  location: string;
  requiresPassword: boolean;
  passwordHint?: string;
  unattendedEnabled: boolean;
  defaultPrivacy?: boolean;
  tags: string[];
  favorite: boolean;
  description: string;
  online?: boolean;
}

export interface OnlinePeer {
  id: string;
  alias: string;
  name: string;
  os: string;
  osLabel: string;
  role: 'browser' | 'agent';
  monitors: number;
  online: boolean;
  unattendedEnabled: boolean;
  requiresPassword: boolean;
  connectedAt: number;
}

export interface UnattendedConfig {
  deskId: string;
  alias: string;
  enabled: boolean;
  hasPassword: boolean;
  profileId: string;
  trustedIds: string[];
  autoPrivacy: boolean;
  autoRecord: boolean;
  lockOnDisconnect: boolean;
  allowWakeOnLan: boolean;
  updatedAt: number | null;
}

export type StorageProviderId =
  | 'local'
  | 's3'
  | 'supabase'
  | 'custom_api'
  | 'dropbox'
  | 'gdrive';

export type StorageSyncMode = 'hybrid' | 'cloud_only' | 'local';

export interface RecordingStorageConfig {
  provider: StorageProviderId;
  enabled: boolean;
  mode: StorageSyncMode;
  label: string;
  endpoint: string;
  testUrl: string;
  region: string;
  bucket: string;
  prefix: string;
  folderId: string;
  authHeader: string;
  authScheme: 'Bearer' | 'Raw' | 'ApiKey';
  publicBaseUrl: string;
  forcePathStyle: boolean;
  hasApiKey: boolean;
  apiKeyPreview: string;
  hasAccessKey: boolean;
  accessKeyPreview: string;
  lastTestedAt: number | null;
  lastTestOk: boolean | null;
  lastTestMessage: string;
  lastTestLatencyMs: number | null;
  updatedAt: number | null;
}

export interface RecordingStoragePatch {
  provider?: StorageProviderId;
  enabled?: boolean;
  mode?: StorageSyncMode;
  label?: string;
  endpoint?: string;
  testUrl?: string;
  region?: string;
  bucket?: string;
  prefix?: string;
  folderId?: string;
  authHeader?: string;
  authScheme?: 'Bearer' | 'Raw' | 'ApiKey';
  publicBaseUrl?: string;
  forcePathStyle?: boolean;
  accessKeyId?: string;
  apiKey?: string;
  clearSecrets?: boolean;
}

export interface RecordingItem {
  id: string;
  filename: string;
  title: string;
  remoteId: string;
  remoteName: string;
  localId: string;
  durationSec: number;
  sizeBytes: number;
  mimeType: string;
  resolution: string;
  privacyUsed: boolean;
  storageProvider?: StorageProviderId | string;
  storageStatus?: 'local' | 'uploading' | 'synced' | 'error';
  cloudKey?: string;
  cloudUrl?: string;
  cloudSyncedAt?: number;
  storageError?: string;
  localAvailable?: boolean;
  createdAt: number;
}

export interface RemoteFileEntry {
  name: string;
  path?: string;
  isDir: boolean;
  size: number;
  modifiedAt: number;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  language: LangCode;
  requireLogin: boolean;
  branding: BrandingConfig;
  qualityMode: QualityMode;
  targetFps: number;
  codec: 'VP9' | 'VP8' | 'H264' | 'AV1';
  viewMode: ViewMode;
  showRemoteCursor: boolean;
  showTelemetryHud: boolean;
  hardwareAcceleration: boolean;
  lowLatencyMode?: boolean;
  audioEnabled: boolean;
  autoRecordOutgoing: boolean;
  autoRecordIncoming: boolean;
  recordingQuality: 'standard' | 'high';
  defaultPrivacyOnUnattended: boolean;
  privacyCurtainMessage: string;
  blockLocalInputInPrivacy: boolean;
  lockRemoteOnDisconnect: boolean;
  requireTwoStepForUnknown: boolean;
  enableDiscovery: boolean;
  enableDirectP2P: boolean;
  stunServers: string[];
  turnEnabled: boolean;
  turnUrl: string;
  turnUsername: string;
  turnCredential: string;
  defaultPermissionProfile: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: number;
  event: string;
  actorId: string;
  targetId: string;
  targetName: string;
  status: 'ok' | 'denied' | 'warn' | string;
  detail: string;
}

export interface IncomingCall {
  sessionId: string;
  from: string;
  fromName: string;
  fromAlias: string;
  fromOs: string;
  requestedMode: 'control' | 'screen_only' | 'file_transfer';
  unattendedAuthorized: boolean;
  autoPrivacy: boolean;
  autoRecord: boolean;
  profileId: string;
}

export interface SessionTab {
  tabId: string;
  remoteId: string;
  remoteAlias: string;
  remoteName: string;
  kind: 'demo' | 'peer' | 'agent';
  mode: 'control' | 'screen_only' | 'file_transfer';
  status: 'connecting' | 'connected' | 'disconnected' | 'error';
  errorMessage?: string;
  startedAt: number;
  os: string;
  osLabel: string;
  monitors: number;
  demoMachine?: DemoMachine;
  unattendedUsed?: boolean;
  initialPrivacy?: boolean;
  initialAutoRecord?: boolean;
  password?: string;
  isRecording?: boolean;
  isPrivacyActive?: boolean;
}

export interface ChatMessage {
  id: string;
  sender: 'me' | 'remote' | 'system';
  senderLabel: string;
  text: string;
  timestamp: number;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}
