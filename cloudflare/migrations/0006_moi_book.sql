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
