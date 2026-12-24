CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer',
  permissions TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_sessions_history (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  username TEXT,
  login_at TEXT NOT NULL,
  last_seen_at TEXT,
  logout_at TEXT,
  end_reason TEXT,
  expires_at TEXT,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_history_user_id ON user_sessions_history(user_id, login_at DESC);

CREATE TABLE IF NOT EXISTS cameras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  manufacturer TEXT NOT NULL DEFAULT 'Generic',
  model TEXT NOT NULL DEFAULT '',
  host TEXT NOT NULL,
  port INTEGER NOT NULL DEFAULT 554,
  protocol TEXT NOT NULL DEFAULT 'RTSP',
  rtsp_url TEXT,
  onvif_url TEXT,
  username TEXT,
  password_enc TEXT,
  main_stream TEXT,
  sub_stream TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  recording_enabled INTEGER NOT NULL DEFAULT 1,
  ai_enabled INTEGER NOT NULL DEFAULT 1,
  import_endpoint TEXT,
  external_id TEXT,
  user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cameras_import_route ON cameras(import_endpoint, external_id);

CREATE INDEX IF NOT EXISTS idx_cameras_user_id ON cameras(user_id);

CREATE TABLE IF NOT EXISTS zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  camera_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  zone_type TEXT NOT NULL DEFAULT 'detection',
  points TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  object_filters TEXT NOT NULL DEFAULT '[]',
  confidence_threshold REAL NOT NULL DEFAULT 0.5,
  direction TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  camera_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer',
  permission TEXT NOT NULL DEFAULT 'viewer',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS integrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  endpoint TEXT NOT NULL DEFAULT '',
  auth_method TEXT NOT NULL DEFAULT 'none',
  secret_enc TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS storage_servers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'local_mount',
  endpoint TEXT NOT NULL DEFAULT '',
  base_path TEXT,
  bucket TEXT,
  region TEXT,
  auth_method TEXT NOT NULL DEFAULT 'none',
  secret_enc TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_status TEXT NOT NULL DEFAULT 'unknown',
  last_error TEXT,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS camera_recordings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  camera_id INTEGER NOT NULL,
  storage_server_id INTEGER,
  storage_recording_id TEXT,
  name TEXT NOT NULL,
  camera TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  filename TEXT NOT NULL,
  duration_seconds REAL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ready',
  review_status TEXT NOT NULL DEFAULT 'unreviewed',
  reviewed_by TEXT,
  reviewed_at TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_camera_recordings_storage_id ON camera_recordings(storage_recording_id);

CREATE TABLE IF NOT EXISTS recording_review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recording_id INTEGER,
  camera_id INTEGER,
  storage_recording_id TEXT,
  previous_status TEXT,
  review_status TEXT NOT NULL,
  reviewed_by TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS person_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  camera_id INTEGER NOT NULL,
  session_key TEXT NOT NULL,
  object_name TEXT NOT NULL DEFAULT 'person',
  entry_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  exit_at TEXT,
  duration_seconds REAL,
  status TEXT NOT NULL DEFAULT 'active',
  activity TEXT,
  snapshot_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_person_sessions_key ON person_sessions(camera_id, session_key);
CREATE INDEX IF NOT EXISTS idx_person_sessions_camera_status ON person_sessions(camera_id, status, entry_at DESC);
CREATE INDEX IF NOT EXISTS idx_recording_review_history_recording ON recording_review_history(recording_id, created_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  camera_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'motion',
  object_name TEXT,
  confidence REAL,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  snapshot_path TEXT,
  snapshot_url TEXT,
  clip_path TEXT,
  clip_url TEXT,
  description TEXT,
  track_id TEXT,
  recording_id INTEGER,
  bounding_box TEXT,
  duration_seconds REAL
);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  camera_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'system',
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  camera_id INTEGER,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_alerts_camera_id ON alerts(camera_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_settings_camera_id ON ai_settings(camera_id, key);
CREATE INDEX IF NOT EXISTS idx_events_camera_id ON events(camera_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  camera_id INTEGER,
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_camera_id ON audit_logs(camera_id, created_at DESC);

-- Moi Book (balasoftware.in/moibook) — Tamil Nadu moi/gift ledger.
-- Every row is owned by exactly one user; all API queries are scoped by user_id
-- so one account can never read another account's moi data.

CREATE TABLE IF NOT EXISTS moi_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'wedding',
  event_date TEXT,
  place TEXT NOT NULL DEFAULT '',
  notes_enc TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_moi_events_user_id ON moi_events(user_id, event_date DESC);

CREATE TABLE IF NOT EXISTS moi_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  event_id INTEGER,
  person TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'received',
  amount INTEGER NOT NULL DEFAULT 0,
  returned_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  entry_date TEXT,
  notes_enc TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (event_id) REFERENCES moi_events(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_moi_entries_user_direction ON moi_entries(user_id, direction, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_moi_entries_user_person ON moi_entries(user_id, person);
CREATE INDEX IF NOT EXISTS idx_moi_entries_user_event ON moi_entries(user_id, event_id);

-- Gold (nagai) ledger for Moi Book — same privacy model as moi_entries:
-- every row is owned by exactly one user and all queries are scoped by user_id.

CREATE TABLE IF NOT EXISTS gold_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  event_id INTEGER,
  person TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'received',
  grams REAL NOT NULL DEFAULT 0,
  purity TEXT NOT NULL DEFAULT '22K',
  item_type TEXT NOT NULL DEFAULT '',
  returned_grams REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  entry_date TEXT,
  notes_enc TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (event_id) REFERENCES moi_events(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_gold_entries_user_direction ON gold_entries(user_id, direction, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gold_entries_user_person ON gold_entries(user_id, person);
CREATE INDEX IF NOT EXISTS idx_gold_entries_user_event ON gold_entries(user_id, event_id);

-- Per-account Moi Book voice agent settings: TTS script and pronunciation terms.
CREATE TABLE IF NOT EXISTS moi_voice_settings (
  user_id INTEGER PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
