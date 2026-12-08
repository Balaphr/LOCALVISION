export type MediaType = 'video' | 'photo' | 'file';

export type ViewMode = 'feed' | 'bento' | 'drive';

export type NavSection = 'discover' | 'featured' | 'videos' | 'photos' | 'albums' | 'favorites' | 'trash' | 'settings';

export type ThemePreset = 'obsidian' | 'midnight' | 'velvet' | 'pearl';
export type AccentPreset = 'gold' | 'violet' | 'cyan' | 'rose' | 'emerald';
export type AnimationLevel = 'ultra' | 'balanced' | 'reduced';
export type Language = 'en' | 'ta';

export type StorageProvider =
  | 'local'
  | 's3'
  | 'bunny'
  | 'supabase'
  | 'cloudinary'
  | 'custom_api'
  | 'dropbox'
  | 'gdrive';

export type SyncMode = 'hybrid' | 'cloud_only' | 'manual';

export interface CloudMeta {
  provider: string;
  status: 'local' | 'syncing' | 'synced' | 'error';
  key: string | null;
  url: string | null;
  error: string | null;
  syncedAt: string | null;
}

export interface MediaItem {
  id: string;
  title: string;
  description: string;
  type: MediaType;
  mimeType: string;
  storedName: string;
  originalName: string;
  thumbName: string | null;
  thumbAvailable: boolean;
  width: number;
  height: number;
  duration: number;
  size: number;
  albumId: string;
  featured: boolean;
  featuredOrder: number;
  favorite: boolean;
  tags: string[];
  camera: string;
  location: string;
  views: number;
  localAvailable: boolean;
  trashedAt: string | null;
  uploadedBy: string;
  createdAt: string;
  cloud: CloudMeta;
}

export interface Album {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  createdAt: string;
}

export interface WorkspaceSettings {
  brandName: string;
  tagline: string;
  company: string;
  domain: string;
  accent: AccentPreset;
  theme: ThemePreset;
  animationLevel: AnimationLevel;
  autoPlayOnScroll: boolean;
  heroAutoAdvanceSec: number;
  heroMutedDefault: boolean;
  showParticles: boolean;
  showSpotlight: boolean;
  showPreloader: boolean;
  defaultView: ViewMode;
  language: Language;
  requireLogin: boolean;
  storageQuotaBytes: number;
}

export interface SafeStorageConfig {
  provider: StorageProvider;
  preset: string;
  label: string;
  enabled: boolean;
  syncMode: SyncMode;
  autoSyncOnUpload: boolean;
  keyPrefix: string;
  connected: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string;
  lastTestLatencyMs: number | null;
  encryption?: string;
  keySource?: string;
  s3: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    publicBaseUrl: string;
    forcePathStyle: boolean;
    has_accessKeyId?: boolean;
    has_secretAccessKey?: boolean;
  };
  bunny: {
    region: string;
    storageZone: string;
    apiKey: string;
    cdnBaseUrl: string;
    has_apiKey?: boolean;
  };
  supabase: {
    projectUrl: string;
    bucket: string;
    apiKey: string;
    publicBucket: boolean;
    has_apiKey?: boolean;
  };
  cloudinary: {
    cloudName: string;
    apiKey: string;
    apiSecret: string;
    folder: string;
    has_apiKey?: boolean;
    has_apiSecret?: boolean;
  };
  custom_api: {
    uploadUrl: string;
    testUrl: string;
    deleteUrlTemplate: string;
    apiKey: string;
    authHeader: string;
    authPrefix: string;
    method: string;
    uploadFormat: string;
    fileField: string;
    responseUrlPath: string;
    extraHeadersJson: string;
    publicBaseUrl: string;
    has_apiKey?: boolean;
  };
  dropbox: {
    accessToken: string;
    folderPath: string;
    has_accessToken?: boolean;
  };
  gdrive: {
    accessToken: string;
    folderId: string;
    has_accessToken?: boolean;
  };
}

export interface StorageTestResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  message: string;
  details?: Record<string, unknown>;
  testedAt: string;
}

export interface DriveStats {
  totalItems: number;
  videoCount: number;
  photoCount: number;
  fileCount: number;
  featuredCount: number;
  favoriteCount: number;
  trashCount: number;
  albumCount: number;
  syncedCount: number;
  totalBytes: number;
  videoBytes: number;
  photoBytes: number;
  trashBytes: number;
  totalViews: number;
  quotaBytes: number;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  usageCount: number;
  revoked: boolean;
}

export interface AuditEntry {
  id: string;
  action: string;
  detail: string;
  actor: string;
  at: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface UploadTask {
  id: string;
  file: File;
  title: string;
  description: string;
  albumId: string;
  featured: boolean;
  tags: string;
  camera: string;
  location: string;
  type: MediaType;
  previewUrl: string | null;
  thumbDataUrl: string | null;
  width: number;
  height: number;
  duration: number;
  status: 'queued' | 'uploading' | 'done' | 'error';
  progress: number;
  speedBps: number;
  error?: string;
}
