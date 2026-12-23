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
