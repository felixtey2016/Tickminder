CREATE TABLE IF NOT EXISTS tickcard_game_progress (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  form INTEGER NOT NULL CHECK(form BETWEEN 1 AND 5),
  revision INTEGER NOT NULL CHECK(revision > 0),
  save_id TEXT NOT NULL,
  progress_json TEXT NOT NULL CHECK(json_valid(progress_json)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_id, game_id, form)
);
