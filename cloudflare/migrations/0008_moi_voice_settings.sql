-- Per-account Moi Book voice agent settings: TTS script and pronunciation terms.
CREATE TABLE IF NOT EXISTS moi_voice_settings (
  user_id INTEGER PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
