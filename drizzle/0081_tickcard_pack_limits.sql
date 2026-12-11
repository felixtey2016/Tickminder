ALTER TABLE kronik_campaigns ADD COLUMN pack_limit_enabled INTEGER NOT NULL DEFAULT 1
  CHECK(pack_limit_enabled IN(0,1));

CREATE TABLE IF NOT EXISTS tickcard_pack_opens (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  form INTEGER NOT NULL CHECK(form BETWEEN 1 AND 5),
  pack_id TEXT NOT NULL,
  week_start TEXT,
  opened_at TEXT NOT NULL,
  PRIMARY KEY(account_id,game_id,pack_id)
);

CREATE INDEX IF NOT EXISTS tickcard_pack_week ON tickcard_pack_opens(game_id,account_id,week_start);
