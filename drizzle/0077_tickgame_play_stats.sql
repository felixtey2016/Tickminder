CREATE TABLE IF NOT EXISTS tickgame_play_stats (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  play_count INTEGER NOT NULL DEFAULT 0,
  total_seconds INTEGER NOT NULL DEFAULT 0,
  last_played_at INTEGER NOT NULL,
  progress_percent INTEGER CHECK(progress_percent BETWEEN 0 AND 100),
  current_stage TEXT,
  best_score INTEGER,
  last_score INTEGER,
  status TEXT NOT NULL CHECK(status IN ('started','in_progress','completed')),
  details_json TEXT CHECK(length(details_json)<=2048),
  run_id TEXT NOT NULL,
  run_started_at INTEGER NOT NULL,
  run_received_at INTEGER NOT NULL,
  run_seconds INTEGER NOT NULL DEFAULT 0,
  last_sequence INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id, game_id)
);
CREATE INDEX IF NOT EXISTS tickgame_stats_scope_recent ON tickgame_play_stats(scope_id, last_played_at DESC, account_id, game_id);
CREATE INDEX IF NOT EXISTS tickgame_stats_game_recent ON tickgame_play_stats(scope_id, game_id, last_played_at DESC, account_id);
